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
  source_ref: string | null;
  hindsight_memory_id: string | null;
  hindsight_synced_at: string | null;
  hindsight_sync_status: HindsightSyncStatus;
  hindsight_sync_error: string | null;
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

export interface DashboardStatsResponse {
  total_projects: number;
  total_experiences: number;
  experiences_by_type: ExperienceTypeCounts;
  recent_experiences: RecentExperienceSummary[];
  recent_projects: Project[];
}
