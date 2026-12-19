import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/lib/errors";
import { HEALTH_STATUS } from "@/types";

const { checkReadinessMock } = vi.hoisted(() => ({
  checkReadinessMock: vi.fn(),
}));

vi.mock("@/services/health.service", () => ({
  healthService: {
    checkReadiness: checkReadinessMock,
  },
}));

import { healthController } from "@/controllers/health.controller";

describe("healthController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns healthy status with ISO timestamp and floored uptimeSeconds for default input", async () => {
    const uptimeSpy = vi.spyOn(process, "uptime").mockReturnValue(42.9);
    try {
      const res = await healthController.get();
      expect(res.ok).toBe(true);
      expect(res.status).toBe(HEALTH_STATUS.OK);
      expect(res.uptimeSeconds).toBe(42);
      expect(Date.parse(res.timestamp)).not.toBeNaN();
    } finally {
      uptimeSpy.mockRestore();
    }
  });

  it("rejects non-object rawInput on get", async () => {
    await expect(healthController.get("invalid")).rejects.toThrow(
      ValidationError,
    );
  });

  it("returns ready response when readiness checks pass", async () => {
    checkReadinessMock.mockResolvedValueOnce({
      ready: true,
      checks: { env: true, supabase: true },
    });

    const res = await healthController.getReady();
    expect(checkReadinessMock).toHaveBeenCalledTimes(1);
    expect(res).toEqual({
      ok: true,
      status: HEALTH_STATUS.READY,
      checks: { env: true, supabase: true },
    });
  });

  it("returns degraded response when readiness checks fail", async () => {
    checkReadinessMock.mockResolvedValueOnce({
      ready: false,
      checks: { env: true, supabase: false },
    });

    const res = await healthController.getReady({});
    expect(res).toEqual({
      ok: false,
      status: HEALTH_STATUS.DEGRADED,
      checks: { env: true, supabase: false },
    });
  });

  it("rejects non-object rawInput on getReady", async () => {
    await expect(healthController.getReady(123)).rejects.toThrow(
      ValidationError,
    );
    expect(checkReadinessMock).not.toHaveBeenCalled();
  });
});
