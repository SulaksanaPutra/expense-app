export interface ReadinessProbeResult {
  ready: boolean;
  dbReachable: boolean;
  timestamp: string;
  checks: {
    env: "ok" | "missing";
    supabase: "ok" | "error" | "skipped";
  };
}
