import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    aiReportsQuickChat: vi.fn(),
    aiReportsStatus: vi.fn(),
  },
}));

vi.mock("@/controllers/ai-reports-quick.controller", () => ({
  aiReportsQuickController: {
    quickChat: ctrl.aiReportsQuickChat,
    status: ctrl.aiReportsStatus,
  },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-reports-ai-quick", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    ctrl.aiReportsQuickChat.mockReset();
    ctrl.aiReportsStatus.mockReset();
    vi.spyOn(authSession, "resolveRateLimitActorKey").mockResolvedValue(
      "anonymous",
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("wires quick-chat and status endpoints with expected status codes and Cache-Control", async () => {
    ctrl.aiReportsStatus.mockResolvedValue({ data: { ready: true } });
    const statusRes = await app.request("/api/ai/reports/status", {
      method: "GET",
    });
    expect(statusRes.status).toBe(200);
    expect(statusRes.headers.get("cache-control")).toBe("no-store");
    expect(ctrl.aiReportsStatus).toHaveBeenCalledTimes(1);

    ctrl.aiReportsQuickChat.mockResolvedValue({ data: { ok: true } });
    const quickChatRes = await app.request("/api/ai/reports/quick-chat", {
      method: "POST",
    });
    expect(quickChatRes.status).toBe(200);
    expect(ctrl.aiReportsQuickChat).toHaveBeenCalledTimes(1);
  });
});
