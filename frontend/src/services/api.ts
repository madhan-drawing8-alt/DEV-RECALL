import type {
  AgentAnalyzePayload,
  AgentOutcomePayload,
  AgentOutcomeStatus,
  AgentRunResponse,
  AgentStatusResponse,
  AuthTokenResponse,
  BatchSyncResponse,
  ChangePasswordPayload,
  CodeIndexStatusResponse,
  CodeIndexSyncRequest,
  CodeIndexSyncResponse,
  CodeSearchResponse,
  DashboardStatsResponse,
  Experience,
  ExperiencePayload,
  ExperienceType,
  ForgotPasswordPayload,
  ForgotPasswordResponse,
  GitHubBranchesResponse,
  GitHubConnectUrlResponse,
  GitHubDisconnectResponse,
  GitHubFileResponse,
  GitHubInstallationsResponse,
  GitHubRepositoriesResponse,
  GitHubStatusResponse,
  GitHubTreeResponse,
  HealthResponse,
  IndexedFilesResponse,
  IngestionApproveResponse,
  IngestionCandidate,
  IngestionCandidateCreatePayload,
  IngestionCandidateStatus,
  IngestionCandidateUpdatePayload,
  LoginPayload,
  PaginatedAgentRunsResponse,
  PaginatedExperiencesResponse,
  PaginatedIngestionCandidatesResponse,
  PaginatedProjectsResponse,
  PasswordActionResponse,
  ProfileUpdatePayload,
  Project,
  ProjectGitHubLink,
  ProjectGitHubLinkPayload,
  ProjectPayload,
  PullRequestAnalyzeRequest,
  PullRequestAnalyzeResponse,
  PullRequestDetailResponse,
  PullRequestListResponse,
  RecallBudget,
  RecallSearchResponse,
  RegisterPayload,
  ResetPasswordPayload,
  ResetPasswordValidateResponse,
  SearchResponse,
  SystemOverviewResponse,
  User,
  VerificationStatus,
} from "../types/api";

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, "");

const TOKEN_STORAGE_KEY = "devrecall_access_token";

let unauthorizedHandler: ((code?: string) => void) | null = null;

export function setUnauthorizedHandler(
  handler: ((code?: string) => void) | null,
): void {
  unauthorizedHandler = handler;
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota errors in restricted environments.
  }
}

