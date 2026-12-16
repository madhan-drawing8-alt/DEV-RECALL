import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiClientError,
  fetchBackendHealth,
  fetchSystemOverview,
} from "../services/api";
import type { HealthResponse, SystemOverviewResponse } from "../types/api";

export type ConnectionState = "checking" | "connected" | "degraded" | "offline";

export interface BackendHealthState {
  connectionState: ConnectionState;
  isRefreshing: boolean;
  health: HealthResponse | null;
  overview: SystemOverviewResponse | null;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  errorMessage: string | null;
  refresh: () => Promise<void>;
}

export function useBackendHealth(): BackendHealthState {
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("checking");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const activeControllerRef = useRef<AbortController | null>(null);

  const checkStatus = useCallback(async (isManualRefresh: boolean) => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    const requestId = ++requestIdRef.current;

    if (isManualRefresh) {
      setIsRefreshing(true);
    } else {
      setConnectionState("checking");
    }
    setErrorMessage(null);

    try {
      const [healthResult, overviewResult] = await Promise.all([
        fetchBackendHealth(controller.signal),
        fetchSystemOverview(controller.signal).catch(() => null),
      ]);

      if (controller.signal.aborted || requestId !== requestIdRef.current) {
        return;
      }

      setHealth(healthResult.health);
      setLatencyMs(healthResult.latencyMs);
      setOverview(overviewResult);
      setLastCheckedAt(new Date().toISOString());

      if (healthResult.health.status === "ok") {
        setConnectionState("connected");
      } else {
        setConnectionState("degraded");
        setErrorMessage(
          "Backend responded, but SQLite database connectivity check failed.",
        );
      }
    } catch (error) {
      if (controller.signal.aborted || requestId !== requestIdRef.current) {
        return;
      }
      setHealth(null);
      setOverview(null);
      setLatencyMs(null);
      setLastCheckedAt(new Date().toISOString());
      setConnectionState("offline");

      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else if (error instanceof Error) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Unable to reach the FastAPI backend.");
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void checkStatus(false);
    return () => {
      activeControllerRef.current?.abort();
    };
  }, [checkStatus]);

  const refresh = useCallback(async () => {
    await checkStatus(true);
  }, [checkStatus]);

  return {
    connectionState,
    isRefreshing,
    health,
    overview,
    latencyMs,
    lastCheckedAt,
    errorMessage,
    refresh,
  };
}
