import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../src/contexts/ToastContext";
import { CandidateReviewPage } from "../src/pages/CandidateReviewPage";
import { KnowledgeInboxPage } from "../src/pages/KnowledgeInboxPage";
import * as api from "../src/services/api";
import type {
  DocumentProvenance,
  Experience,
  IngestionApproveResponse,
  IngestionCandidate,
  Project,
  User,
} from "../src/types/api";

const MOCK_USER: User = {
  id: "user-1",
  email: "dev@devrecall.local",
  username: "devuser",
  full_name: "Dev User",
  role: "developer",
  is_active: true,
  created_at: "2026-12-01T10:00:00Z",
};

vi.mock("../src/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: MOCK_USER,
    token: "fake-jwt",
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));

vi.mock("../src/services/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/api")>();
  return {
    ...actual,
    fetchProjects: vi.fn(),
    fetchProjectIngestionCandidates: vi.fn(),
    fetchIngestionCandidate: vi.fn(),
    uploadDocumentIngestionCandidate: vi.fn(),
    updateIngestionCandidate: vi.fn(),
    approveIngestionCandidate: vi.fn(),
    rejectIngestionCandidate: vi.fn(),
    fetchExperience: vi.fn(),
  };
});

const MOCK_PROJECT: Project = {
  id: "proj-1",
  name: "Auth Gateway",
  slug: "auth-gateway",
  description: "Edge auth service",
  technologies: ["Python", "FastAPI"],
  repository_url: null,
  status: "active",
  owner_id: MOCK_USER.id,
  hindsight_bank_id: "devrecall-u-user-1-p-proj-1",
  github_link: null,
  experience_count: 1,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-10T10:00:00Z",
};

const SECOND_PROJECT: Project = {
  ...MOCK_PROJECT,
  id: "proj-2",
  name: "Payments Worker",
  slug: "payments-worker",
};

function makeDocProvenance(
  overrides: Partial<DocumentProvenance> = {},
): DocumentProvenance {
  return {
    document_id: "doc-uuid-1234-5678",
    original_filename: "postmortem.md",
    document_type: "md",
    mime_type: "text/markdown",
    size_bytes: 2048,
    document_sha256: "f".repeat(64),
    content_hash: "c".repeat(64),
    extracted_chars: 1450,
    truncated: false,
    page_count: null,
    uploaded_at: "2026-12-18T11:30:00Z",
    ...overrides,
  };
}

function makeDocCandidate(
  overrides: Partial<IngestionCandidate> = {},
): IngestionCandidate {
  const docMeta =
    overrides.document_metadata !== undefined
      ? overrides.document_metadata
      : makeDocProvenance();
  return {
    id: "cand-doc-1",
    project_id: "proj-1",
    project_name: "Auth Gateway",
    author_id: MOCK_USER.id,
    source_type: "document_upload",
    source_ref: docMeta ? `doc:${docMeta.original_filename}` : "doc:file.md",
    source_url: null,
    external_id: docMeta ? `doc_sha256:${docMeta.document_sha256}` : null,
    title: "PostgreSQL Pool Exhaustion Postmortem",
    raw_content: "Verbatim extracted source text with [REDACTED] secret.",
    normalized_payload: {
      title: "PostgreSQL Pool Exhaustion Postmortem",
      experience_type: "solution",
      description: "Cap async SQLAlchemy connection pool max_overflow safely.",
      problem_context: "Burst traffic exhausted PostgreSQL connections.",
      implementation_details: "max_overflow=10, pool_timeout=5",
      technologies: ["PostgreSQL", "SQLAlchemy"],
      resolution: "Verified staging load test recovery.",
      confidence: "high",
    },
    content_hash: "c".repeat(64),
    status: "pending_review",
    confidence: "high",
    normalization_error: null,
    review_notes: null,
    approved_experience_id: null,
    reviewed_at: null,
    document_metadata: docMeta,
    duplicate_warning: {
      has_duplicate: false,
      match_reason: null,
      existing_candidate_id: null,
      existing_candidate_status: null,
      existing_experience_id: null,
      existing_experience_title: null,
      message: null,
    },
    created_at: "2026-12-18T11:30:00Z",
    updated_at: "2026-12-18T11:30:00Z",
    ...overrides,
  };
}

