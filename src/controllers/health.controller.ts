import { z } from "zod";
import type { HealthResponse, ReadyResponse } from "@/dto/health";
import { parseInput } from "@/lib/validation";
import { healthService } from "@/services/health.service";

async function getHealth(rawInput: unknown = {}): Promise<HealthResponse> {
  parseInput(z.object({}).optional().default({}), rawInput);
  const liveness = await healthService.getLiveness();

  return {
    ok: liveness.alive,
    status: "ok",
    timestamp: liveness.timestamp,
    uptimeSeconds: liveness.uptimeSeconds,
  };
}

async function getReady(rawInput: unknown = {}): Promise<ReadyResponse> {
  parseInput(z.object({}).optional().default({}), rawInput);
  const readiness = await healthService.checkReadiness();

  return {
    ok: readiness.ready,
    status: readiness.ready ? "ready" : "degraded",
    checks: {
      env: readiness.checks.env,
      supabase: readiness.checks.supabase,
    },
  };
}

export const healthController = {
  getHealth,
  getReady,
};