export function clearStoredToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export class ApiClientError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(
    message: string,
    status?: number,
    code?: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseErrorMessage(response: Response): Promise<{
  message: string;
  code?: string;
  details?: unknown;
}> {
  let message = `Request failed with status ${response.status}`;
  let code: string | undefined;
  let details: unknown;
  try {
    const errorBody = (await response.json()) as {
      error?: {
        code?: string;
        message?: string;
        details?: unknown;
      };
    };
    if (errorBody.error?.code) {
      code = errorBody.error.code;
    }
    if (errorBody.error?.details !== undefined) {
      details = errorBody.error.details;
    }
    if (
      Array.isArray(errorBody.error?.details) &&
      errorBody.error.details.length > 0
    ) {
      const firstDetail = errorBody.error.details[0] as
        | { msg?: string; loc?: Array<string | number> }
        | undefined;
      if (firstDetail?.msg) {
        const field = firstDetail.loc?.[firstDetail.loc.length - 1];
        const cleaned = firstDetail.msg.replace(/^Value error,\s*/i, "");
        message = field ? `${String(field)}: ${cleaned}` : cleaned;
      } else if (errorBody.error.message) {
        message = errorBody.error.message;
      }
    } else if (errorBody.error?.message) {
      message = errorBody.error.message;
    }
  } catch {
    // Keep fallback status message when response body is not JSON.
  }
  return { message, code, details };
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  auth?: boolean;
  signal?: AbortSignal;
}

async function requestJson<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = "GET", body, auth = true, signal } = options;
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (auth) {
    const token = getStoredToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  if (!response.ok) {
    const { message, code, details } = await parseErrorMessage(response);
    const isGitHubTokenError = Boolean(code && code.startsWith("github_"));
    if (response.status === 401 && auth && !isGitHubTokenError) {
      unauthorizedHandler?.(code);
    }
    throw new ApiClientError(message, response.status, code, details);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

async function requestFormData<T>(
  path: string,
  formData: FormData,
  options: { method?: "POST"; auth?: boolean; signal?: AbortSignal } = {},
): Promise<T> {
  const { method = "POST", auth = true, signal } = options;
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (auth) {
    const token = getStoredToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: formData,
    signal,
  });

  if (!response.ok) {
    const { message, code, details } = await parseErrorMessage(response);
    const isGitHubTokenError = Boolean(code && code.startsWith("github_"));
    if (response.status === 401 && auth && !isGitHubTokenError) {
      unauthorizedHandler?.(code);
    }
    throw new ApiClientError(message, response.status, code, details);
  }

  return (await response.json()) as T;
}

export interface HealthCheckResult {
  health: HealthResponse;
  latencyMs: number;
}

export async function fetchBackendHealth(
  signal?: AbortSignal,
): Promise<HealthCheckResult> {
  const startedAt = performance.now();
  const response = await fetch(`${API_BASE_URL}/api/health`, {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
    signal,
  });
  const latencyMs = Math.round(performance.now() - startedAt);

  if (response.ok || response.status === 503) {
    try {
      const health = (await response.json()) as HealthResponse;
      if (
        health &&
        typeof health.status === "string" &&
        typeof health.database === "string"
      ) {
        return { health, latencyMs };
      }
    } catch {
      // Fall through to structured error if payload is not valid JSON.
    }
  }

  throw new ApiClientError(
    `Health check failed with status ${response.status}`,
    response.status,
  );
}

export async function fetchSystemOverview(
  signal?: AbortSignal,
): Promise<SystemOverviewResponse> {
  return requestJson<SystemOverviewResponse>("/api/system/overview", {
    auth: false,
    signal,
  });
}

// --- Authentication ---

export async function registerUser(
  payload: RegisterPayload,
): Promise<AuthTokenResponse> {
  return requestJson<AuthTokenResponse>("/api/auth/register", {
    method: "POST",
    body: payload,
    auth: false,
  });
}

export async function loginUser(
  payload: LoginPayload,
): Promise<AuthTokenResponse> {
  return requestJson<AuthTokenResponse>("/api/auth/login", {
    method: "POST",
    body: payload,
    auth: false,
  });
}

export async function logoutUser(): Promise<{ message: string }> {
  return requestJson<{ message: string }>("/api/auth/logout", {
    method: "POST",
    auth: true,
  });
}

export async function fetchCurrentUser(signal?: AbortSignal): Promise<User> {
  return requestJson<User>("/api/auth/me", {
    method: "GET",
    auth: true,
    signal,
  });
}

export async function updateProfile(
  payload: ProfileUpdatePayload,
): Promise<User> {
  return requestJson<User>("/api/auth/me", {
    method: "PATCH",
    body: payload,
    auth: true,
  });
}

export async function requestPasswordReset(
  payload: ForgotPasswordPayload,
): Promise<ForgotPasswordResponse> {
  return requestJson<ForgotPasswordResponse>("/api/auth/forgot-password", {
    method: "POST",
    body: payload,
    auth: false,
  });
}

export async function validatePasswordResetToken(
  token: string,
): Promise<ResetPasswordValidateResponse> {
  return requestJson<ResetPasswordValidateResponse>(
    "/api/auth/reset-password/validate",
    {
      method: "POST",
      body: { token },
      auth: false,
    },
  );
}

export async function confirmPasswordReset(
  payload: ResetPasswordPayload,
): Promise<PasswordActionResponse> {
  return requestJson<PasswordActionResponse>("/api/auth/reset-password", {
    method: "POST",
    body: payload,
    auth: false,
  });
}

export async function changePassword(
  payload: ChangePasswordPayload,
): Promise<PasswordActionResponse> {
  return requestJson<PasswordActionResponse>("/api/auth/change-password", {
    method: "POST",
    body: payload,
    auth: true,
  });
}

// --- Projects ---

export async function fetchProjects(
  page = 1,
  pageSize = 20,
  signal?: AbortSignal,
): Promise<PaginatedProjectsResponse> {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  });
  return requestJson<PaginatedProjectsResponse>(
    `/api/projects?${params.toString()}`,
    { signal },
  );
}

