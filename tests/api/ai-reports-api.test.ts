import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "@/app/api/[[...route]]/route";
import type { AiReportStatusResponse } from "@/dto/ai-reports";
import {
  AiServiceUnavailableError,
  DOMAIN_ERROR_CODES,
  UnauthenticatedError,
} from "@/lib/errors";
import {
  AI_CHAT_ROLE,
  AI_CHAT_STATUS,
  AI_REPORT_STATUS_REASON,
  EXPENSE_CATEGORY,
  REPORT_DATASET,
  REPORT_GROUP_BY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
  type ReportTemplate,
} from "@/types";

const routeMocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  resolveRateLimitActorKey: vi.fn(),
  createChatTurn: vi.fn(),
  createLivePreview: vi.fn(),
  quickChat: vi.fn(),
  status: vi.fn(),
}));

vi.mock("@/lib/security/rate-limit", () => ({
  checkRateLimit: routeMocks.checkRateLimit,
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    resolveRateLimitActorKey: routeMocks.resolveRateLimitActorKey,
  },
}));

vi.mock("@/controllers/ai-reports.controller", () => ({
  aiReportsController: {
    createChatTurn: routeMocks.createChatTurn,
    createLivePreview: routeMocks.createLivePreview,
  },
}));

vi.mock("@/controllers/ai-reports-quick.controller", () => ({
  aiReportsQuickController: {
    quickChat: routeMocks.quickChat,
    status: routeMocks.status,
  },
}));

const USER_ID = "00000000-0000-4000-8000-000000000001";
const GROUP_ID = "22222222-2222-4222-8222-222222222201";

