export type HealthStatus = "ok" | "degraded";
export type DatabaseStatus = "connected" | "error";
export type HindsightConnectionStatus =
  | "connected"
  | "disabled"
  | "degraded"
  | "unreachable";

export interface HealthResponse {
  status: HealthStatus;
  service: string;
  version: string;
  environment: string;
  database: DatabaseStatus;
  hindsight: HindsightConnectionStatus;
  hindsight_version: string | null;
  demo_mode?: boolean;
  timestamp: string;
}

export interface DatabaseCounts {
  users: number;
  projects: number;
  engineering_experiences: number;
}

export interface SystemOverviewResponse {
  service: string;
  version: string;
  phase: string;
  database_dialect: string;
  counts: DatabaseCounts;
  timestamp: string;
}

export interface User {
  id: string;
  email: string;
  username: string;
  full_name: string | null;
  role: string;
  is_active: boolean;
  created_at: string;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_at: string;
  user: User;
}

export interface RegisterPayload {
  email: string;
  username: string;
  full_name?: string;
  password: string;
}

export interface LoginPayload {
  identifier: string;
  password: string;
}

export interface ForgotPasswordPayload {
  email: string;
}

export interface ForgotPasswordResponse {
  message: string;
  email_delivery_configured: boolean;
  delivery_notice: string;
}

export interface ResetPasswordValidateResponse {
  valid: boolean;
  expires_at: string;
}

export interface ResetPasswordPayload {
  token: string;
  new_password: string;
}

export interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
}

export interface PasswordActionResponse {
  message: string;
  sessions_revoked: number;
}