export async function fetchProject(
  projectId: string,
  signal?: AbortSignal,
): Promise<Project> {
  return requestJson<Project>(`/api/projects/${encodeURIComponent(projectId)}`, {
    signal,
  });
}

export async function createProject(payload: ProjectPayload): Promise<Project> {
  return requestJson<Project>("/api/projects", {
    method: "POST",
    body: payload,
  });
}

export async function updateProject(
  projectId: string,
  payload: Partial<ProjectPayload>,
): Promise<Project> {
  return requestJson<Project>(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: payload,
  });
}

export async function deleteProject(projectId: string): Promise<void> {
  return requestJson<void>(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  });
}

// --- Engineering Experiences ---

export interface ExperienceFilterParams {
  projectId?: string;
  experienceType?: ExperienceType | "";
  verificationStatus?: VerificationStatus | "";
  page?: number;
  pageSize?: number;
}

export async function fetchExperiences(
  filters: ExperienceFilterParams = {},
  signal?: AbortSignal,
): Promise<PaginatedExperiencesResponse> {
  const params = new URLSearchParams({
    page: String(filters.page ?? 1),
    page_size: String(filters.pageSize ?? 20),
  });
  if (filters.projectId) {
    params.set("project_id", filters.projectId);
  }
  if (filters.experienceType) {
    params.set("experience_type", filters.experienceType);
  }
  if (filters.verificationStatus) {
    params.set("verification_status", filters.verificationStatus);
  }
  return requestJson<PaginatedExperiencesResponse>(
    `/api/experiences?${params.toString()}`,
    { signal },
  );
}

export async function fetchExperience(
  experienceId: string,
  signal?: AbortSignal,
): Promise<Experience> {
  return requestJson<Experience>(
    `/api/experiences/${encodeURIComponent(experienceId)}`,
    { signal },
  );
}

export async function createExperience(
  payload: ExperiencePayload,
): Promise<Experience> {
  return requestJson<Experience>("/api/experiences", {
    method: "POST",
    body: payload,
  });
}

export async function updateExperience(
  experienceId: string,
  payload: Partial<ExperiencePayload>,
): Promise<Experience> {
  return requestJson<Experience>(
    `/api/experiences/${encodeURIComponent(experienceId)}`,
    {
      method: "PATCH",
      body: payload,
    },
  );
}

export async function deleteExperience(experienceId: string): Promise<void> {
  return requestJson<void>(
    `/api/experiences/${encodeURIComponent(experienceId)}`,
    {
      method: "DELETE",
    },
  );
}

export async function syncExperience(
  experienceId: string,
): Promise<Experience> {
  return requestJson<Experience>(
    `/api/experiences/${encodeURIComponent(experienceId)}/sync`,
    {
      method: "POST",
    },
  );
}

