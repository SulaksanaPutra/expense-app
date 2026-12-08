export interface HealthResponse {
  ok: true;
  status: "ok";
  timestamp: string;
  uptimeSeconds: number;
}

export interface ReadyResponse {
  ok: boolean;
  status: "ready" | "degraded";
  httpStatus: 200 | 503;
  checks: {
    env: "ok" | "missing";
    supabase: "ok" | "error" | "skipped";
  };
}