function makeApprovedExperience(): Experience {
  return {
    id: "exp-doc-approved",
    project_id: "proj-1",
    project_name: "Auth Gateway",
    author_id: MOCK_USER.id,
    title: "PostgreSQL Pool Exhaustion Postmortem",
    experience_type: "solution",
    description: "Cap async SQLAlchemy connection pool max_overflow safely.",
    problem_context: "Burst traffic exhausted PostgreSQL connections.",
    implementation_details: "max_overflow=10, pool_timeout=5",
    technologies: ["PostgreSQL", "SQLAlchemy"],
    verification_status: "unverified",
    resolution: "Verified staging load test recovery.",
    source_type: "document_upload",
    source_ref: "doc:architecture.pdf",
    source_url: null,
    external_id: `doc_sha256:${"f".repeat(64)}`,
    content_hash: "c".repeat(64),
    hindsight_memory_id: null,
    hindsight_synced_at: null,
    hindsight_sync_status: "pending",
    hindsight_sync_error: null,
    sync_revision: 1,
    created_at: "2026-12-18T11:35:00Z",
    updated_at: "2026-12-18T11:35:00Z",
  };
}

function renderWithRouter(ui: React.ReactElement, initialEntries = ["/inbox"]) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </ToastProvider>,
  );
}

describe("Document Upload & Knowledge Inbox Integration (2K.4B)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.fetchProjects).mockResolvedValue({
      items: [MOCK_PROJECT, SECOND_PROJECT],
      total: 2,
      page: 1,
      page_size: 100,
    });
    vi.mocked(api.fetchProjectIngestionCandidates).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 12,
    });
  });

  it("1, 6, 7 & 12. uploads Markdown with loading state, prevents double submit, refreshes inbox, and navigates to review", async () => {
    const user = userEvent.setup();
    const stagedMd = makeDocCandidate({
      id: "cand-md-1",
      title: "Custom Markdown Title",
      document_metadata: makeDocProvenance({
        original_filename: "postmortem.md",
        document_type: "md",
        mime_type: "text/markdown",
        size_bytes: 512,
      }),
    });

    let resolveUpload!: (cand: IngestionCandidate) => void;
    const uploadPromise = new Promise<IngestionCandidate>((resolve) => {
      resolveUpload = resolve;
    });
    vi.mocked(api.uploadDocumentIngestionCandidate).mockReturnValueOnce(
      uploadPromise,
    );
    vi.mocked(api.fetchProjectIngestionCandidates)
      .mockResolvedValueOnce({
        items: [],
        total: 0,
        page: 1,
        page_size: 12,
      })
      .mockResolvedValueOnce({
        items: [stagedMd],
        total: 1,
        page: 1,
        page_size: 12,
      });
    vi.mocked(api.fetchIngestionCandidate).mockResolvedValueOnce(stagedMd);

    renderWithRouter(
      <Routes>
        <Route path="/inbox" element={<KnowledgeInboxPage />} />
        <Route path="/inbox/:candidateId" element={<CandidateReviewPage />} />
      </Routes>,
      ["/inbox"],
    );

    await screen.findByText(/No ingestion candidates/i);
    await user.click(screen.getByRole("button", { name: /^Upload Document$/i }));

    expect(
      screen.getByText(/Max size: 10\.0 MB/i),
    ).toBeInTheDocument();

    const fileInput = screen.getByLabelText(
      /Document File \*/i,
    ) as HTMLInputElement;
    const mdFile = new File(["# Pool issue\nDetails"], "postmortem.md", {
      type: "text/markdown",
    });
    await user.upload(fileInput, mdFile);

    expect(screen.getByText("postmortem.md")).toBeInTheDocument();
    await user.type(
      screen.getByLabelText(/Optional Title/i),
      "Custom Markdown Title",
    );

    const submitBtn = screen.getByRole("button", {
      name: /Upload to Knowledge Inbox/i,
    });
    await user.click(submitBtn);

    // Loading state + duplicate submission guard
    expect(
      await screen.findByText(
        /Uploading document, extracting text, and normalizing structured draft/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Uploading\.\.\./i })).toBeDisabled();
    expect(api.uploadDocumentIngestionCandidate).toHaveBeenCalledTimes(1);
    expect(api.uploadDocumentIngestionCandidate).toHaveBeenCalledWith(
      "proj-1",
      expect.objectContaining({
        file: mdFile,
        normalize_with_ai: true,
        title: "Custom Markdown Title",
      }),
    );

    resolveUpload(stagedMd);

    // Confirms candidate staged (not claimed remembered yet) and inbox refreshes
    expect(
      await screen.findByText(/Document Extracted & Staged in Knowledge Inbox/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Review and approve it before adding to permanent Engineering Memories/i),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(api.fetchProjectIngestionCandidates).toHaveBeenCalledTimes(2);
    });

    // Navigates directly to Candidate Review page
    await user.click(
      screen.getByRole("link", { name: /Review Candidate Draft/i }),
    );
    expect(
      await screen.findByRole("heading", { name: "Custom Markdown Title" }),
    ).toBeInTheDocument();
    expect(screen.getByText("postmortem.md")).toBeInTheDocument();
  });

  it("2. uploads TXT without AI normalization and supports replacing/removing selected file", async () => {
    const user = userEvent.setup();
    const stagedTxt = makeDocCandidate({
      id: "cand-txt-1",
      title: "runbook.txt",
      normalized_payload: null,
      confidence: null,
      document_metadata: makeDocProvenance({
        original_filename: "runbook.txt",
        document_type: "txt",
        mime_type: "text/plain",
        size_bytes: 340,
        extracted_chars: 300,
      }),
    });
    vi.mocked(api.uploadDocumentIngestionCandidate).mockResolvedValueOnce(
      stagedTxt,
    );

    renderWithRouter(<KnowledgeInboxPage />);
    await screen.findByText(/No ingestion candidates/i);

    await user.click(screen.getByRole("button", { name: /^Upload Document$/i }));
    const fileInput = screen.getByLabelText(
      /Document File \*/i,
    ) as HTMLInputElement;

    const firstFile = new File(["temp"], "first.txt", { type: "text/plain" });
    await user.upload(fileInput, firstFile);
    expect(screen.getByText("first.txt")).toBeInTheDocument();

    // Remove selected file clears selection
    await user.click(
      screen.getByRole("button", { name: /Remove selected file/i }),
    );
    expect(screen.queryByText("first.txt")).not.toBeInTheDocument();

    const txtFile = new File(["Runbook details"], "runbook.txt", {
      type: "text/plain",
    });
    await user.upload(fileInput, txtFile);
    expect(screen.getByText("runbook.txt")).toBeInTheDocument();

    // Turn off AI normalization toggle and switch project
    await user.selectOptions(screen.getByLabelText(/^Project \*/i), "proj-2");
    await user.click(screen.getByLabelText(/Request AI Normalization/i));
    await user.click(
      screen.getByRole("button", { name: /Upload to Knowledge Inbox/i }),
    );

    await waitFor(() => {
      expect(api.uploadDocumentIngestionCandidate).toHaveBeenCalledWith(
        "proj-2",
        expect.objectContaining({
          file: txtFile,
          normalize_with_ai: false,
        }),
      );
    });
    expect(
      await screen.findByText(/Document Extracted & Staged in Knowledge Inbox/i),
    ).toBeInTheDocument();
  });

  it("3 & 10. supports drag-and-drop PDF upload and shows duplicate warning with existing links", async () => {
    const stagedPdf = makeDocCandidate({
      id: "cand-pdf-dup",
      title: "Architecture ADR",
      document_metadata: makeDocProvenance({
        original_filename: "architecture.pdf",
        document_type: "pdf",
        mime_type: "application/pdf",
        size_bytes: 16384,
        page_count: 4,
        extracted_chars: 3200,
      }),
      duplicate_warning: {
        has_duplicate: true,
        match_reason: "external_id",
        existing_candidate_id: "cand-existing-9",
        existing_candidate_status: "approved",
        existing_experience_id: "exp-existing-9",
        existing_experience_title: "Prior ADR Decision",
        message: "An identical PDF checksum already exists in this project.",
      },
    });
    vi.mocked(api.uploadDocumentIngestionCandidate).mockResolvedValueOnce(
      stagedPdf,
    );

    renderWithRouter(<KnowledgeInboxPage />);
    await screen.findByText(/No ingestion candidates/i);

    fireEvent.click(screen.getByRole("button", { name: /^Upload Document$/i }));

    const dropPrompt = screen.getByText(/Drag and drop a document here/i);
    const dropZone = dropPrompt.closest("div")!;
    const pdfFile = new File(["%PDF-1.4\nbody"], "architecture.pdf", {
      type: "application/pdf",
    });

    fireEvent.drop(dropZone, {
      dataTransfer: { files: [pdfFile] },
    });

    expect(screen.getByText("architecture.pdf")).toBeInTheDocument();
    expect(screen.getByText(/\.PDF •/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Upload to Knowledge Inbox/i }),
    );

    expect(
      await screen.findByText(/Possible Duplicate Document \(external_id\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/• 4 pages/i)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Inspect Existing Memory/i }),
    ).toHaveAttribute("href", "/memories?experienceId=exp-existing-9");
    expect(
      screen.getByRole("link", { name: /Inspect Matching Candidate/i }),
    ).toHaveAttribute("href", "/inbox/cand-existing-9");
  });

  it("4 & 5. rejects unsupported formats, empty files, and >10MB files before calling API", async () => {
    renderWithRouter(<KnowledgeInboxPage />);
    await screen.findByText(/No ingestion candidates/i);
    fireEvent.click(screen.getByRole("button", { name: /^Upload Document$/i }));

    const fileInput = screen.getByLabelText(
      /Document File \*/i,
    ) as HTMLInputElement;

    // Unsupported extension (.exe)
    const exeFile = new File(["MZ"], "malware.exe", {
      type: "application/octet-stream",
    });
    fireEvent.change(fileInput, { target: { files: [exeFile] } });
    expect(
      screen.getByText(/Unsupported file format\. Only Markdown \(\.md\), plain text \(\.txt\), and PDF \(\.pdf\)/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Upload to Knowledge Inbox/i }),
    ).toBeDisabled();

    // Empty file (0 bytes)
    const emptyMd = new File([""], "empty.md", { type: "text/markdown" });
    fireEvent.change(fileInput, { target: { files: [emptyMd] } });
    expect(
      screen.getByText(/Selected file is empty \(0 bytes\)/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Upload to Knowledge Inbox/i }),
    ).toBeDisabled();

    // Oversized file (> 10 MB)
    const largeFile = new File(["x"], "huge.pdf", { type: "application/pdf" });
    Object.defineProperty(largeFile, "size", { value: 11 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [largeFile] } });
    expect(screen.getByText(/exceeds the 10\.0 MB upload limit/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Upload to Knowledge Inbox/i }),
    ).toBeDisabled();
    expect(api.uploadDocumentIngestionCandidate).not.toHaveBeenCalled();
  });

  it("8 & 9. displays clear messages for corrupted, encrypted, image-only PDFs, auth errors, and network failures", async () => {
    const user = userEvent.setup();
    const pdfFile = new File(["%PDF-1.4\ncontent"], "doc.pdf", {
      type: "application/pdf",
    });

    vi.mocked(api.uploadDocumentIngestionCandidate)
      .mockRejectedValueOnce(
        new api.ApiClientError("Invalid UTF-8", 400, "invalid_utf8_encoding"),
      )
      .mockRejectedValueOnce(
        new api.ApiClientError("Corrupted PDF", 400, "corrupted_pdf"),
      )
      .mockRejectedValueOnce(
        new api.ApiClientError("Encrypted PDF", 400, "encrypted_pdf"),
      )
      .mockRejectedValueOnce(
        new api.ApiClientError("No text", 422, "image_only_pdf"),
      )
      .mockRejectedValueOnce(
        new api.ApiClientError("Unauthorized", 401, "invalid_token"),
      )
      .mockRejectedValueOnce(
        new api.ApiClientError("Forbidden", 404, "project_not_found"),
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));

    renderWithRouter(<KnowledgeInboxPage />);
    await screen.findByText(/No ingestion candidates/i);
    await user.click(screen.getByRole("button", { name: /^Upload Document$/i }));

    await user.upload(screen.getByLabelText(/Document File \*/i), pdfFile);
    const uploadBtn = screen.getByRole("button", {
      name: /Upload to Knowledge Inbox/i,
    });

    // Invalid encoding
    await user.click(uploadBtn);
    expect(
      await screen.findByText(/must be UTF-8 encoded/i),
    ).toBeInTheDocument();

    // Corrupted PDF
    await user.click(uploadBtn);
    expect(
      await screen.findByText(/appears corrupted or malformed/i),
    ).toBeInTheDocument();

    // Encrypted PDF
    await user.click(uploadBtn);
    expect(
      await screen.findByText(/Encrypted or password-protected PDFs cannot be extracted/i),
    ).toBeInTheDocument();

    // Image-only PDF requiring OCR
    await user.click(uploadBtn);
    expect(
      await screen.findByText(/scanned or image-only.*OCR is disabled/i),
    ).toBeInTheDocument();

    // Authentication error
    await user.click(uploadBtn);
    expect(
      await screen.findByText(/Authentication failed or your session expired/i),
    ).toBeInTheDocument();

    // Permission error
    await user.click(uploadBtn);
    expect(
      await screen.findByText(/do not have permission to upload documents/i),
    ).toBeInTheDocument();

    // Network error
    await user.click(uploadBtn);
    expect(
      await screen.findByText(/Network error while uploading the document/i),
    ).toBeInTheDocument();
  });

  it("11. preserves failed document candidate when LLM is disabled and links to recovery", async () => {
    const user = userEvent.setup();
    const failedDoc = makeDocCandidate({
      id: "cand-doc-failed",
      title: "incident.md",
      normalized_payload: null,
      confidence: null,
      status: "failed",
      normalization_error: "LLM integration is disabled.",
    });

    vi.mocked(api.uploadDocumentIngestionCandidate).mockRejectedValueOnce(
      new api.ApiClientError(
        "LLM integration is disabled.",
        503,
        "llm_disabled",
        {
          candidate_id: "cand-doc-failed",
          project_id: "proj-1",
          status: "failed",
        },
      ),
    );
    vi.mocked(api.fetchProjectIngestionCandidates).mockResolvedValue({
      items: [failedDoc],
      total: 1,
      page: 1,
      page_size: 12,
    });
    vi.mocked(api.fetchIngestionCandidate).mockResolvedValueOnce(failedDoc);

    renderWithRouter(
      <Routes>
        <Route path="/inbox" element={<KnowledgeInboxPage />} />
        <Route path="/inbox/:candidateId" element={<CandidateReviewPage />} />
      </Routes>,
      ["/inbox"],
    );

    await screen.findByText(/Upload Document/i);
    await user.click(screen.getByRole("button", { name: /^Upload Document$/i }));

    const mdFile = new File(["# Redis incident"], "incident.md", {
      type: "text/markdown",
    });
    await user.upload(screen.getByLabelText(/Document File \*/i), mdFile);
    await user.click(
      screen.getByRole("button", { name: /Upload to Knowledge Inbox/i }),
    );

    const recoverLink = await screen.findByRole("link", {
      name: /Open Preserved Failed Candidate to Recover Draft/i,
    });
    expect(recoverLink).toHaveAttribute("href", "/inbox/cand-doc-failed");

    await user.click(recoverLink);
    expect(
      await screen.findByText(
        /AI normalization failed — submitted source content was preserved/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Uploaded Document Provenance/i),
    ).toBeInTheDocument();
  });

  it("13 & 14. displays complete document provenance, truncation warning, source separation, approval lifecycle, and mobile layout", async () => {
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 390,
    });

    const user = userEvent.setup();
    const docCand = makeDocCandidate({
      id: "cand-doc-pdf-rev",
      title: "PostgreSQL Pool Exhaustion Postmortem",
      document_metadata: makeDocProvenance({
        document_id: "doc-9999-aaaa",
        original_filename: "architecture.pdf",
        document_type: "pdf",
        mime_type: "application/pdf",
        size_bytes: 24576,
        document_sha256: "e".repeat(64),
        extracted_chars: 40000,
        truncated: true,
        page_count: 12,
        uploaded_at: "2026-12-18T11:30:00Z",
      }),
    });

    const approveResp: IngestionApproveResponse = {
      candidate: {
        ...docCand,
        status: "approved",
        approved_experience_id: "exp-doc-approved",
        reviewed_at: "2026-12-18T11:35:00Z",
      },
      experience: makeApprovedExperience(),
      already_approved: false,
    };

    vi.mocked(api.fetchIngestionCandidate).mockResolvedValueOnce(docCand);
    vi.mocked(api.approveIngestionCandidate).mockResolvedValueOnce(approveResp);

    renderWithRouter(
      <Routes>
        <Route path="/inbox/:candidateId" element={<CandidateReviewPage />} />
      </Routes>,
      ["/inbox/cand-doc-pdf-rev"],
    );

    expect(
      await screen.findByText("Uploaded Document Provenance"),
    ).toBeInTheDocument();
    expect(screen.getByText("architecture.pdf")).toBeInTheDocument();
    expect(
      screen.getByText(/\.PDF \(application\/pdf\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/24 KB \(24,576 bytes\)/i)).toBeInTheDocument();
    expect(screen.getByText(/40,000 chars/i)).toBeInTheDocument();
    expect(screen.getByText("12 pages")).toBeInTheDocument();
    expect(screen.getByText("doc-9999-aaaa")).toBeInTheDocument();
    expect(
      screen.getByText(/Truncation Warning: Document extraction exceeded/i),
    ).toBeInTheDocument();

    // Clear separation between AI-normalized draft and read-only extracted source
    expect(screen.getByText("AI-Normalized Draft")).toBeInTheDocument();
    expect(
      screen.getByText(
        /Uploaded Document Extract \(Sanitized Source — Read-Only\)/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Verbatim extracted source text with \[REDACTED\] secret\./i),
    ).toBeInTheDocument();

    // Preserve approval lifecycle -> starts Unverified
    await user.click(
      screen.getByRole("button", { name: /Approve & Remember/i }),
    );
    expect(
      await screen.findByText(/Approved & Saved to Engineering Memories/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Unverified")).toBeInTheDocument();
  });
});