export async function syncPendingExperiences(
  projectId?: string,
): Promise<BatchSyncResponse> {
  const params = new URLSearchParams();
  if (projectId) {
    params.set("project_id", projectId);
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return requestJson<BatchSyncResponse>(
    `/api/experiences/sync-pending${suffix}`,
    {
      method: "POST",
    },
  );
}

// --- Search & Dashboard ---

export interface SearchFilterParams {
  query?: string;
  experienceType?: ExperienceType | "";
  projectId?: string;
  technology?: string;
  page?: number;
  pageSize?: number;
}

export async function searchExperiences(
  filters: SearchFilterParams,
  signal?: AbortSignal,
): Promise<SearchResponse> {
  const params = new URLSearchParams({
    page: String(filters.page ?? 1),
    page_size: String(filters.pageSize ?? 20),
  });
  if (filters.query?.trim()) {
    params.set("q", filters.query.trim());
  }
  if (filters.experienceType) {
    params.set("experience_type", filters.experienceType);
  }
  if (filters.projectId) {
    params.set("project_id", filters.projectId);
  }
  if (filters.technology?.trim()) {
    params.set("technology", filters.technology.trim());
  }
  return requestJson<SearchResponse>(`/api/search?${params.toString()}`, {
    signal,
  });
}

export interface RecallSearchParams {
  query: string;
  experienceType?: ExperienceType | "";
  projectId?: string;
  technology?: string;
  budget?: RecallBudget;
  limit?: number;
}

export async function recallExperiences(
  filters: RecallSearchParams,
  signal?: AbortSignal,
): Promise<RecallSearchResponse> {
  const params = new URLSearchParams({
    q: filters.query.trim(),
    limit: String(filters.limit ?? 15),
  });
  if (filters.experienceType) {
    params.set("experience_type", filters.experienceType);
  }
  if (filters.projectId) {
    params.set("project_id", filters.projectId);
  }
  if (filters.technology?.trim()) {
    params.set("technology", filters.technology.trim());
  }
  if (filters.budget) {
    params.set("budget", filters.budget);
  }
  return requestJson<RecallSearchResponse>(
    `/api/search/recall?${params.toString()}`,
    { signal },
  );
}

export async function fetchDashboardStats(
  signal?: AbortSignal,
): Promise<DashboardStatsResponse> {
  return requestJson<DashboardStatsResponse>("/api/dashboard", { signal });
}

// --- AI Engineering Agent ---

export async function fetchAgentStatus(
  signal?: AbortSignal,
): Promise<AgentStatusResponse> {
  return requestJson<AgentStatusResponse>("/api/agent/status", { signal });
}

export async function analyzeEngineeringProblem(
  payload: AgentAnalyzePayload,
): Promise<AgentRunResponse> {
  return requestJson<AgentRunResponse>("/api/agent/analyze", {
    method: "POST",
    body: payload,
  });
}

export interface AgentRunsFilterParams {
  projectId?: string;
  outcomeStatus?: AgentOutcomeStatus | "";
  page?: number;
  pageSize?: number;
}

export async function fetchAgentRuns(
  filters: AgentRunsFilterParams = {},
  signal?: AbortSignal,
): Promise<PaginatedAgentRunsResponse> {
  const params = new URLSearchParams({
    page: String(filters.page ?? 1),
    page_size: String(filters.pageSize ?? 15),
  });
  if (filters.projectId) {
    params.set("project_id", filters.projectId);
  }
  if (filters.outcomeStatus) {
    params.set("outcome_status", filters.outcomeStatus);
  }
  return requestJson<PaginatedAgentRunsResponse>(
    `/api/agent/runs?${params.toString()}`,
    { signal },
  );
}

export async function fetchAgentRun(
  runId: string,
  signal?: AbortSignal,
): Promise<AgentRunResponse> {
  return requestJson<AgentRunResponse>(
    `/api/agent/runs/${encodeURIComponent(runId)}`,
    { signal },
  );
}

export async function recordAgentOutcome(
  runId: string,
  payload: AgentOutcomePayload,
): Promise<AgentRunResponse> {
  return requestJson<AgentRunResponse>(
    `/api/agent/runs/${encodeURIComponent(runId)}/outcome`,
    {
      method: "POST",
      body: payload,
    },
  );
}

// --- GitHub App Integration ---

export async function fetchGitHubStatus(
  signal?: AbortSignal,
): Promise<GitHubStatusResponse> {
  return requestJson<GitHubStatusResponse>("/api/github/status", { signal });
}

export async function fetchGitHubConnectUrl(
  signal?: AbortSignal,
): Promise<GitHubConnectUrlResponse> {
  return requestJson<GitHubConnectUrlResponse>("/api/github/connect-url", {
    signal,
  });
}

export async function fetchGitHubInstallations(
  refresh = false,
  signal?: AbortSignal,
): Promise<GitHubInstallationsResponse> {
  const params = new URLSearchParams();
  if (refresh) {
    params.set("refresh", "true");
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return requestJson<GitHubInstallationsResponse>(
    `/api/github/installations${suffix}`,
    { signal },
  );
}

export interface GitHubRepositoriesParams {
  installationId?: number;
  q?: string;
  page?: number;
  pageSize?: number;
}

export async function fetchGitHubRepositories(
  filters: GitHubRepositoriesParams = {},
  signal?: AbortSignal,
): Promise<GitHubRepositoriesResponse> {
  const params = new URLSearchParams({
    page: String(filters.page ?? 1),
    page_size: String(filters.pageSize ?? 20),
  });
  if (filters.installationId !== undefined) {
    params.set("installation_id", String(filters.installationId));
  }
  if (filters.q?.trim()) {
    params.set("q", filters.q.trim());
  }
  return requestJson<GitHubRepositoriesResponse>(
    `/api/github/repositories?${params.toString()}`,
    { signal },
  );
}

export async function disconnectGitHub(): Promise<GitHubDisconnectResponse> {
  return requestJson<GitHubDisconnectResponse>("/api/github/connection", {
    method: "DELETE",
  });
}

export async function linkProjectRepository(
  projectId: string,
  payload: ProjectGitHubLinkPayload,
): Promise<ProjectGitHubLink> {
  return requestJson<ProjectGitHubLink>(
    `/api/projects/${encodeURIComponent(projectId)}/github/link`,
    {
      method: "POST",
      body: payload,
    },
  );
}

export async function unlinkProjectRepository(projectId: string): Promise<void> {
  return requestJson<void>(
    `/api/projects/${encodeURIComponent(projectId)}/github/link`,
    {
      method: "DELETE",
    },
  );
}

export async function fetchProjectGitHubBranches(
  projectId: string,
  signal?: AbortSignal,
): Promise<GitHubBranchesResponse> {
  return requestJson<GitHubBranchesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/github/branches`,
    { signal },
  );
}

export async function fetchProjectGitHubTree(
  projectId: string,
  options: { path?: string; ref?: string | null } = {},
  signal?: AbortSignal,
): Promise<GitHubTreeResponse> {
  const params = new URLSearchParams();
  if (options.path) {
    params.set("path", options.path);
  }
  if (options.ref) {
    params.set("ref", options.ref);
  }
  const qs = params.toString();
  return requestJson<GitHubTreeResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/github/tree${qs ? `?${qs}` : ""}`,
    { signal },
  );
}

export async function fetchProjectGitHubFile(
  projectId: string,
  options: { path: string; ref?: string | null },
  signal?: AbortSignal,
): Promise<GitHubFileResponse> {
  const params = new URLSearchParams({ path: options.path });
  if (options.ref) {
    params.set("ref", options.ref);
  }
  return requestJson<GitHubFileResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/github/file?${params.toString()}`,
    { signal },
  );
}

export async function fetchProjectCodeIndexStatus(
  projectId: string,
  signal?: AbortSignal,
): Promise<CodeIndexStatusResponse> {
  return requestJson<CodeIndexStatusResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/code-index/status`,
    { signal },
  );
}

