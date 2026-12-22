import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  getUserIdMock,
  resolveRateLimitActorKeyMock,
  getByGroupAndUserMock,
  getGroupByIdMock,
  listCyclesByGroupMock,
  generateReplyMock,
  checkRateLimitMock,
} = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  resolveRateLimitActorKeyMock: vi.fn(),
  getByGroupAndUserMock: vi.fn(),
  getGroupByIdMock: vi.fn(),
  listCyclesByGroupMock: vi.fn(),
  generateReplyMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: getUserIdMock,
    resolveRateLimitActorKey: resolveRateLimitActorKeyMock,
    runWithRequestSessionCache: <T>(fn: () => Promise<T>): Promise<T> => fn(),
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    getByGroupAndUser: getByGroupAndUserMock,
  },
}));

vi.mock("@/services/groups.service", () => ({
  groupsService: {
    getById: getGroupByIdMock,
  },
}));

vi.mock("@/services/billing-cycles.service", () => ({
  billingCyclesService: {
    listByGroup: listCyclesByGroupMock,
  },
}));

vi.mock("@/services/ai-helper.service", () => ({
  aiHelperService: {
    generateReply: generateReplyMock,
  },
}));

vi.mock("@/lib/security/rate-limit", () => ({
  checkRateLimit: checkRateLimitMock,
}));

import { app } from "@/app/api/[[...route]]/route";
import type {
  HelperPageSnapshotRequest,
  HelperStatusResponse,
} from "@/dto/ai-helper";
import {
  markModelCooldown,
  resetGeminiRouterForTests,
} from "@/lib/api/gemini-model-router";
import { AiServiceUnavailableError, UnauthenticatedError } from "@/lib/errors";
import {
  GROUP_STATUS,
  HELPER_CHAT_ROLE,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  HELPER_STATUS_REASON,
  MEMBER_ROLE,
  MEMBER_STATUS,
} from "@/types";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "22222222-2222-4222-8222-222222222222";

function buildSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: HELPER_PAGE_ID.EXPENSES,
    pathname: "/expenses",
    activeGroupId: GROUP_ID,
    activeGroupName: "Apartment 4B",
    activeGroupStatus: GROUP_STATUS.ACTIVE,
    currentUserRole: MEMBER_ROLE.ADMIN,
    cycleSlug: "2026-12",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [{ label: "Cycle Total", value: "$320.00" }],
    activeFilterSummary: null,
    ...overrides,
  };
}

async function postChat(body: unknown): Promise<Response> {
  return app.request("/api/ai-helper/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/ai-helper/chat — HTTP route, auth, validation & stacked rate limits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
    resolveRateLimitActorKeyMock.mockResolvedValue(USER_ID);
    getByGroupAndUserMock.mockResolvedValue({
      group_id: GROUP_ID,
      user_id: USER_ID,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
    });
    getGroupByIdMock.mockResolvedValue({
      id: GROUP_ID,
      status: GROUP_STATUS.ACTIVE,
    });
    listCyclesByGroupMock.mockResolvedValue([]);
    checkRateLimitMock.mockResolvedValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    generateReplyMock.mockResolvedValue({
      kind: HELPER_RESPONSE_KIND.EXPLANATION,
      message:
        "On the Expenses page you can log shared costs and track cycle totals.",
      capabilities: ["Add a new shared expense"],
      followUpChips: ["Add a shared expense", "Add an expense adjustment"],
      actionProposal: null,
      actionPreviewFields: [],
      redirectProposal: null,
    });
  });

  it("returns 401 when unauthenticated", async () => {
    getUserIdMock.mockRejectedValueOnce(new UnauthenticatedError());

    const res = await postChat({
      message: "What can I do here?",
      pageSnapshot: buildSnapshot(),
      history: [],
    });

    expect(res.status).toBe(401);
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe("UNAUTHENTICATED");
  });

  it("returns 400 for invalid pageSnapshot or > 10 history turns", async () => {
    const badSnapshotRes = await postChat({
      message: "Explain page",
      pageSnapshot: {
        ...buildSnapshot(),
        pageId: HELPER_PAGE_ID.REPORTS,
      },
      history: [],
    });
    expect(badSnapshotRes.status).toBe(400);

    const history = Array.from({ length: 11 }, (_, idx) => ({
      role: idx % 2 === 0 ? HELPER_CHAT_ROLE.USER : HELPER_CHAT_ROLE.ASSISTANT,
      content: `Turn ${idx + 1}`,
    }));

    const tooManyTurnsRes = await postChat({
      message: "Explain page",
      pageSnapshot: buildSnapshot(),
      history,
    });
    expect(tooManyTurnsRes.status).toBe(400);
  });

  it("returns 200 on happy path and 503 when AI service is unavailable", async () => {
    const okRes = await postChat({
      message: "What can I do on this page?",
      pageSnapshot: buildSnapshot(),
      history: [],
    });

    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      data: { kind: string; capabilities: string[]; followUpChips: string[] };
    };
    expect(okJson.data.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    expect(okJson.data.capabilities).toEqual(["Add a new shared expense"]);

    generateReplyMock.mockRejectedValueOnce(new AiServiceUnavailableError());

    const unavailableRes = await postChat({
      message: "Explain equal splits",
      pageSnapshot: buildSnapshot(),
      history: [],
    });
    expect(unavailableRes.status).toBe(503);
    const errJson = (await unavailableRes.json()) as { code: string };
    expect(errJson.code).toBe("AI_SERVICE_UNAVAILABLE");
  });

  it("enforces independent stacked rate limits (40/hr & 200/day) and returns 429 with Retry-After", async () => {
    checkRateLimitMock.mockImplementation(
      async (params: { key: string; limit: number; windowSeconds: number }) => {
        if (params.key.startsWith("ai_helper_hourly:")) {
          expect(params.limit).toBe(40);
          expect(params.windowSeconds).toBe(3600);
          return { allowed: false, retryAfterSeconds: 1800 };
        }
        return { allowed: true, retryAfterSeconds: 0 };
      },
    );

    const hourlyRes = await postChat({
      message: "Explain this page",
      pageSnapshot: buildSnapshot(),
      history: [],
    });
    expect(hourlyRes.status).toBe(429);
    expect(hourlyRes.headers.get("Retry-After")).toBe("1800");

    checkRateLimitMock.mockImplementation(
      async (params: { key: string; limit: number; windowSeconds: number }) => {
        if (params.key.startsWith("ai_helper_daily:")) {
          expect(params.limit).toBe(200);
          expect(params.windowSeconds).toBe(86400);
          return { allowed: false, retryAfterSeconds: 43200 };
        }
        return { allowed: true, retryAfterSeconds: 0 };
      },
    );

    const dailyRes = await postChat({
      message: "Explain this page",
      pageSnapshot: buildSnapshot(),
      history: [],
    });
    expect(dailyRes.status).toBe(429);
    expect(dailyRes.headers.get("Retry-After")).toBe("43200");
  });
});

