import { z } from "zod";
import type { HealthResponse, ReadyResponse } from "@/dto/health";
import { parseInput } from "@/lib/validation";
import { healthService } from "@/services/health.service";
import { HEALTH_STATUS } from "@/types";

async function getHealth(rawInput: unknown = {}): Promise<HealthResponse> {
  parseInput(z.object({}).optional().default({}), rawInput);

  return {
    ok: true,
    status: HEALTH_STATUS.OK,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  };
}

async function getReady(rawInput: unknown = {}): Promise<ReadyResponse> {
  parseInput(z.object({}).optional().default({}), rawInput);
  const readiness = await healthService.checkReadiness();

  return {
    ok: readiness.ready,
    status: readiness.ready ? HEALTH_STATUS.READY : HEALTH_STATUS.DEGRADED,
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
