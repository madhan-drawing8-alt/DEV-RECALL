import type { HealthResponse, SystemOverviewResponse } from "../types/api";

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, "");

export class ApiClientError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
  }
}

async function requestJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
    signal,
  });

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const errorBody = (await response.json()) as {
        error?: { message?: string };
      };
      if (errorBody.error?.message) {
        message = errorBody.error.message;
      }
    } catch {
      // Keep fallback status message when response body is not JSON.
    }
    throw new ApiClientError(message, response.status);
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
      if (health && typeof health.status === "string" && typeof health.database === "string") {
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
  return requestJson<SystemOverviewResponse>("/api/system/overview", signal);
}
