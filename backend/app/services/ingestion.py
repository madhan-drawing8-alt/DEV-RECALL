"""Service layer for Phase 6 (2K.3A) knowledge ingestion candidates and approval lifecycle."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import UploadFile, status
from pydantic import ValidationError
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.serializers import get_owned_project_or_404, serialize_experience
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.models.agent_run import AgentRun
from app.models.experience import EngineeringExperience
from app.models.ingestion import IngestionCandidate
from app.models.project import Project
from app.models.user import User
from app.schemas.ingestion import (
    DocumentProvenance,
    DuplicateWarning,
    IngestionApproveRequest,
    IngestionApproveResponse,
    IngestionCandidateCreate,
    IngestionCandidateResponse,
    IngestionCandidateUpdate,
    IngestionRejectRequest,
    NormalizedExperienceDraft,
    PaginatedIngestionCandidatesResponse,
)
from app.services.document_extract import extract_uploaded_document
from app.services.github import GitHubService
from app.services.hindsight import HindsightService
from app.services.hindsight_sync import HindsightSyncCoordinator
from app.services.normalizer import (
    ExperienceNormalizer,
    compute_content_hash,
    sanitize_sensitive_text,
)
from app.services.pull_request import PullRequestIntelligenceService


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class IngestionService:
    """Orchestrates candidate collection, AI normalization, dedupe, review, and approval."""

    def __init__(
        self,
        *,
        normalizer: ExperienceNormalizer,
        hindsight_service: HindsightService,
        github_service: GitHubService,
        pr_service: PullRequestIntelligenceService,
        settings: Settings | None = None,
    ) -> None:
        self._normalizer = normalizer
        self._hindsight = hindsight_service
        self._github = github_service
        self._pr_service = pr_service
        self._settings = settings or get_settings()

    def _get_owned_candidate_or_404(
        self,
        db: Session,
        candidate_id: str,
        owner_id: str,
    ) -> tuple[IngestionCandidate, Project]:
        row = db.execute(
            select(IngestionCandidate, Project)
            .join(Project, IngestionCandidate.project_id == Project.id)
            .where(
                IngestionCandidate.id == candidate_id,
                Project.owner_id == owner_id,
            )
        ).first()
        if row is None:
            raise AppError(
                message="Ingestion candidate not found.",
                code="ingestion_candidate_not_found",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return row[0], row[1]

    def _find_duplicate_warning(
        self,
        db: Session,
        *,
        project_id: str,
        content_hash: str,
        external_id: str | None = None,
        exclude_candidate_id: str | None = None,
        exclude_experience_id: str | None = None,
    ) -> DuplicateWarning:
        """Detect existing project experiences or candidates matching content_hash or external_id."""
        exp_conditions = [EngineeringExperience.content_hash == content_hash]
        if external_id:
            exp_conditions.append(EngineeringExperience.external_id == external_id)

        exp_query = select(EngineeringExperience).where(
            EngineeringExperience.project_id == project_id,
            or_(*exp_conditions),
        )
        if exclude_experience_id:
            exp_query = exp_query.where(EngineeringExperience.id != exclude_experience_id)
        existing_exp = db.scalar(
            exp_query.order_by(EngineeringExperience.created_at.desc())
        )
        if existing_exp is not None:
            reason = (
                "external_id"
                if external_id and existing_exp.external_id == external_id
                else "content_hash"
            )
            return DuplicateWarning(
                has_duplicate=True,
                match_reason=reason,
                existing_experience_id=existing_exp.id,
                existing_experience_title=existing_exp.title,
                message=(
                    f"Matches existing engineering memory '{existing_exp.title}' in this project "
                    f"(matched by {reason}). Approving will create a separate record unless rejected."
                ),
            )

        cand_conditions = [IngestionCandidate.content_hash == content_hash]
        if external_id:
            cand_conditions.append(IngestionCandidate.external_id == external_id)

        cand_query = select(IngestionCandidate).where(
            IngestionCandidate.project_id == project_id,
            IngestionCandidate.status.in_(["pending_review", "approved"]),
            or_(*cand_conditions),
        )
        if exclude_candidate_id:
            cand_query = cand_query.where(IngestionCandidate.id != exclude_candidate_id)
        existing_cand = db.scalar(
            cand_query.order_by(IngestionCandidate.created_at.desc())
        )
        if existing_cand is not None:
            reason = (
                "external_id"
                if external_id and existing_cand.external_id == external_id
                else "content_hash"
            )
            return DuplicateWarning(
                has_duplicate=True,
                match_reason=reason,
                existing_candidate_id=existing_cand.id,
                existing_candidate_status=existing_cand.status,
                existing_experience_id=existing_cand.approved_experience_id,
                message=(
                    f"Matches existing ingestion candidate '{existing_cand.id}' "
                    f"(status: {existing_cand.status}, matched by {reason})."
                ),
            )

        return DuplicateWarning(has_duplicate=False)

    def _serialize_candidate(
        self,
        db: Session,
        candidate: IngestionCandidate,
        project_name: str,
        *,
        duplicate_warning: DuplicateWarning | None = None,
    ) -> IngestionCandidateResponse:
        parsed_draft: NormalizedExperienceDraft | None = None
        if isinstance(candidate.normalized_payload_json, dict):
            try:
                parsed_draft = NormalizedExperienceDraft.model_validate(
                    candidate.normalized_payload_json
                )
            except ValidationError:
                parsed_draft = None

        warning = duplicate_warning or self._find_duplicate_warning(
            db,
            project_id=candidate.project_id,
            content_hash=candidate.content_hash,
            external_id=candidate.external_id,
            exclude_candidate_id=candidate.id,
            exclude_experience_id=candidate.approved_experience_id,
        )

        doc_meta: DocumentProvenance | None = None
        if isinstance(candidate.metadata_json, dict) and isinstance(
            candidate.metadata_json.get("document"), dict
        ):
            try:
                doc_meta = DocumentProvenance.model_validate(
                    candidate.metadata_json["document"]
                )
            except ValidationError:
                doc_meta = None

        return IngestionCandidateResponse(
            id=candidate.id,
            project_id=candidate.project_id,
            project_name=project_name,
            author_id=candidate.author_id,
            source_type=candidate.source_type,
            source_ref=candidate.source_ref,
            source_url=candidate.source_url,
            external_id=candidate.external_id,
            title=candidate.title,
            raw_content=candidate.raw_content,
            normalized_payload=parsed_draft,
            content_hash=candidate.content_hash,
            status=candidate.status,
            confidence=candidate.confidence,
            normalization_error=candidate.normalization_error,
            review_notes=candidate.review_notes,
            approved_experience_id=candidate.approved_experience_id,
            reviewed_at=candidate.reviewed_at,
            document_metadata=doc_meta,
            duplicate_warning=warning,
            created_at=candidate.created_at,
            updated_at=candidate.updated_at,
        )

    @staticmethod
    def _format_draft_as_source(draft: NormalizedExperienceDraft) -> str:
        parts = [f"Title: {draft.title}", f"Type: {draft.experience_type}", "", draft.description]
        if draft.problem_context:
            parts.extend(["", f"Problem Context: {draft.problem_context}"])
        if draft.implementation_details:
            parts.extend(["", f"Implementation Details: {draft.implementation_details}"])
        if draft.technologies:
            parts.extend(["", f"Technologies: {', '.join(draft.technologies)}"])
        if draft.resolution:
            parts.extend(["", f"Resolution: {draft.resolution}"])
        return "\n".join(parts)

    async def _prepare_source_bundle(
        self,
        db: Session,
        current_user: User,
        project: Project,
        payload: IngestionCandidateCreate,
    ) -> tuple[str, str | None, str | None, str | None]:
        """Collect & sanitize raw source text plus provenance metadata."""
        if payload.source_type == "manual_notes":
            raw_text = payload.raw_content
            if not raw_text and payload.draft is not None:
                raw_text = self._format_draft_as_source(payload.draft)
            if not raw_text:
                raise AppError(
                    message="Provide raw_content (or draft fields) when submitting manual_notes.",
                    code="ingestion_source_required",
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                )
            sanitized = sanitize_sensitive_text(raw_text, settings=self._settings)
            return (
                sanitized,
                payload.source_ref or "manual-notes",
                payload.source_url,
                payload.external_id,
            )

        if payload.source_type == "agent_capture":
            source_ref = payload.source_ref
            external_id = payload.external_id
            raw_text = payload.raw_content

            if payload.agent_run_id:
                run = db.scalar(
                    select(AgentRun).where(
                        AgentRun.id == payload.agent_run_id,
                        AgentRun.owner_id == current_user.id,
                    )
                )
                if run is None:
                    raise AppError(
                        message="Agent run not found.",
                        code="agent_run_not_found",
                        status_code=status.HTTP_404_NOT_FOUND,
                    )
                if run.project_id and run.project_id != project.id:
                    raise AppError(
                        message="Agent run belongs to a different project.",
                        code="agent_run_project_mismatch",
                        status_code=status.HTTP_400_BAD_REQUEST,
                    )
                source_ref = source_ref or f"agent-run:{run.id}"
                external_id = external_id or f"agent_capture:{run.id}"
                if not raw_text:
                    lines = [
                        f"Problem Statement: {run.problem_statement}",
                        f"Recommended Action: {run.recommended_action}",
                        f"Recommendation: {run.recommendation}",
                        f"Reasoning: {run.reasoning}",
                    ]
                    if run.problem_context:
                        lines.append(f"Problem Context: {run.problem_context}")
                    if run.outcome_notes:
                        lines.append(f"Recorded Notes ({run.outcome_status}): {run.outcome_notes}")
                    raw_text = "\n\n".join(lines)

            if not raw_text:
                raise AppError(
                    message="Provide agent_run_id or raw_content for agent_capture.",
                    code="ingestion_source_required",
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                )
            sanitized = sanitize_sensitive_text(raw_text, settings=self._settings)
            return (
                sanitized,
                source_ref or "agent-capture",
                payload.source_url,
                external_id,
            )

        # payload.source_type == "github_pr"
        if payload.pr_number is None:
            raise AppError(
                message="pr_number is required when source_type is 'github_pr'.",
                code="pr_number_required",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        link = self._github._get_owned_project_link_or_error(db, current_user, project.id)
        pr_detail = await self._pr_service.get_pull_request_detail(
            db,
            current_user,
            project_id=project.id,
            pr_number=payload.pr_number,
        )

        # Enforce explicit consent before storing or sending private PR diffs to an external LLM.
        if (
            pr_detail.is_private
            and payload.normalize_with_ai
            and payload.include_pr_diffs
            and not payload.allow_private_code_llm_disclosure
        ):
            raise AppError(
                message=(
                    "Private repository pull request diffs require explicit disclosure consent "
                    "before sending code to the external LLM. Set allow_private_code_llm_disclosure=true "
                    "or include_pr_diffs=false."
                ),
                code="private_code_consent_required",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        allow_patches = payload.include_pr_diffs and (
            (not pr_detail.is_private)
            or (not payload.normalize_with_ai)
            or payload.allow_private_code_llm_disclosure
        )

        pr_lines = [
            f"Repository: {pr_detail.full_name} (private={pr_detail.is_private})",
            f"Pull Request #{pr_detail.number}: {pr_detail.title}",
            f"Author: {pr_detail.author_login} | Branches: {pr_detail.head_ref} -> {pr_detail.base_ref}",
            f"PR State: {pr_detail.state} (note: merged/closed PR status is NOT verification of production testing)",
        ]
        if pr_detail.body:
            pr_lines.extend(["", "Description:", pr_detail.body])

        if pr_detail.changed_files:
            pr_lines.extend(["", f"Changed Files ({len(pr_detail.changed_files)}):"])
            for cf in pr_detail.changed_files[:25]:
                pr_lines.append(
                    f"- {cf.filename} ({cf.status}, +{cf.additions}/-{cf.deletions})"
                )
                if cf.patch_redacted_reason:
                    pr_lines.append(f"  [{cf.patch_redacted_reason}]")
                elif allow_patches and cf.patch_preview:
                    pr_lines.append(cf.patch_preview)
                elif not allow_patches and cf.patch_preview:
                    pr_lines.append("  [Diff patch withheld pending private-code disclosure consent]")

        sanitized_pr = sanitize_sensitive_text("\n".join(pr_lines), settings=self._settings)
        default_ref = (
            f"demo-pr:{pr_detail.full_name}#{pr_detail.number}"
            if pr_detail.is_demo_fixture
            else f"github:{pr_detail.full_name}#{pr_detail.number}"
        )
        default_url = (
            pr_detail.html_url
            if pr_detail.html_url and pr_detail.html_url.startswith("https://")
            else None
        )
        default_external_id = f"github_pr:{link.github_repo_id}:{pr_detail.number}"
        return (
            sanitized_pr,
            payload.source_ref or default_ref,
            payload.source_url or default_url,
            payload.external_id or default_external_id,
        )

    async def create_candidate(
        self,
        db: Session,
        current_user: User,
        *,
        project_id: str,
        payload: IngestionCandidateCreate,
    ) -> IngestionCandidateResponse:
        """Collect source data, persist candidate safely, and run optional AI normalization."""
        project = get_owned_project_or_404(db, project_id, current_user.id)

        sanitized_source, source_ref, source_url, external_id = (
            await self._prepare_source_bundle(db, current_user, project, payload)
        )
        content_hash = compute_content_hash(sanitized_source)

        manual_draft: NormalizedExperienceDraft | None = None
        if payload.draft is not None:
            manual_draft = ExperienceNormalizer._sanitize_draft(
                payload.draft, settings=self._settings
            )

        if not payload.normalize_with_ai and manual_draft is None:
            raise AppError(
                message="Provide draft fields when normalize_with_ai is false.",
                code="draft_required_without_ai",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        candidate = IngestionCandidate(
            project_id=project.id,
            author_id=current_user.id,
            source_type=payload.source_type,
            source_ref=source_ref,
            source_url=source_url,
            external_id=external_id,
            title=(manual_draft.title if manual_draft else payload.title),
            raw_content=sanitized_source,
            normalized_payload_json=(
                manual_draft.model_dump() if manual_draft is not None else None
            ),
            content_hash=content_hash,
            status="pending_review",
            confidence=(manual_draft.confidence if manual_draft else None),
        )
        db.add(candidate)
        db.commit()
        db.refresh(candidate)

        if payload.normalize_with_ai:
            outcome = await self._normalizer.normalize(
                project_name=project.name,
                source_type=payload.source_type,
                sanitized_source=sanitized_source,
                source_ref=source_ref,
                suggested_title=payload.title,
            )
            if not outcome.success or outcome.draft is None:
                candidate.status = "failed"
                candidate.normalization_error = outcome.error or "AI normalization failed."
                db.add(candidate)
                db.commit()
                db.refresh(candidate)
                raise AppError(
                    message=candidate.normalization_error,
                    code=outcome.error_code or "llm_normalization_failed",
                    status_code=outcome.status_code,
                    details={
                        "candidate_id": candidate.id,
                        "project_id": project.id,
                        "status": candidate.status,
                    },
                )

            candidate.title = outcome.draft.title
            candidate.normalized_payload_json = outcome.draft.model_dump()
            candidate.confidence = outcome.draft.confidence
            candidate.status = "pending_review"
            candidate.normalization_error = None
            db.add(candidate)
            db.commit()
            db.refresh(candidate)

        return self._serialize_candidate(db, candidate, project.name)

    async def create_candidate_from_document(
        self,
        db: Session,
        current_user: User,
        *,
        project_id: str,
        upload_file: UploadFile,
        normalize_with_ai: bool = False,
        title_hint: str | None = None,
    ) -> IngestionCandidateResponse:
        """Validate, extract, sanitize, and stage an uploaded .md/.txt/.pdf as a candidate."""
        project = get_owned_project_or_404(db, project_id, current_user.id)
        extracted = await extract_uploaded_document(
            upload_file, settings=self._settings
        )

        sanitized_text = sanitize_sensitive_text(
            extracted.extracted_text, settings=self._settings
        )
        content_hash = compute_content_hash(sanitized_text)
        source_ref = f"doc:{extracted.original_filename}"
        external_id = f"doc_sha256:{extracted.document_sha256}"
        clean_title_hint = (title_hint or "").strip()[:255] or extracted.original_filename

        doc_provenance = DocumentProvenance(
            document_id=extracted.document_id,
            original_filename=extracted.original_filename,
            document_type=extracted.document_type,
            mime_type=extracted.mime_type,
            size_bytes=extracted.size_bytes,
            document_sha256=extracted.document_sha256,
            content_hash=content_hash,
            extracted_chars=len(sanitized_text),
            truncated=extracted.truncated,
            page_count=extracted.page_count,
            uploaded_at=extracted.uploaded_at,
        )

        candidate = IngestionCandidate(
            project_id=project.id,
            author_id=current_user.id,
            source_type="document_upload",
            source_ref=source_ref,
            source_url=None,
            external_id=external_id,
            title=clean_title_hint,
            raw_content=sanitized_text,
            normalized_payload_json=None,
            content_hash=content_hash,
            status="pending_review",
            confidence=None,
            metadata_json={"document": doc_provenance.model_dump(mode="json")},
        )
        db.add(candidate)
        db.commit()
        db.refresh(candidate)

        if normalize_with_ai:
            outcome = await self._normalizer.normalize(
                project_name=project.name,
                source_type="document_upload",
                sanitized_source=sanitized_text,
                source_ref=source_ref,
                suggested_title=clean_title_hint,
            )
            if not outcome.success or outcome.draft is None:
                candidate.status = "failed"
                candidate.normalization_error = (
                    outcome.error or "AI normalization failed for uploaded document."
                )
                db.add(candidate)
                db.commit()
                db.refresh(candidate)
                raise AppError(
                    message=candidate.normalization_error,
                    code=outcome.error_code or "llm_normalization_failed",
                    status_code=outcome.status_code,
                    details={
                        "candidate_id": candidate.id,
                        "project_id": project.id,
                        "status": candidate.status,
                        "document_metadata": doc_provenance.model_dump(mode="json"),
                    },
                )

            candidate.title = outcome.draft.title
            candidate.normalized_payload_json = outcome.draft.model_dump()
            candidate.confidence = outcome.draft.confidence
            candidate.status = "pending_review"
            candidate.normalization_error = None
            db.add(candidate)
            db.commit()
            db.refresh(candidate)

        return self._serialize_candidate(db, candidate, project.name)

    def list_candidates(
        self,
        db: Session,
        current_user: User,
        *,
        project_id: str,
        status_filter: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> PaginatedIngestionCandidatesResponse:
        """List ingestion candidates belonging to an owned project."""
        project = get_owned_project_or_404(db, project_id, current_user.id)
        conditions = [IngestionCandidate.project_id == project.id]
        if status_filter:
            conditions.append(IngestionCandidate.status == status_filter)

        total = (
            db.scalar(
                select(func.count())
                .select_from(IngestionCandidate)
                .where(*conditions)
            )
            or 0
        )
        offset = (page - 1) * page_size
        rows = db.scalars(
            select(IngestionCandidate)
            .where(*conditions)
            .order_by(IngestionCandidate.created_at.desc())
            .offset(offset)
            .limit(page_size)
        ).all()

        return PaginatedIngestionCandidatesResponse(
            items=[self._serialize_candidate(db, row, project.name) for row in rows],
            total=total,
            page=page,
            page_size=page_size,
        )

    def get_candidate(
        self,
        db: Session,
        current_user: User,
        *,
        candidate_id: str,
    ) -> IngestionCandidateResponse:
        """Return details of an owned ingestion candidate."""
        candidate, project = self._get_owned_candidate_or_404(
            db, candidate_id, current_user.id
        )
        return self._serialize_candidate(db, candidate, project.name)

    def update_candidate(
        self,
        db: Session,
        current_user: User,
        *,
        candidate_id: str,
        payload: IngestionCandidateUpdate,
    ) -> IngestionCandidateResponse:
        """Edit normalized draft fields while pending review (or recover a failed candidate)."""
        candidate, project = self._get_owned_candidate_or_404(
            db, candidate_id, current_user.id
        )
        if candidate.status in {"approved", "rejected"}:
            raise AppError(
                message=f"Cannot edit a candidate that is already {candidate.status}.",
                code="candidate_finalized",
                status_code=status.HTTP_409_CONFLICT,
            )

        update_data = payload.model_dump(exclude_unset=True)
        existing_draft = (
            dict(candidate.normalized_payload_json)
            if isinstance(candidate.normalized_payload_json, dict)
            else {}
        )
        if candidate.title and "title" not in existing_draft:
            existing_draft["title"] = candidate.title

        for key in (
            "title",
            "experience_type",
            "description",
            "problem_context",
            "implementation_details",
            "technologies",
            "resolution",
            "confidence",
        ):
            if key in update_data:
                existing_draft[key] = update_data[key]

        try:
            validated_draft = NormalizedExperienceDraft.model_validate(existing_draft)
        except ValidationError as exc:
            first_err = exc.errors()[0]["msg"] if exc.errors() else "Invalid candidate draft fields."
            raise AppError(
                message=f"Candidate draft validation failed: {first_err}",
                code="invalid_candidate_draft",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                details=exc.errors(),
            ) from exc

        cleaned_draft = ExperienceNormalizer._sanitize_draft(
            validated_draft, settings=self._settings
        )
        candidate.normalized_payload_json = cleaned_draft.model_dump()
        candidate.title = cleaned_draft.title
        candidate.confidence = cleaned_draft.confidence
        if "review_notes" in update_data:
            candidate.review_notes = update_data["review_notes"]
        if candidate.status == "failed":
            candidate.status = "pending_review"
            candidate.normalization_error = None

        db.add(candidate)
        db.commit()
        db.refresh(candidate)
        return self._serialize_candidate(db, candidate, project.name)

    def _resolve_initial_verification(
        self,
        db: Session,
        current_user: User,
        candidate: IngestionCandidate,
    ) -> str:
        """Keep approved candidates unverified unless backed by an owned successfully_tested run."""
        if candidate.source_type != "agent_capture":
            return "unverified"

        run_id: str | None = None
        if candidate.external_id and candidate.external_id.startswith("agent_capture:"):
            run_id = candidate.external_id.split(":", 1)[1].strip()
        elif candidate.source_ref and candidate.source_ref.startswith("agent-run:"):
            run_id = candidate.source_ref.split(":", 1)[1].strip()

        if not run_id:
            return "unverified"

        run = db.scalar(
            select(AgentRun).where(
                AgentRun.id == run_id,
                AgentRun.owner_id == current_user.id,
            )
        )
        if run is not None and run.outcome_status == "successfully_tested":
            return "verified"
        return "unverified"

    async def approve_candidate(
        self,
        db: Session,
        current_user: User,
        *,
        candidate_id: str,
        payload: IngestionApproveRequest | None = None,
    ) -> IngestionApproveResponse:
        """Atomically promote a pending candidate to EngineeringExperience and enqueue Hindsight outbox."""
        candidate, project = self._get_owned_candidate_or_404(
            db, candidate_id, current_user.id
        )

        # Idempotency: repeated approval of an already-approved candidate returns existing memory.
        if candidate.status == "approved":
            if candidate.approved_experience_id:
                existing_exp = db.get(
                    EngineeringExperience, candidate.approved_experience_id
                )
                if existing_exp is not None:
                    return IngestionApproveResponse(
                        candidate=self._serialize_candidate(db, candidate, project.name),
                        experience=serialize_experience(existing_exp, project.name),
                        already_approved=True,
                    )
            raise AppError(
                message="Candidate is already approved.",
                code="candidate_already_approved",
                status_code=status.HTTP_409_CONFLICT,
            )

        if candidate.status == "rejected":
            raise AppError(
                message="Rejected candidates cannot be approved.",
                code="candidate_rejected",
                status_code=status.HTTP_409_CONFLICT,
            )

        if candidate.status != "pending_review" or not isinstance(
            candidate.normalized_payload_json, dict
        ):
            raise AppError(
                message="Candidate must have a valid normalized draft in pending_review status before approval.",
                code="candidate_not_ready_for_approval",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        try:
            draft = NormalizedExperienceDraft.model_validate(
                candidate.normalized_payload_json
            )
        except ValidationError as exc:
            raise AppError(
                message="Normalized candidate payload is invalid and cannot be approved.",
                code="invalid_candidate_draft",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                details=exc.errors(),
            ) from exc

        verification_status = self._resolve_initial_verification(
            db, current_user, candidate
        )
        now = _utc_now()
        provenance_meta: dict[str, Any] = {
            "ingestion_candidate_id": candidate.id,
            "source_type": candidate.source_type,
            "source_ref": candidate.source_ref,
            "source_url": candidate.source_url,
            "external_id": candidate.external_id,
            "content_hash": candidate.content_hash,
            "normalization_confidence": draft.confidence,
            "approved_at": now.isoformat(),
        }
        if isinstance(candidate.metadata_json, dict) and isinstance(
            candidate.metadata_json.get("document"), dict
        ):
            provenance_meta["document"] = candidate.metadata_json["document"]

        coordinator = HindsightSyncCoordinator(hindsight_service=self._hindsight)
        retain_job_id: str | None = None
        try:
            experience = EngineeringExperience(
                project_id=project.id,
                author_id=current_user.id,
                title=draft.title,
                category=draft.experience_type,
                summary=draft.description,
                problem_context=draft.problem_context,
                implementation_details=draft.implementation_details,
                tags=list(draft.technologies),
                verification_status=verification_status,
                resolution=draft.resolution,
                source_type=candidate.source_type,
                source_ref=candidate.source_ref,
                source_url=candidate.source_url,
                external_id=candidate.external_id,
                content_hash=candidate.content_hash,
                hindsight_sync_status="pending",
                sync_revision=1,
                metadata_json={"provenance": provenance_meta},
            )
            db.add(experience)
            db.flush()

            retain_job = coordinator.enqueue_retain(
                db,
                experience,
                project,
                current_user.id,
                reset_to_pending=True,
            )
            db.flush()
            retain_job_id = retain_job.id

            candidate.status = "approved"
            candidate.approved_experience_id = experience.id
            candidate.reviewed_at = now
            if payload and payload.review_notes is not None:
                candidate.review_notes = payload.review_notes
            db.add(candidate)
            db.commit()
        except Exception:
            db.rollback()
            raise

        # Attempt immediate sync via the durable 2K.1 outbox; outages keep job pending cleanly.
        if retain_job_id is not None:
            await coordinator.process_job_now(
                db, retain_job_id, ignore_retry_schedule=True
            )
        db.refresh(experience)
        db.refresh(candidate)
        db.refresh(project)

        return IngestionApproveResponse(
            candidate=self._serialize_candidate(db, candidate, project.name),
            experience=serialize_experience(experience, project.name),
            already_approved=False,
        )

    def reject_candidate(
        self,
        db: Session,
        current_user: User,
        *,
        candidate_id: str,
        payload: IngestionRejectRequest | None = None,
    ) -> IngestionCandidateResponse:
        """Reject a pending or failed candidate with optional review notes."""
        candidate, project = self._get_owned_candidate_or_404(
            db, candidate_id, current_user.id
        )
        if candidate.status == "approved":
            raise AppError(
                message="Approved candidates cannot be rejected.",
                code="candidate_already_approved",
                status_code=status.HTTP_409_CONFLICT,
            )

        if candidate.status != "rejected":
            candidate.status = "rejected"
            candidate.reviewed_at = _utc_now()
        if payload and payload.review_notes is not None:
            candidate.review_notes = payload.review_notes

        db.add(candidate)
        db.commit()
        db.refresh(candidate)
        return self._serialize_candidate(db, candidate, project.name)
