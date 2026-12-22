import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    reportsPreview: vi.fn(),
    reportsExecuteUnsaved: vi.fn(),
    aiReportsChatTurn: vi.fn(),
    aiReportsLivePreview: vi.fn(),
    aiReportsQuickChat: vi.fn(),
    aiReportsStatus: vi.fn(),
    reportTemplatesList: vi.fn(),
    reportTemplatesGet: vi.fn(),
    reportTemplatesCreate: vi.fn(),
    reportTemplatesUpdate: vi.fn(),
    reportTemplatesDuplicate: vi.fn(),
    reportTemplatesRemove: vi.fn(),
    aiHelperChat: vi.fn(),
  },
}));

vi.mock("@/controllers/reports.controller", () => ({
  reportsController: {
    preview: ctrl.reportsPreview,
    executeUnsaved: ctrl.reportsExecuteUnsaved,
  },
}));
vi.mock("@/controllers/ai-reports.controller", () => ({
  aiReportsController: {
    createChatTurn: ctrl.aiReportsChatTurn,
    createLivePreview: ctrl.aiReportsLivePreview,
    quickChat: ctrl.aiReportsQuickChat,
    status: ctrl.aiReportsStatus,
  },
}));
vi.mock("@/controllers/report-templates.controller", () => ({
  reportTemplatesController: {
    list: ctrl.reportTemplatesList,
    get: ctrl.reportTemplatesGet,
    create: ctrl.reportTemplatesCreate,
    update: ctrl.reportTemplatesUpdate,
    duplicate: ctrl.reportTemplatesDuplicate,
    remove: ctrl.reportTemplatesRemove,
  },
}));
vi.mock("@/controllers/ai-helper.controller", () => ({
  aiHelperController: { chat: ctrl.aiHelperChat },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-reports-ai", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    for (const fn of Object.values(ctrl)) {
      fn.mockReset();
    }
    vi.spyOn(authSession, "resolveRateLimitActorKey").mockResolvedValue(
      "anonymous",
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("wires domain REST endpoints with expected methods, paths, status codes, and origin forwarding", async () => {
    const cases: Array<{
      method: string;
      path: string;
      status: number;
      mock: ReturnType<typeof vi.fn>;
      expectOrigin?: boolean;
      expectNoStore?: boolean;
    }> = [
      {
        method: "POST",
        path: "/api/reports/preview",
        status: 200,
        mock: ctrl.reportsPreview,
      },
      {
        method: "POST",
        path: "/api/reports/execute",
        status: 200,
        mock: ctrl.reportsExecuteUnsaved,
      },
      {
        method: "GET",
        path: "/api/ai/reports/status",
        status: 200,
        mock: ctrl.aiReportsStatus,
        expectNoStore: true,
      },
      {
        method: "POST",
        path: "/api/ai/reports/builder",
        status: 200,
        mock: ctrl.aiReportsChatTurn,
      },
      {
        method: "POST",
        path: "/api/ai/reports/preview",
        status: 200,
        mock: ctrl.aiReportsLivePreview,
      },
      {
        method: "POST",
        path: "/api/ai/reports/quick-chat",
        status: 200,
        mock: ctrl.aiReportsQuickChat,
      },
      {
        method: "GET",
        path: "/api/report-templates",
        status: 200,
        mock: ctrl.reportTemplatesList,
      },
      {
        method: "GET",
        path: "/api/report-templates/t1",
        status: 200,
        mock: ctrl.reportTemplatesGet,
      },
      {
        method: "POST",
        path: "/api/report-templates",
        status: 201,
        mock: ctrl.reportTemplatesCreate,
      },
      {
        method: "PATCH",
        path: "/api/report-templates/t1",
        status: 200,
        mock: ctrl.reportTemplatesUpdate,
      },
      {
        method: "POST",
        path: "/api/report-templates/t1/duplicate",
        status: 201,
        mock: ctrl.reportTemplatesDuplicate,
      },
      {
        method: "DELETE",
        path: "/api/report-templates/t1",
        status: 200,
        mock: ctrl.reportTemplatesRemove,
      },
      {
        method: "POST",
        path: "/api/ai-helper/chat",
        status: 200,
        mock: ctrl.aiHelperChat,
      },
    ];

    for (const tc of cases) {
      resetInMemoryRateLimitsForTests();
      tc.mock.mockReset();
      tc.mock.mockResolvedValueOnce({ ok: true });
      const res = await app.request(`http://localhost:3000${tc.path}`, {
        method: tc.method,
      });
      expect(res.status, `${tc.method} ${tc.path}`).toBe(tc.status);
      expect(tc.mock).toHaveBeenCalledTimes(1);
      if (tc.expectOrigin) {
        expect(tc.mock).toHaveBeenCalledWith(
          expect.objectContaining({ origin: "http://localhost:3000" }),
        );
      }
      if (tc.expectNoStore) {
        expect(res.headers.get("Cache-Control")).toBe("no-store");
      }
    }
  });

  it("forwards Request.signal in DispatchContext to POST /api/ai-helper/chat", async () => {
    const controller = new AbortController();
    const request = new Request("http://localhost:3000/api/ai-helper/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [] }),
      signal: controller.signal,
    });
    ctrl.aiHelperChat.mockResolvedValueOnce({ ok: true });

    const res = await app.request(request);

    expect(res.status).toBe(200);
    expect(ctrl.aiHelperChat).toHaveBeenCalledTimes(1);
    const [, context] = ctrl.aiHelperChat.mock.calls[0] as [
      unknown,
      { signal?: AbortSignal } | undefined,
    ];
    expect(context).toBeDefined();
    expect(context?.signal).toBe(request.signal);
    expect(context?.signal?.aborted).toBe(false);

    controller.abort();
    expect(context?.signal?.aborted).toBe(true);
  });
});
