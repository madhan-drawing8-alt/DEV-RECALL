export type HealthStatus = "ok" | "degraded";
export type DatabaseStatus = "connected" | "error";

export interface HealthResponse {
  status: HealthStatus;
  service: string;
  version: string;
  environment: string;
  database: DatabaseStatus;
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