export interface ProfileUpdatePayload {
  full_name: string;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  technologies: string[];
  repository_url: string | null;
  status: string;
  owner_id: string | null;
  hindsight_bank_id: string | null;
  github_link?: ProjectGitHubLink | null;
  experience_count: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectPayload {
  name: string;
  description?: string | null;
  technologies: string[];
  repository_url?: string | null;
}

export interface PaginatedProjectsResponse {
  items: Project[];
  total: number;
  page: number;
  page_size: number;
}

export type ExperienceType =
  | "implementation"
  | "bug"
  | "decision"
  | "limitation"
  | "solution";

export type VerificationStatus = "unverified" | "verified" | "deprecated";
export type HindsightSyncStatus = "synced" | "pending" | "failed";

export interface Experience {
  id: string;
  project_id: string;
  project_name: string;
  author_id: string | null;
  title: string;
  experience_type: ExperienceType;
  description: string;
  problem_context: string | null;
  implementation_details: string | null;
  technologies: string[];
  verification_status: VerificationStatus;
  resolution: string | null;
  source_type?: string;
  source_ref: string | null;
  source_url?: string | null;
  external_id?: string | null;
  content_hash?: string | null;
  hindsight_memory_id: string | null;
  hindsight_synced_at: string | null;
  hindsight_sync_status: HindsightSyncStatus;
  hindsight_sync_error: string | null;
  sync_revision?: number;
  created_at: string;
  updated_at: string;
}

export interface ExperiencePayload {
  project_id: string;
  title: string;
  experience_type: ExperienceType;
  description: string;
  problem_context?: string | null;
  implementation_details?: string | null;
  technologies: string[];
  verification_status: VerificationStatus;
  resolution?: string | null;
  source_ref?: string | null;
}

export interface PaginatedExperiencesResponse {
  items: Experience[];
  total: number;
  page: number;
  page_size: number;
}

export interface SearchResponse {
  items: Experience[];
  total: number;
  page: number;
  page_size: number;
  query: string;
}

export type RecallBudget = "low" | "mid" | "high";

export interface RecalledExperienceItem {
  experience: Experience;
  matched_text: string;
  score: number | null;
  fact_type: string | null;
  bank_id: string;
}

export interface RecallSearchResponse {
  query: string;
  hindsight_status: "ok" | "disabled" | "unavailable";
  error: string | null;
  total: number;
  items: RecalledExperienceItem[];
}

export interface BatchSyncResponse {
  attempted: number;
  synced: number;
  failed: number;
  disabled: boolean;
  items: Experience[];
}

export interface ExperienceTypeCounts {
  implementation: number;
  bug: number;
  decision: number;
  limitation: number;
  solution: number;
}

export interface RecentExperienceSummary {
  id: string;
  title: string;
  experience_type: ExperienceType;
  project_id: string;
  project_name: string;
  verification_status: string;
  technologies: string[];
  created_at: string;
  updated_at: string;
}

export interface MemorySyncStats {
  synced_count: number;
  pending_count: number;
  failed_count: number;
  pending_cleanup_count: number;
  last_synced_at: string | null;
}

export interface DashboardStatsResponse {
  total_projects: number;
  total_experiences: number;
  experiences_by_type: ExperienceTypeCounts;
  memory_sync?: MemorySyncStats;
  recent_experiences: RecentExperienceSummary[];
  recent_projects: Project[];
}

export type RecommendedAction = "REUSE" | "ADAPT" | "CREATE";
export type ConfidenceLevel = "high" | "medium" | "low" | "none";
export type AgentOutcomeStatus =
  | "pending"
  | "accepted"
  | "modified"
  | "rejected"
  | "successfully_tested";
export type RecordedOutcomeStatus =
  | "accepted"
  | "modified"
  | "rejected"
  | "successfully_tested";

export interface AgentStatusResponse {
  llm_enabled: boolean;
  llm_configured: boolean;
  llm_provider: string;
  llm_model: string;
  llm_status: "ready" | "unconfigured" | "disabled";
  missing_config: string[];
  hindsight_status: HindsightConnectionStatus;
  hindsight_version: string | null;
}

export interface AgentAnalyzePayload {
  problem_statement: string;
  problem_context?: string | null;
  project_id?: string | null;
  technologies: string[];
  recall_budget?: RecallBudget | null;
  recall_limit?: number;
  include_code_context?: boolean;
  allow_private_code_llm_disclosure?: boolean;
  code_limit?: number;
}

export interface ProblemUnderstanding {
  summary: string;
  core_goal: string;
  key_constraints: string[];
  search_query_used: string;
}

export interface AgentEvidenceItem {
  experience_id: string;
  experience_title: string;
  project_name: string;
  experience_type: string;
  verification_status: string;
  relevance: "direct_match" | "partial_match" | "cautionary";
  rationale: string;
}

export interface AgentCodeChunkItem {
  chunk_id: string;
  project_id: string;
  project_name: string;
  repository_full_name: string;
  branch: string;
  commit_sha: string | null;
  file_path: string;
  symbol_name: string | null;
  chunk_type: string;
  language: string | null;
  start_line: number;
  end_line: number;
  content: string;
  score: number;
}

export interface AgentCodeEvidenceItem {
  chunk_id: string;
  project_id: string;
  project_name: string;
  repository_full_name: string;
  branch: string;
  file_path: string;
  symbol_name: string | null;
  start_line: number;
  end_line: number;
  relevance: "direct_match" | "context_match" | "related_pattern";
  rationale: string;
}

export type CodeRetrievalStatus =
  | "disabled"
  | "ok"
  | "no_matches"
  | "private_consent_required";

export interface AgentRunResponse {
  id: string;
  project_id: string | null;
  project_name: string | null;
  problem_statement: string;
  problem_context: string | null;
  technologies: string[];
  problem_understanding: ProblemUnderstanding;
  recalled_experiences: RecalledExperienceItem[];
  no_relevant_memories: boolean;
  recall_status: "ok" | "disabled" | "unavailable";
  recall_error: string | null;
  retrieved_code_chunks?: AgentCodeChunkItem[];
  code_evidence?: AgentCodeEvidenceItem[];
  code_retrieval_status?: CodeRetrievalStatus;
  code_retrieval_notice?: string | null;
  private_code_consented?: boolean;
  recommended_action: RecommendedAction;
  recommendation: string;
  reasoning: string;
  risks_and_limitations: string[];
  evidence: AgentEvidenceItem[];
  confidence: ConfidenceLevel;
  confidence_reason: string;
  llm_provider: string;
  llm_model: string;
  outcome_status: AgentOutcomeStatus;
  outcome_notes: string | null;
  outcome_recorded_at: string | null;
  outcome_experience_id: string | null;
  outcome_experience: Experience | null;
  created_at: string;
  updated_at: string;
}

export interface PaginatedAgentRunsResponse {
  items: AgentRunResponse[];
  total: number;
  page: number;
  page_size: number;
}

export interface AgentOutcomePayload {
  outcome_status: RecordedOutcomeStatus;
  outcome_notes?: string | null;
  save_to_memory: boolean;
  project_id?: string | null;
  target_experience_id?: string | null;
  experience_title?: string | null;
}

export type GitHubConfigState = "ready" | "unconfigured" | "disabled";

export interface GitHubStatusResponse {
  enabled: boolean;
  configured: boolean;
  status: GitHubConfigState;
  missing_config: string[];
  app_slug: string | null;
  oauth_redirect_uri: string;
  connected: boolean;
  github_user_id: string | null;
  github_login: string | null;
  github_avatar_url: string | null;
  token_expires_at: string | null;
  installation_count: number;
  linked_repository_count: number;
}

export interface GitHubConnectUrlResponse {
  authorize_url: string;
  install_url: string | null;
  expires_at: string;
}

export interface GitHubInstallation {
  id: string;
  installation_id: number;
  account_login: string;
  account_type: string;
  repository_selection: string;
  permissions: Record<string, string>;
  read_only_verified: boolean;
  suspended_at: string | null;
  last_synced_at: string | null;
}

export interface GitHubInstallationsResponse {
  items: GitHubInstallation[];
  total: number;
}

export interface GitHubRepositoryItem {
  github_repo_id: number;
  name: string;
  full_name: string;
  owner_login: string;
  is_private: boolean;
  default_branch: string | null;
  html_url: string;
  description: string | null;
  language: string | null;
  installation_id: number;
  permissions: Record<string, boolean>;
}

export interface GitHubRepositoriesResponse {
  items: GitHubRepositoryItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface GitHubDisconnectResponse {
  disconnected: boolean;
  removed_installations: number;
  removed_repository_links: number;
}

export interface ProjectGitHubLinkPayload {
  installation_id: number;
  github_repo_id: number;
}

export interface ProjectGitHubLink {
  id: string;
  project_id: string;
  installation_id: number;
  github_repo_id: number;
  full_name: string;
  default_branch: string | null;
  is_private: boolean;
  permissions: Record<string, boolean>;
  index_status: string;
  indexed_branch?: string | null;
  last_indexed_sha: string | null;
  last_indexed_at: string | null;
  indexed_files_count?: number;
  indexed_chunks_count?: number;
  skipped_files_count?: number;
  last_error: string | null;
  is_demo_fixture?: boolean;
  created_at: string;
  updated_at: string;
}

export interface GitHubBranchItem {
  name: string;
  commit_sha: string;
  protected: boolean;
}

export interface GitHubBranchesResponse {
  default_branch: string | null;
  items: GitHubBranchItem[];
}

export interface GitHubTreeEntry {
  name: string;
  path: string;
  entry_type: string;
  size: number;
  sha: string;
  html_url: string | null;
}

export interface GitHubTreeResponse {
  project_id: string;
  full_name: string;
  ref: string;
  path: string;
  items: GitHubTreeEntry[];
}

export interface GitHubFileResponse {
  project_id: string;
  full_name: string;
  ref: string;
  path: string;
  name: string;
  sha: string;
  size: number;
  encoding: string | null;
  language: string | null;
  is_binary: boolean;
  is_too_large: boolean;
  viewable: boolean;
  unsupported_reason: string | null;
  content: string | null;
  line_count: number;
  html_url: string | null;
}

export interface CodeIndexStatusResponse {
  project_id: string;
  repository_full_name: string;
  default_branch: string | null;
  index_status: string;
  indexed_branch: string | null;
  last_indexed_sha: string | null;
  last_indexed_at: string | null;
  indexed_files_count: number;
  indexed_chunks_count: number;
  skipped_files_count: number;
  last_error: string | null;
}

export interface CodeIndexSyncRequest {
  full_reindex?: boolean;
  ref?: string | null;
}

export interface CodeIndexSyncResponse {
  project_id: string;
  repository_full_name: string;
  branch: string;
  commit_sha: string | null;
  full_reindex: boolean;
  status: string;
  files_scanned: number;
  files_indexed: number;
  files_unchanged: number;
  files_skipped: number;
  files_deleted: number;
  chunks_created: number;
  total_indexed_files: number;
  total_indexed_chunks: number;
  truncated: boolean;
  last_error: string | null;
}

export interface IndexedFileItem {
  id: string;
  file_path: string;
  blob_sha: string;
  branch: string;
  commit_sha: string | null;
  language: string | null;
  size_bytes: number;
  line_count: number;
  chunk_count: number;
  updated_at: string;
}

export interface IndexedFilesResponse {
  items: IndexedFileItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface CodeSearchHit {
  chunk_id: string;
  project_id: string;
  project_name: string;
  repository_full_name: string;
  branch: string;
  commit_sha: string | null;
  file_path: string;
  symbol_name: string | null;
  chunk_type: string;
  language: string | null;
  start_line: number;
  end_line: number;
  content: string;
  score: number;
}

export interface CodeSearchResponse {
  query: string;
  total: number;
  items: CodeSearchHit[];
}

export interface PullRequestSummary {
  number: number;
  title: string;
  state: string;
  draft: boolean;
  author_login: string;
  head_ref: string;
  base_ref: string;
  html_url: string;
  created_at: string | null;
  updated_at: string | null;
  merged_at: string | null;
  body_preview: string | null;
  is_demo_fixture?: boolean;
}

export interface PullRequestListResponse {
  project_id: string;
  full_name: string;
  state_filter: string;
  items: PullRequestSummary[];
  page: number;
  page_size: number;
  is_demo_fixture?: boolean;
  data_source?: "github_api" | "synthetic_demo_fixture";
  fixture_notice?: string | null;
}

export interface PullRequestChangedFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch_preview: string | null;
  patch_redacted_reason: string | null;
}

export interface PullRequestDetailResponse {
  project_id: string;
  full_name: string;
  is_private: boolean;
  number: number;
  title: string;
  state: string;
  draft: boolean;
  author_login: string;
  head_ref: string;
  base_ref: string;
  html_url: string;
  body: string | null;
  created_at: string | null;
  updated_at: string | null;
  merged_at: string | null;
  additions: number;
  deletions: number;
  changed_files_count: number;
  changed_files: PullRequestChangedFile[];
  is_demo_fixture?: boolean;
  data_source?: "github_api" | "synthetic_demo_fixture";
  fixture_notice?: string | null;
}

export interface PullRequestAnalyzeRequest {
  recall_budget?: RecallBudget | null;
  recall_limit?: number;
  code_limit?: number;
  allow_private_code_llm_disclosure?: boolean;
}

export interface PullRequestRiskItem {
  title: string;
  severity: "high" | "medium" | "low";
  description: string;
  related_experience_id: string | null;
  related_file_path: string | null;
}

export interface PullRequestSuggestionItem {
  title: string;
  suggestion: string;
  rationale: string;
  evidence_type: "hindsight_memory" | "indexed_code" | "dual" | "pr_diff_only";
  file_path: string | null;
  experience_id: string | null;
  chunk_id: string | null;
}

export interface PullRequestAnalyzeResponse {
  project_id: string;
  project_name: string;
  full_name: string;
  is_private: boolean;
  pull_request: PullRequestDetailResponse;
  summary: string;
  change_focus: string[];
  historical_risks: PullRequestRiskItem[];
  suggestions: PullRequestSuggestionItem[];
  recalled_experiences: RecalledExperienceItem[];
  memory_evidence: AgentEvidenceItem[];
  recall_status: "ok" | "disabled" | "unavailable";
  recall_error: string | null;
  retrieved_code_chunks: AgentCodeChunkItem[];
  code_evidence: AgentCodeEvidenceItem[];
  code_retrieval_status: CodeRetrievalStatus;
  code_retrieval_notice: string | null;
  private_code_consented: boolean;
  llm_provider: string;
  llm_model: string;
  is_demo_fixture?: boolean;
  data_source?: "github_api" | "synthetic_demo_fixture";
  fixture_notice?: string | null;
  read_only_notice: string;
}

export type IngestionSourceType =
  | "manual_notes"
  | "github_pr"
  | "agent_capture"
  | "document_upload";
export type DocumentUploadType = "md" | "txt" | "pdf";
export type IngestionCandidateStatus =
  | "pending_review"
  | "approved"
  | "rejected"
  | "failed";
export type NormalizationConfidence = "high" | "medium" | "low";

export interface DocumentProvenance {
  document_id: string;
  original_filename: string;
  document_type: DocumentUploadType;
  mime_type: string;
  size_bytes: number;
  document_sha256: string;
  content_hash: string;
  extracted_chars: number;
  truncated: boolean;
  page_count: number | null;
  uploaded_at: string;
}

export interface NormalizedExperienceDraft {
  title: string;
  experience_type: ExperienceType;
  description: string;
  problem_context: string | null;
  implementation_details: string | null;
  technologies: string[];
  resolution: string | null;
  confidence: NormalizationConfidence;
}

export interface DuplicateWarning {
  has_duplicate: boolean;
  match_reason: "content_hash" | "external_id" | null;
  existing_candidate_id: string | null;
  existing_candidate_status: string | null;
  existing_experience_id: string | null;
  existing_experience_title: string | null;
  message: string | null;
}

export interface IngestionCandidate {
  id: string;
  project_id: string;
  project_name: string;
  author_id: string;
  source_type: IngestionSourceType | string;
  source_ref: string | null;
  source_url: string | null;
  external_id: string | null;
  title: string | null;
  raw_content: string;
  normalized_payload: NormalizedExperienceDraft | null;
  content_hash: string;
  status: IngestionCandidateStatus | string;
  confidence: NormalizationConfidence | string | null;
  normalization_error: string | null;
  review_notes: string | null;
  approved_experience_id: string | null;
  reviewed_at: string | null;
  document_metadata?: DocumentProvenance | null;
  duplicate_warning: DuplicateWarning;
  created_at: string;
  updated_at: string;
}

export interface PaginatedIngestionCandidatesResponse {
  items: IngestionCandidate[];
  total: number;
  page: number;
  page_size: number;
}

export interface IngestionCandidateCreatePayload {
  source_type: IngestionSourceType;
  raw_content?: string | null;
  title?: string | null;
  source_ref?: string | null;
  source_url?: string | null;
  external_id?: string | null;
  normalize_with_ai?: boolean;
  draft?: NormalizedExperienceDraft | null;
  pr_number?: number | null;
  include_pr_diffs?: boolean;
  allow_private_code_llm_disclosure?: boolean;
  agent_run_id?: string | null;
}

export interface IngestionCandidateUpdatePayload {
  title?: string;
  experience_type?: ExperienceType;
  description?: string;
  problem_context?: string | null;
  implementation_details?: string | null;
  technologies?: string[];
  resolution?: string | null;
  confidence?: NormalizationConfidence;
  review_notes?: string | null;
}

export interface IngestionApproveResponse {
  candidate: IngestionCandidate;
  experience: Experience;
  already_approved: boolean;
}