export async function syncProjectCodeIndex(
  projectId: string,
  payload: CodeIndexSyncRequest = {},
  signal?: AbortSignal,
): Promise<CodeIndexSyncResponse> {
  return requestJson<CodeIndexSyncResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/code-index/sync`,
    {
      method: "POST",
      body: payload,
      signal,
    },
  );
}

export async function fetchProjectIndexedFiles(
  projectId: string,
  page = 1,
  pageSize = 50,
  signal?: AbortSignal,
): Promise<IndexedFilesResponse> {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  });
  return requestJson<IndexedFilesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/code-index/files?${params.toString()}`,
    { signal },
  );
}

export async function searchIndexedCode(
  options: {
    q: string;
    projectId?: string;
    language?: string;
    limit?: number;
  },
  signal?: AbortSignal,
): Promise<CodeSearchResponse> {
  const params = new URLSearchParams({
    q: options.q.trim(),
    limit: String(options.limit ?? 20),
  });
  if (options.projectId) {
    params.set("project_id", options.projectId);
  }
  if (options.language?.trim()) {
    params.set("language", options.language.trim());
  }
  return requestJson<CodeSearchResponse>(
    `/api/code-search?${params.toString()}`,
    { signal },
  );
}

export async function fetchProjectPullRequests(
  projectId: string,
  options: { state?: "open" | "closed" | "all"; page?: number; pageSize?: number } = {},
  signal?: AbortSignal,
): Promise<PullRequestListResponse> {
  const params = new URLSearchParams({
    state: options.state ?? "open",
    page: String(options.page ?? 1),
    page_size: String(options.pageSize ?? 20),
  });
  return requestJson<PullRequestListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/github/pulls?${params.toString()}`,
    { signal },
  );
}

export async function fetchProjectPullRequestDetail(
  projectId: string,
  prNumber: number,
  signal?: AbortSignal,
): Promise<PullRequestDetailResponse> {
  return requestJson<PullRequestDetailResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/github/pulls/${prNumber}`,
    { signal },
  );
}

