"""Shared query and serialization helpers for API routes."""

from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.models.experience import EngineeringExperience
from app.models.github import GitHubRepositoryLink
from app.models.project import Project
from app.schemas.experience import ExperienceResponse
from app.schemas.github import ProjectGitHubLinkResponse
from app.schemas.project import ProjectResponse


def get_owned_project_or_404(
    db: Session,
    project_id: str,
    owner_id: str,
) -> Project:
    """Fetch a project owned by owner_id, or raise 404 to prevent ID enumeration."""
    project = db.scalar(
        select(Project).where(
            Project.id == project_id,
            Project.owner_id == owner_id,
        )
    )
    if project is None:
        raise AppError(
            message="Project not found.",
            code="project_not_found",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return project


def serialize_project(
    project: Project,
    experience_count: int = 0,
    github_link: GitHubRepositoryLink | None = None,
) -> ProjectResponse:
    """Convert a Project ORM row to a ProjectResponse."""
    serialized_link = (
        ProjectGitHubLinkResponse(
            id=github_link.id,
            project_id=github_link.project_id,
            installation_id=github_link.installation_id,
            github_repo_id=github_link.github_repo_id,
            full_name=github_link.full_name,
            default_branch=github_link.default_branch,
            is_private=github_link.is_private,
            permissions={"pull": True},
            index_status=github_link.index_status,
            indexed_branch=github_link.indexed_branch,
            last_indexed_sha=github_link.last_indexed_sha,
            last_indexed_at=github_link.last_indexed_at,
            indexed_files_count=github_link.indexed_files_count,
            indexed_chunks_count=github_link.indexed_chunks_count,
            skipped_files_count=github_link.skipped_files_count,
            last_error=github_link.last_error,
            is_demo_fixture=bool(
                github_link.installation_id == 0 and github_link.github_repo_id < 0
            ),
            created_at=github_link.created_at,
            updated_at=github_link.updated_at,
        )
        if github_link is not None
        else None
    )
    return ProjectResponse(
        id=project.id,
        name=project.name,
        slug=project.slug,
        description=project.description,
        technologies=list(project.technologies or []),
        repository_url=project.repository_url,
        status=project.status,
        owner_id=project.owner_id,
        hindsight_bank_id=project.hindsight_bank_id,
        github_link=serialized_link,
        experience_count=experience_count,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


def serialize_experience(
    experience: EngineeringExperience,
    project_name: str,
) -> ExperienceResponse:
    """Convert an EngineeringExperience ORM row to an ExperienceResponse."""
    return ExperienceResponse(
        id=experience.id,
        project_id=experience.project_id,
        project_name=project_name,
        author_id=experience.author_id,
        title=experience.title,
        experience_type=experience.category,  # type: ignore[arg-type]
        description=experience.summary,
        problem_context=experience.problem_context,
        implementation_details=experience.implementation_details,
        technologies=list(experience.tags or []),
        verification_status=experience.verification_status,  # type: ignore[arg-type]
        resolution=experience.resolution,
        source_type=experience.source_type,
        source_ref=experience.source_ref,
        source_url=experience.source_url,
        external_id=experience.external_id,
        content_hash=experience.content_hash,
        hindsight_memory_id=experience.hindsight_memory_id,
        hindsight_synced_at=experience.hindsight_synced_at,
        hindsight_sync_status=experience.hindsight_sync_status,
        hindsight_sync_error=experience.hindsight_sync_error,
        sync_revision=experience.sync_revision,
        created_at=experience.created_at,
        updated_at=experience.updated_at,
    )