describe("GET /api/ai-helper/status — readiness endpoint & rate-limit exemption", () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalGeminiModels = process.env.GEMINI_MODELS;

  beforeEach(() => {
    vi.clearAllMocks();
    resetGeminiRouterForTests();
    getUserIdMock.mockResolvedValue(USER_ID);
    checkRateLimitMock.mockResolvedValue({
      allowed: false,
      retryAfterSeconds: 3600,
    });
  });

  afterEach(() => {
    resetGeminiRouterForTests();
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
    if (originalGeminiModels === undefined) {
      delete process.env.GEMINI_MODELS;
    } else {
      process.env.GEMINI_MODELS = originalGeminiModels;
    }
  });

  it("returns 401 when unauthenticated", async () => {
    getUserIdMock.mockRejectedValueOnce(new UnauthenticatedError());

    const res = await app.request("/api/ai-helper/status", { method: "GET" });
    expect(res.status).toBe(401);
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe("UNAUTHENTICATED");
    expect(checkRateLimitMock).not.toHaveBeenCalled();
    expect(generateReplyMock).not.toHaveBeenCalled();
  });

  it("returns 200 with Cache-Control: no-store and is exempt from rate limits and LLM calls", async () => {
    process.env.GEMINI_API_KEY = "configured-key";
    const okRes = await app.request("/api/ai-helper/status", { method: "GET" });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Cache-Control")).toBe("no-store");
    const okBody = (await okRes.json()) as HelperStatusResponse;
    expect(okBody).toEqual({
      data: {
        liveAvailable: true,
        reason: HELPER_STATUS_REASON.OK,
      },
    });

    delete process.env.GEMINI_API_KEY;
    const missingRes = await app.request("/api/ai-helper/status", {
      method: "GET",
    });
    expect(missingRes.status).toBe(200);
    expect(missingRes.headers.get("Cache-Control")).toBe("no-store");
    const missingBody = (await missingRes.json()) as HelperStatusResponse;
    expect(missingBody).toEqual({
      data: {
        liveAvailable: false,
        reason: HELPER_STATUS_REASON.MISSING_API_KEY,
      },
    });

    expect(checkRateLimitMock).not.toHaveBeenCalled();
    expect(generateReplyMock).not.toHaveBeenCalled();
    expect(getUserIdMock).toHaveBeenCalledTimes(2);
    expect(getByGroupAndUserMock).not.toHaveBeenCalled();
    expect(getGroupByIdMock).not.toHaveBeenCalled();
    expect(listCyclesByGroupMock).not.toHaveBeenCalled();
  });

  it("returns 200 with ALL_MODELS_COOLING_DOWN when every configured model is in cooldown", async () => {
    process.env.GEMINI_API_KEY = "configured-key";
    process.env.GEMINI_MODELS = "gemini-2.5-flash,gemini-2.0-flash";
    markModelCooldown("gemini-2.5-flash");
    markModelCooldown("gemini-2.0-flash");

    const coolingRes = await app.request("/api/ai-helper/status", {
      method: "GET",
    });
    expect(coolingRes.status).toBe(200);
    expect(coolingRes.headers.get("Cache-Control")).toBe("no-store");
    const coolingBody = (await coolingRes.json()) as HelperStatusResponse;
    expect(coolingBody).toEqual({
      data: {
        liveAvailable: false,
        reason: HELPER_STATUS_REASON.ALL_MODELS_COOLING_DOWN,
      },
    });

    expect(checkRateLimitMock).not.toHaveBeenCalled();
    expect(generateReplyMock).not.toHaveBeenCalled();
    expect(getByGroupAndUserMock).not.toHaveBeenCalled();
    expect(getGroupByIdMock).not.toHaveBeenCalled();
    expect(listCyclesByGroupMock).not.toHaveBeenCalled();
  });
});