export async function analyzeProjectPullRequest(
  projectId: string,
  prNumber: number,
  payload: PullRequestAnalyzeRequest = {},
  signal?: AbortSignal,
): Promise<PullRequestAnalyzeResponse> {
  return requestJson<PullRequestAnalyzeResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/github/pulls/${prNumber}/analyze`,
    {
      method: "POST",
      body: payload,
      signal,
    },
  );
}

export async function createIngestionCandidate(
  projectId: string,
  payload: IngestionCandidateCreatePayload,
  signal?: AbortSignal,
): Promise<IngestionCandidate> {
  return requestJson<IngestionCandidate>(
    `/api/projects/${encodeURIComponent(projectId)}/ingestion-candidates`,
    {
      method: "POST",
      body: payload,
      signal,
    },
  );
}

export interface DocumentUploadCandidatePayload {
  file: File;
  normalize_with_ai?: boolean;
  title?: string | null;
}

export async function uploadDocumentIngestionCandidate(
  projectId: string,
  payload: DocumentUploadCandidatePayload,
  signal?: AbortSignal,
): Promise<IngestionCandidate> {
  const formData = new FormData();
  formData.append("file", payload.file);
  formData.append(
    "normalize_with_ai",
    payload.normalize_with_ai ? "true" : "false",
  );
  const cleanedTitle = payload.title?.trim();
  if (cleanedTitle) {
    formData.append("title", cleanedTitle);
  }
  return requestFormData<IngestionCandidate>(
    `/api/projects/${encodeURIComponent(projectId)}/ingestion-candidates/upload`,
    formData,
    { signal },
  );
}

export async function fetchProjectIngestionCandidates(
  projectId: string,
  options: {
    status?: IngestionCandidateStatus | "";
    page?: number;
    pageSize?: number;
  } = {},
  signal?: AbortSignal,
): Promise<PaginatedIngestionCandidatesResponse> {
  const params = new URLSearchParams({
    page: String(options.page ?? 1),
    page_size: String(options.pageSize ?? 15),
  });
  if (options.status) {
    params.set("status", options.status);
  }
  return requestJson<PaginatedIngestionCandidatesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/ingestion-candidates?${params.toString()}`,
    { signal },
  );
}

export async function fetchIngestionCandidate(
  candidateId: string,
  signal?: AbortSignal,
): Promise<IngestionCandidate> {
  return requestJson<IngestionCandidate>(
    `/api/ingestion-candidates/${encodeURIComponent(candidateId)}`,
    { signal },
  );
}

export async function updateIngestionCandidate(
  candidateId: string,
  payload: IngestionCandidateUpdatePayload,
  signal?: AbortSignal,
): Promise<IngestionCandidate> {
  return requestJson<IngestionCandidate>(
    `/api/ingestion-candidates/${encodeURIComponent(candidateId)}`,
    {
      method: "PATCH",
      body: payload,
      signal,
    },
  );
}

export async function approveIngestionCandidate(
  candidateId: string,
  reviewNotes?: string | null,
  signal?: AbortSignal,
): Promise<IngestionApproveResponse> {
  return requestJson<IngestionApproveResponse>(
    `/api/ingestion-candidates/${encodeURIComponent(candidateId)}/approve`,
    {
      method: "POST",
      body: reviewNotes ? { review_notes: reviewNotes } : {},
      signal,
    },
  );
}

export async function rejectIngestionCandidate(
  candidateId: string,
  reviewNotes?: string | null,
  signal?: AbortSignal,
): Promise<IngestionCandidate> {
  return requestJson<IngestionCandidate>(
    `/api/ingestion-candidates/${encodeURIComponent(candidateId)}/reject`,
    {
      method: "POST",
      body: reviewNotes ? { review_notes: reviewNotes } : {},
      signal,
    },
  );
}
