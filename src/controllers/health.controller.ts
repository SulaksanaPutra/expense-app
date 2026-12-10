import { z } from "zod";
import type { HealthResponse, ReadyResponse } from "@/dto/health";
import { parseInput } from "@/lib/validation";
import { healthService } from "@/services/health.service";

async function getHealth(rawInput: unknown = {}): Promise<HealthResponse> {
  parseInput(z.object({}).optional().default({}), rawInput);

  return {
    ok: true,
    status: "ok",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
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
  get: getHealth,
  getReady,
};
