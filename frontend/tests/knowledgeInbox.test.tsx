import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../src/contexts/ToastContext";
import { Sidebar } from "../src/components/layout/Sidebar";
import { CandidateReviewPage } from "../src/pages/CandidateReviewPage";
import { KnowledgeInboxPage } from "../src/pages/KnowledgeInboxPage";
import { MemoriesPage } from "../src/pages/MemoriesPage";
import { ProjectsPage } from "../src/pages/ProjectsPage";
import { PullRequestIntelligencePage } from "../src/pages/PullRequestIntelligencePage";
import * as api from "../src/services/api";
import type {
  Experience,
  IngestionApproveResponse,
  IngestionCandidate,
  Project,
  PullRequestDetailResponse,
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

const mockLogout = vi.fn();

vi.mock("../src/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: MOCK_USER,
    token: "fake-jwt",
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: mockLogout,
    refreshUser: vi.fn(),
  }),
}));

vi.mock("../src/services/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/api")>();
  return {
    ...actual,
    fetchProjects: vi.fn(),
    fetchProject: vi.fn(),
    fetchExperiences: vi.fn(),
    fetchExperience: vi.fn(),
    fetchProjectIngestionCandidates: vi.fn(),
    fetchIngestionCandidate: vi.fn(),
    createIngestionCandidate: vi.fn(),
    updateIngestionCandidate: vi.fn(),
    approveIngestionCandidate: vi.fn(),
    rejectIngestionCandidate: vi.fn(),
    fetchProjectPullRequests: vi.fn(),
    fetchProjectPullRequestDetail: vi.fn(),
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
  github_link: {
    id: "link-1",
    project_id: "proj-1",
    installation_id: 777,
    github_repo_id: 888999,
    full_name: "acme/auth-gateway",
    default_branch: "main",
    is_private: true,
    permissions: { pull: true },
    index_status: "indexed",
    indexed_branch: "main",
    last_indexed_sha: "abc1234",
    last_indexed_at: "2026-12-10T10:00:00Z",
    indexed_files_count: 10,
    indexed_chunks_count: 25,
    skipped_files_count: 0,
    last_error: null,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-10T10:00:00Z",
  },
  experience_count: 1,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-10T10:00:00Z",
};

function makeCandidate(
  overrides: Partial<IngestionCandidate> = {},
): IngestionCandidate {
  return {
    id: "cand-1",
    project_id: "proj-1",
    project_name: "Auth Gateway",
    author_id: MOCK_USER.id,
    source_type: "manual_notes",
    source_ref: "manual-notes",
    source_url: null,
    external_id: null,
    title: "Redis Lock for Refresh Tokens",
    raw_content: "Concurrent mobile refresh calls caused rotation race.",
    normalized_payload: {
      title: "Redis Lock for Refresh Tokens",
      experience_type: "solution",
      description: "Serialize refresh rotations using Redis NX lock.",
      problem_context: null,
      implementation_details: "6s lock TTL keyed by family_id.",
      technologies: ["Python", "Redis"],
      resolution: null,
      confidence: "high",
    },
    content_hash: "a".repeat(64),
    status: "pending_review",
    confidence: "high",
    normalization_error: null,
    review_notes: null,
    approved_experience_id: null,
    reviewed_at: null,
    duplicate_warning: {
      has_duplicate: false,
      match_reason: null,
      existing_candidate_id: null,
      existing_candidate_status: null,
      existing_experience_id: null,
      existing_experience_title: null,
      message: null,
    },
    created_at: "2026-12-12T10:00:00Z",
    updated_at: "2026-12-12T10:00:00Z",
    ...overrides,
  };
}

function makeExperience(overrides: Partial<Experience> = {}): Experience {
  return {
    id: "exp-approved-1",
    project_id: "proj-1",
    project_name: "Auth Gateway",
    author_id: MOCK_USER.id,
    title: "Redis Lock for Refresh Tokens",
    experience_type: "solution",
    description: "Serialize refresh rotations using Redis NX lock.",
    problem_context: null,
    implementation_details: "6s lock TTL keyed by family_id.",
    technologies: ["Python", "Redis"],
    verification_status: "unverified",
    resolution: null,
    source_type: "manual_notes",
    source_ref: "manual-notes",
    source_url: null,
    external_id: null,
    content_hash: "a".repeat(64),
    hindsight_memory_id: null,
    hindsight_synced_at: null,
    hindsight_sync_status: "pending",
    hindsight_sync_error: null,
    sync_revision: 1,
    created_at: "2026-12-12T10:05:00Z",
    updated_at: "2026-12-12T10:05:00Z",
    ...overrides,
  };
}