const BASE_SPEC: ReportTemplate["spec_json"] = {
  schemaVersion: 1,
  dataset: REPORT_DATASET.EXPENSE_REPORTS,
  timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
  groupBy: [REPORT_GROUP_BY.CATEGORY],
  metrics: [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
  filters: { categories: [EXPENSE_CATEGORY.GROCERIES] },
  filterControls: [],
  sort: {
    field: REPORT_SORT_FIELD.SUM_AMOUNT,
    direction: REPORT_SORT_DIRECTION.DESC,
  },
};

function postJson(path: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    app.fetch(
      new Request(`http://localhost${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  routeMocks.checkRateLimit.mockResolvedValue({
    allowed: true,
    remaining: 19,
    retryAfterSeconds: 0,
    backend: "memory",
  });
  routeMocks.resolveRateLimitActorKey.mockResolvedValue(`user:${USER_ID}`);
});

describe("AI Reports API stacked rate limits & Hono routing (/api/ai/reports/*)", () => {
  it("applies stacked daily (100/86400s) before hourly (20/3600s) rate limits on POST /api/ai/reports/builder", async () => {
    routeMocks.createChatTurn.mockResolvedValueOnce({
      data: {
        status: AI_CHAT_STATUS.READY,
        assistantMessage: "Ready",
        suggestedName: "Groceries",
        suggestedDescription: null,
        spec: null,
        resolvedEntities: [],
        clarificationCandidates: [],
        previewColumns: [],
        previewRows: [],
        previewFilters: [],
        previewEntities: [],
      },
      meta: {
        isMock: true,
        truncated: false,
        totalCount: 0,
        limit: 0,
        lastSyncedAt: null,
      },
    });

    const res = await postJson("/api/ai/reports/builder", {
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Show groceries" }],
      anchorCycleSlug: "2026-12",
    });

    expect(res.status).toBe(200);
    const json = (await res.json()) as { meta: { isMock: boolean } };
    expect(json.meta.isMock).toBe(true);

    const calledKeys = routeMocks.checkRateLimit.mock.calls.map(
      (call) => (call[0] as { key: string }).key,
    );
    expect(calledKeys).toEqual([
      `api:user:${USER_ID}`,
      `ai-reports-daily:user:${USER_ID}`,
      `ai-reports-hourly:user:${USER_ID}`,
    ]);
    expect(routeMocks.checkRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        key: `ai-reports-daily:user:${USER_ID}`,
        limit: 100,
        windowSeconds: 86400,
      }),
    );
    expect(routeMocks.checkRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        key: `ai-reports-hourly:user:${USER_ID}`,
        limit: 20,
        windowSeconds: 3600,
      }),
    );
  });

  it("applies stacked daily (100/86400s) before hourly (20/3600s) rate limits on POST /api/ai/reports/quick-chat", async () => {
    routeMocks.quickChat.mockResolvedValueOnce({
      data: {
        status: AI_CHAT_STATUS.CLARIFY,
        assistantMessage: "Which group did you mean?",
        suggestedName: null,
        suggestedDescription: null,
        spec: null,
        scopeOverride: null,
        resolvedEntities: [],
        clarificationCandidates: [],
        columns: [],
        rows: [],
        filters: [],
        entities: [],
      },
      meta: {
        isMock: false,
        truncated: false,
        totalCount: 0,
        limit: 10,
        cycleSlug: "2026-12",
        lastSyncedAt: null,
      },
    });

    const res = await postJson("/api/ai/reports/quick-chat", {
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Top spenders?" }],
    });

    expect(res.status).toBe(200);
    const calledKeys = routeMocks.checkRateLimit.mock.calls.map(
      (call) => (call[0] as { key: string }).key,
    );
    expect(calledKeys).toEqual([
      `api:user:${USER_ID}`,
      `ai-reports-daily:user:${USER_ID}`,
      `ai-reports-hourly:user:${USER_ID}`,
    ]);
    expect(routeMocks.checkRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        key: `ai-reports-daily:user:${USER_ID}`,
        limit: 100,
        windowSeconds: 86400,
      }),
    );
    expect(routeMocks.checkRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        key: `ai-reports-hourly:user:${USER_ID}`,
        limit: 20,
        windowSeconds: 3600,
      }),
    );
  });

  it("does not consume Gemini hourly or daily quota on SQL-only POST /api/ai/reports/preview", async () => {
    routeMocks.createLivePreview.mockResolvedValueOnce({
      data: { columns: [], rows: [], filters: [], summary: [], entities: [] },
      meta: {
        isMock: false,
        truncated: false,
        totalCount: 0,
        limit: 25,
        groupId: GROUP_ID,
        cycleSlug: "2026-12",
        lastSyncedAt: null,
      },
    });

    const res = await postJson("/api/ai/reports/preview", {
      groupId: GROUP_ID,
      cycleSlug: "2026-12",
      spec: BASE_SPEC,
    });

    expect(res.status).toBe(200);
    expect(routeMocks.checkRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        key: `api:user:${USER_ID}`,
        limit: 120,
        windowSeconds: 60,
      }),
    );
    expect(routeMocks.checkRateLimit).not.toHaveBeenCalledWith(
      expect.objectContaining({
        key: `ai-reports-hourly:user:${USER_ID}`,
      }),
    );
    expect(routeMocks.checkRateLimit).not.toHaveBeenCalledWith(
      expect.objectContaining({
        key: `ai-reports-daily:user:${USER_ID}`,
      }),
    );
  });

  it("returns HTTP 429 with Retry-After header when hourly bucket is exceeded", async () => {
    routeMocks.checkRateLimit.mockImplementation(
      async (params: { key: string }) => {
        if (params.key.startsWith("ai-reports-hourly:")) {
          return {
            allowed: false,
            remaining: 0,
            retryAfterSeconds: 1845,
            backend: "memory",
          };
        }
        return {
          allowed: true,
          remaining: 99,
          retryAfterSeconds: 0,
          backend: "memory",
        };
      },
    );

    const res = await postJson("/api/ai/reports/quick-chat", {
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Top spenders?" }],
    });

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("1845");
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe(DOMAIN_ERROR_CODES.RATE_LIMIT_EXCEEDED);
    expect(routeMocks.quickChat).not.toHaveBeenCalled();
  });

  it("returns HTTP 429 with Retry-After header when daily bucket is exceeded without consuming an hourly token", async () => {
    routeMocks.checkRateLimit.mockImplementation(
      async (params: { key: string }) => {
        if (params.key.startsWith("ai-reports-daily:")) {
          return {
            allowed: false,
            remaining: 0,
            retryAfterSeconds: 43200,
            backend: "memory",
          };
        }
        return {
          allowed: true,
          remaining: 15,
          retryAfterSeconds: 0,
          backend: "memory",
        };
      },
    );

    const res = await postJson("/api/ai/reports/builder", {
      messages: [{ role: AI_CHAT_ROLE.USER, content: "Build report" }],
    });

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("43200");
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe(DOMAIN_ERROR_CODES.RATE_LIMIT_EXCEEDED);
    expect(routeMocks.createChatTurn).not.toHaveBeenCalled();
    expect(routeMocks.checkRateLimit).not.toHaveBeenCalledWith(
      expect.objectContaining({
        key: `ai-reports-hourly:user:${USER_ID}`,
      }),
    );
  });

  it("maps AiServiceUnavailableError to HTTP 503 on POST /api/ai/reports/quick-chat", async () => {
    routeMocks.quickChat.mockRejectedValueOnce(new AiServiceUnavailableError());

    const res = await postJson("/api/ai/reports/quick-chat", {
      messages: [
        { role: AI_CHAT_ROLE.USER, content: "Total spend this month" },
      ],
    });

    expect(res.status).toBe(503);
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe(DOMAIN_ERROR_CODES.AI_SERVICE_UNAVAILABLE);
  });
});

describe("GET /api/ai/reports/status — readiness endpoint & rate-limit exemption", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routeMocks.checkRateLimit.mockResolvedValue({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 3600,
      backend: "memory",
    });
  });

  it("returns 200 with Cache-Control: no-store and is exempt from rate limits", async () => {
    const okPayload: AiReportStatusResponse = {
      data: {
        liveAvailable: true,
        reason: AI_REPORT_STATUS_REASON.OK,
      },
    };
    routeMocks.status.mockResolvedValueOnce(okPayload);

    const res = await app.request("/api/ai/reports/status", { method: "GET" });

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual(okPayload);
    expect(routeMocks.status).toHaveBeenCalledTimes(1);
    expect(routeMocks.checkRateLimit).not.toHaveBeenCalled();
    expect(routeMocks.resolveRateLimitActorKey).not.toHaveBeenCalled();
    expect(routeMocks.createChatTurn).not.toHaveBeenCalled();
    expect(routeMocks.createLivePreview).not.toHaveBeenCalled();
    expect(routeMocks.quickChat).not.toHaveBeenCalled();
  });

  it("returns degraded status payload with Cache-Control: no-store when unavailable", async () => {
    const cooldownPayload: AiReportStatusResponse = {
      data: {
        liveAvailable: false,
        reason: AI_REPORT_STATUS_REASON.ALL_MODELS_COOLING_DOWN,
      },
    };
    routeMocks.status.mockResolvedValueOnce(cooldownPayload);

    const res = await app.request("/api/ai/reports/status", { method: "GET" });

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual(cooldownPayload);
    expect(routeMocks.checkRateLimit).not.toHaveBeenCalled();
  });

  it("maps UnauthenticatedError to HTTP 401 without calling checkRateLimit", async () => {
    routeMocks.status.mockRejectedValueOnce(new UnauthenticatedError());

    const res = await app.request("/api/ai/reports/status", { method: "GET" });

    expect(res.status).toBe(401);
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe(DOMAIN_ERROR_CODES.UNAUTHENTICATED);
    expect(routeMocks.checkRateLimit).not.toHaveBeenCalled();
  });
});