function renderWithRouter(ui: React.ReactElement, initialEntries = ["/inbox"]) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </ToastProvider>,
  );
}

describe("Knowledge Inbox & Candidate Review UI (2K.3B)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.fetchProjects).mockResolvedValue({
      items: [MOCK_PROJECT],
      total: 1,
      page: 1,
      page_size: 100,
    });
    vi.mocked(api.fetchProject).mockResolvedValue(MOCK_PROJECT);
  });

  it("1-2. loads Knowledge Inbox with status filtering and pagination", async () => {
    const page1Items = Array.from({ length: 12 }, (_, idx) =>
      makeCandidate({
        id: `cand-${idx + 1}`,
        title: `Candidate #${idx + 1}`,
      }),
    );
    const page2Items = [
      makeCandidate({
        id: "cand-13",
        title: "Candidate #13 on Page 2",
        status: "approved",
      }),
    ];

    vi.mocked(api.fetchProjectIngestionCandidates).mockImplementation(
      async (_pid, opts) => {
        if (opts?.status === "rejected") {
          return {
            items: [
              makeCandidate({
                id: "cand-rej",
                title: "Rejected Duplicate Draft",
                status: "rejected",
              }),
            ],
            total: 1,
            page: 1,
            page_size: 12,
          };
        }
        if ((opts?.page ?? 1) === 2) {
          return { items: page2Items, total: 13, page: 2, page_size: 12 };
        }
        return { items: page1Items, total: 13, page: 1, page_size: 12 };
      },
    );

    renderWithRouter(<KnowledgeInboxPage />);

    expect(await screen.findByText("Candidate #1")).toBeInTheDocument();
    expect(screen.getByText(/Page 1 of 2/i)).toBeInTheDocument();

    // Pagination Next -> loads page 2
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      await screen.findByText("Candidate #13 on Page 2"),
    ).toBeInTheDocument();

    // Status filter -> Rejected
    fireEvent.click(screen.getByRole("tab", { name: "Rejected" }));
    expect(
      await screen.findByText("Rejected Duplicate Draft"),
    ).toBeInTheDocument();
    expect(api.fetchProjectIngestionCandidates).toHaveBeenCalledWith(
      "proj-1",
      expect.objectContaining({ status: "rejected" }),
    );
  });

  it("3. submits manual notes into Knowledge Inbox", async () => {
    const user = userEvent.setup();
    const createdManual = makeCandidate({
      id: "cand-manual-ok",
      title: "Recovered Manual Entry",
    });

    vi.mocked(api.fetchProjectIngestionCandidates).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 12,
    });
    vi.mocked(api.createIngestionCandidate).mockResolvedValueOnce(
      createdManual,
    );
    vi.mocked(api.fetchIngestionCandidate).mockResolvedValueOnce(createdManual);

    renderWithRouter(
      <Routes>
        <Route path="/inbox" element={<KnowledgeInboxPage />} />
        <Route path="/inbox/:candidateId" element={<CandidateReviewPage />} />
      </Routes>,
      ["/inbox"],
    );

    await screen.findByText(/No ingestion candidates/i);
    await user.click(
      screen.getByRole("button", { name: /Capture Engineering Knowledge/i }),
    );

    await user.type(
      screen.getByLabelText(/Problem Description or Incident Notes/i),
      "Redis lock eliminates duplicate mobile token rotations.",
    );
    await user.click(
      screen.getByRole("button", { name: /Submit & Normalize/i }),
    );

    expect(
      await screen.findByRole("heading", { name: "Recovered Manual Entry" }),
    ).toBeInTheDocument();
  });

  it("4. preserves raw notes on AI normalization failure and recovers failed candidate via PATCH", async () => {
    const user = userEvent.setup();
    const failedCandidate = makeCandidate({
      id: "cand-failed-1",
      title: null,
      normalized_payload: null,
      raw_content: "Raw notes preserved when Groq timed out.",
      status: "failed",
      confidence: null,
      normalization_error: "LLM provider unavailable.",
    });

    vi.mocked(api.fetchProjectIngestionCandidates).mockResolvedValue({
      items: [failedCandidate],
      total: 1,
      page: 1,
      page_size: 12,
    });
    vi.mocked(api.createIngestionCandidate).mockRejectedValueOnce(
      new api.ApiClientError("LLM provider unavailable.", 503, "llm_disabled", {
        candidate_id: "cand-failed-1",
        project_id: "proj-1",
        status: "failed",
      }),
    );

    renderWithRouter(
      <Routes>
        <Route path="/inbox" element={<KnowledgeInboxPage />} />
      </Routes>,
      ["/inbox"],
    );

    await screen.findByText(/Normalization failed — manual draft recovery needed/i);
    await user.click(
      screen.getByRole("button", { name: /^Capture Knowledge$/i }),
    );
    await user.type(
      screen.getByLabelText(/Problem Description or Incident Notes/i),
      "Raw notes preserved when Groq timed out.",
    );
    await user.click(
      screen.getByRole("button", { name: /Submit & Normalize/i }),
    );

    const recoverLink = await screen.findByRole("link", {
      name: /Open Preserved Failed Candidate to Recover Draft/i,
    });
    expect(recoverLink).toHaveAttribute("href", "/inbox/cand-failed-1");
  });

  it("4b. recovers a preserved failed candidate on CandidateReviewPage into Pending Review", async () => {
    const user = userEvent.setup();
    const failedCandidate = makeCandidate({
      id: "cand-failed-1",
      title: null,
      normalized_payload: null,
      raw_content: "Raw notes preserved when Groq timed out.",
      status: "failed",
      confidence: null,
      normalization_error: "LLM provider unavailable.",
    });
    const recoveredCandidate = makeCandidate({
      id: "cand-failed-1",
      title: "Manual Recovery Title",
      status: "pending_review",
      normalization_error: null,
    });

    vi.mocked(api.fetchIngestionCandidate).mockResolvedValueOnce(
      failedCandidate,
    );
    vi.mocked(api.updateIngestionCandidate).mockResolvedValueOnce(
      recoveredCandidate,
    );

    renderWithRouter(
      <Routes>
        <Route path="/inbox/:candidateId" element={<CandidateReviewPage />} />
      </Routes>,
      ["/inbox/cand-failed-1"],
    );

    expect(
      await screen.findByText(
        /AI normalization failed — submitted source content was preserved/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Raw notes preserved when Groq timed out\./i),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^Title \*/i), "Manual Recovery Title");
    await user.type(
      screen.getByLabelText(/^Description \*/i),
      "Manually filled recovery description explaining Redis timeout fix.",
    );
    await user.click(
      screen.getByRole("button", {
        name: /Save Draft & Move to Pending Review/i,
      }),
    );

    await waitFor(() => {
      expect(api.updateIngestionCandidate).toHaveBeenCalledWith(
        "cand-failed-1",
        expect.objectContaining({ title: "Manual Recovery Title" }),
      );
    });
    expect(
      await screen.findByRole("button", { name: /Approve & Remember/i }),
    ).toBeInTheDocument();
  });

  it("5-9 & 12. renders candidate details, edits draft, approves once, shows unverified & Hindsight pending, and handles rejection", async () => {
    const user = userEvent.setup();
    const pendingCand = makeCandidate();
    const editedCand = makeCandidate({
      title: "Refined Redis Lock Pattern",
      normalized_payload: {
        ...pendingCand.normalized_payload!,
        title: "Refined Redis Lock Pattern",
      },
    });
    const approvedExp = makeExperience({
      title: "Refined Redis Lock Pattern",
      verification_status: "unverified",
      hindsight_sync_status: "pending",
    });
    const approveResult: IngestionApproveResponse = {
      candidate: makeCandidate({
        ...editedCand,
        status: "approved",
        approved_experience_id: approvedExp.id,
        reviewed_at: "2026-12-12T10:05:00Z",
      }),
      experience: approvedExp,
      already_approved: false,
    };

    vi.mocked(api.fetchIngestionCandidate).mockResolvedValueOnce(pendingCand);
    vi.mocked(api.updateIngestionCandidate).mockResolvedValueOnce(editedCand);
    vi.mocked(api.approveIngestionCandidate).mockResolvedValueOnce(
      approveResult,
    );

    renderWithRouter(
      <Routes>
        <Route path="/inbox/:candidateId" element={<CandidateReviewPage />} />
      </Routes>,
      ["/inbox/cand-1"],
    );

    expect(
      await screen.findByText(/Informational indicator of source clarity only/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Problem Context/i)).toHaveAttribute(
      "placeholder",
      "Not specified in source",
    );

    const titleInput = screen.getByLabelText(/^Title \*/i);
    await user.clear(titleInput);
    await user.type(titleInput, "Refined Redis Lock Pattern");
    expect(screen.getByText("Unsaved Edits")).toBeInTheDocument();

    // Approving saves unsaved edits and promotes into EngineeringExperience
    await user.click(
      screen.getByRole("button", { name: /Approve & Remember/i }),
    );

    await waitFor(() => {
      expect(api.updateIngestionCandidate).toHaveBeenCalledTimes(1);
      expect(api.approveIngestionCandidate).toHaveBeenCalledTimes(1);
    });

    expect(
      await screen.findByText(/Approved & Saved to Engineering Memories/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Unverified")).toBeInTheDocument();
    expect(screen.getByText("Sync Pending")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Open in Engineering Memories/i }),
    ).toHaveAttribute("href", "/memories?experienceId=exp-approved-1");

    // Duplicate approval prevented: Approve button is removed once approved
    expect(
      screen.queryByRole("button", { name: /Approve & Remember/i }),
    ).not.toBeInTheDocument();
  });

  it("9. rejects a pending candidate with optional reason and disallows approval", async () => {
    const user = userEvent.setup();
    const rejectableCand = makeCandidate({ id: "cand-reject-1" });
    const rejectedResp = makeCandidate({
      id: "cand-reject-1",
      status: "rejected",
      review_notes: "Duplicate finding",
      reviewed_at: "2026-12-12T11:00:00Z",
    });
    vi.mocked(api.fetchIngestionCandidate).mockResolvedValueOnce(rejectableCand);
    vi.mocked(api.rejectIngestionCandidate).mockResolvedValueOnce(rejectedResp);

    renderWithRouter(
      <Routes>
        <Route path="/inbox/:candidateId" element={<CandidateReviewPage />} />
      </Routes>,
      ["/inbox/cand-reject-1"],
    );

    await user.click(
      await screen.findByRole("button", { name: /Reject Candidate/i }),
    );
    await user.type(
      screen.getByLabelText(/Rejection Reason/i),
      "Duplicate finding",
    );
    await user.click(
      screen.getByRole("button", { name: /Confirm Rejection/i }),
    );

    expect(
      await screen.findByText(
        /Candidate Rejected — Not Stored as Permanent Engineering Memory/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Approve & Remember/i }),
    ).not.toBeInTheDocument();
  });

  it("10-11. creates GitHub PR draft from PullRequestIntelligencePage and enforces private-code consent errors", async () => {
    const user = userEvent.setup();
    const prDetail: PullRequestDetailResponse = {
      project_id: "proj-1",
      full_name: "acme/auth-gateway",
      is_private: true,
      number: 42,
      title: "Fix OAuth state cleanup after callback",
      state: "closed",
      draft: false,
      author_login: "octo-dev",
      head_ref: "fix/oauth-state",
      base_ref: "main",
      html_url: "https://github.com/acme/auth-gateway/pull/42",
      body: "Cleans used OAuth nonces.",
      created_at: "2026-12-10T10:00:00Z",
      updated_at: "2026-12-11T10:00:00Z",
      merged_at: "2026-12-11T12:00:00Z",
      additions: 10,
      deletions: 2,
      changed_files_count: 1,
      changed_files: [
        {
          filename: "app/auth.py",
          status: "modified",
          additions: 10,
          deletions: 2,
          changes: 12,
          patch_preview: "+cleanup_nonce()",
          patch_redacted_reason: null,
        },
      ],
    };

    vi.mocked(api.fetchProjectPullRequests).mockResolvedValue({
      project_id: "proj-1",
      full_name: "acme/auth-gateway",
      state_filter: "open",
      items: [
        {
          number: 42,
          title: prDetail.title,
          state: "closed",
          draft: false,
          author_login: "octo-dev",
          head_ref: "fix/oauth-state",
          base_ref: "main",
          html_url: prDetail.html_url,
          created_at: prDetail.created_at,
          updated_at: prDetail.updated_at,
          merged_at: prDetail.merged_at,
          body_preview: "Cleans used OAuth nonces.",
        },
      ],
      page: 1,
      page_size: 20,
    });
    vi.mocked(api.fetchProjectPullRequestDetail).mockResolvedValue(prDetail);
    vi.mocked(api.createIngestionCandidate)
      .mockRejectedValueOnce(
        new api.ApiClientError(
          "Private repository pull request diffs require explicit disclosure consent.",
          403,
          "private_code_consent_required",
        ),
      )
      .mockResolvedValueOnce(
        makeCandidate({
          id: "cand-pr-42",
          source_type: "github_pr",
          source_ref: "github:acme/auth-gateway#42",
        }),
      );

    renderWithRouter(
      <Routes>
        <Route
          path="/projects/:projectId/pull-requests"
          element={<PullRequestIntelligencePage />}
        />
      </Routes>,
      ["/projects/proj-1/pull-requests?pr=42"],
    );

    const openDraftBtn = await screen.findByRole("button", {
      name: /Create Knowledge Draft/i,
    });
    await user.click(openDraftBtn);

    expect(
      screen.getByText(/Approved memories stay/i),
    ).toBeInTheDocument();

    // First submit without private consent triggers explicit 403 error display
    const modalButtons = screen.getAllByRole("button", {
      name: /Create Knowledge Draft/i,
    });
    await user.click(modalButtons[modalButtons.length - 1]);
    expect(
      await screen.findByText(/explicit disclosure consent/i),
    ).toBeInTheDocument();

    // Grant private consent and submit cleanly
    await user.click(
      screen.getByLabelText(/Private repository disclosure consent/i),
    );
    await user.click(modalButtons[modalButtons.length - 1]);

    expect(
      await screen.findByRole("link", { name: /Review Knowledge Draft/i }),
    ).toHaveAttribute("href", "/inbox/cand-pr-42");
  });

  it("13. supports responsive mobile viewport and Sidebar Knowledge Inbox navigation", async () => {
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 390,
    });

    vi.mocked(api.fetchProjectIngestionCandidates).mockResolvedValue({
      items: [makeCandidate()],
      total: 1,
      page: 1,
      page_size: 12,
    });

    renderWithRouter(
      <Sidebar connectionState="connected" isOpen={true} onClose={vi.fn()} />,
      ["/inbox"],
    );
    expect(
      screen.getByRole("link", { name: /Knowledge Inbox/i }),
    ).toHaveAttribute("href", "/inbox");
  });

  it("14a. keeps existing Memories page working with Knowledge Inbox link and sync badges", async () => {
    vi.mocked(api.fetchExperiences).mockResolvedValue({
      items: [makeExperience({ hindsight_sync_status: "pending" })],
      total: 1,
      page: 1,
      page_size: 15,
    });

    renderWithRouter(<MemoriesPage />, ["/memories"]);
    expect(
      await screen.findByText("Redis Lock for Refresh Tokens"),
    ).toBeInTheDocument();
    expect(screen.getByText("Sync Pending")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Knowledge Inbox/i }),
    ).toHaveAttribute("href", "/inbox");
  });

  it("14b. keeps existing Projects page working cleanly", async () => {
    renderWithRouter(<ProjectsPage />, ["/projects"]);
    expect(
      await screen.findByRole("link", { name: "Auth Gateway" }),
    ).toBeInTheDocument();
  });
});
