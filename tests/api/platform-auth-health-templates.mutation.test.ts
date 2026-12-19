import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_ERROR_CODES,
  DatabaseOperationError,
  DomainConflictError,
  ERROR_DETAIL_CODES,
  ValidationDomainError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  AUDIT_LOG_FILTERS,
  COMMON_AUTH_ROUTE,
  COMMON_DB_COUNT,
  COMMON_DB_SELECT,
  COMMON_DEFAULT,
  COMMON_DEMO_AUTH,
  COMMON_FETCH_CACHE,
  COMMON_HEALTH_LOG_EVENT,
  COMMON_HEALTH_PROBE,
  COMMON_HTTP_METHOD,
  GROUP_AUDIT_EVENT_TYPE,
  HEALTH_STATUS,
  OAUTH_PROVIDER,
  REPORT_DATASET,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TEMPLATE_COLUMN,
  REPORT_TEMPLATE_SORT,
  REPORT_TEMPLATE_TABLE,
  REPORT_TIME_WINDOW,
  type GroupAuditLog,
  type ReportTemplate,
} from "@/types";

const { getClientMock, getAdminClientMock, getUserIdMock, hasSupabaseEnvMock } =
  vi.hoisted(() => ({
    getClientMock: vi.fn(),
    getAdminClientMock: vi.fn(),
    getUserIdMock: vi.fn(),
    hasSupabaseEnvMock: vi.fn(),
  }));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
    getAdminClient: getAdminClientMock,
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: hasSupabaseEnvMock,
}));

import { auditLogsService } from "@/services/audit-logs.service";
import { authService } from "@/services/auth.service";
import { healthService } from "@/services/health.service";
import { reportTemplatesService } from "@/services/report-templates.service";

type DbResult = {
  data: unknown;
  error: {
    code?: string | null;
    message?: string | null;
    details?: string | null;
    hint?: string | null;
  } | null;
  count?: number | null;
};

const BUILDER_METHODS = [
  "select",
  "insert",
  "update",
  "upsert",
  "delete",
  "eq",
  "neq",
  "in",
  "is",
  "ilike",
  "or",
  "gte",
  "lte",
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

type BuilderMock = Record<
  (typeof BUILDER_METHODS)[number],
  ReturnType<typeof vi.fn>
> & {
  then: (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise<unknown>;
};

function createSpyClient(
  results: DbResult[],
  authMock: Record<string, unknown> = {},
) {
  const queue = [...results];
  const next = (): DbResult =>
    queue.length > 0 ? (queue.shift() as DbResult) : { data: null, error: null };

  const builder = Object.fromEntries(
    BUILDER_METHODS.map((m) => [m, vi.fn(() => builder)]),
  ) as unknown as BuilderMock;

  builder.then = (onFulfilled, onRejected) =>
    Promise.resolve(next()).then(onFulfilled, onRejected);

  const rawClient = {
    from: vi.fn(() => builder),
    rpc: vi.fn(() => builder),
    auth: authMock,
    storage: {},
  };

  return {
    client: wrapSupabaseClient(rawClient),
    rawClient,
    builder,
  };
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "22222222-2222-4222-8222-222222222222";
const LOG_ID = "33333333-3333-4333-8333-333333333333";
const TEMPLATE_ID = "44444444-4444-4444-8444-444444444444";
const TS = "2026-12-10T12:00:00.000Z";

const MOCK_AUDIT_LOG: GroupAuditLog = {
  id: LOG_ID,
  group_id: GROUP_ID,
  actor_id: USER_ID,
  event_type: GROUP_AUDIT_EVENT_TYPE.GROUP_CREATED,
  summary: "Created group",
  metadata: { ok: true },
  created_at: TS,
};

const MOCK_SPEC: ReportTemplate["spec_json"] = {
  schemaVersion: 1,
  dataset: REPORT_DATASET.EXPENSE_REPORTS,
  timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
  groupBy: [],
  metrics: [],
  filters: {},
  sort: {
    field: REPORT_SORT_FIELD.EXPENSE_DATE,
    direction: REPORT_SORT_DIRECTION.DESC,
  },
  kpis: [],
};

const MOCK_TEMPLATE: ReportTemplate = {
  id: TEMPLATE_ID,
  user_id: USER_ID,
  name: "Monthly Spend",
  description: "Summary",
  dataset: REPORT_DATASET.EXPENSE_REPORTS,
  schema_version: 1,
  spec_json: MOCK_SPEC,
  is_pinned: false,
  last_run_at: null,
  last_run_row_count: null,
  created_at: TS,
  updated_at: TS,
};

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  hasSupabaseEnvMock.mockReturnValue(true);
  getUserIdMock.mockResolvedValue(USER_ID);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe("auditLogsService mutation coverage", () => {
  it("list applies SETTLEMENTS, RULES, EXPENSES, and default filters plus searchQuery and count fallback", async () => {
    const { client, rawClient, builder } = createSpyClient([
      { data: [MOCK_AUDIT_LOG], error: null, count: 5 },
      { data: [MOCK_AUDIT_LOG], error: null, count: null },
      { data: [MOCK_AUDIT_LOG], error: null, count: 1 },
      { data: [MOCK_AUDIT_LOG], error: null, count: 1 },
    ]);
    getClientMock.mockResolvedValue(client);

    const res1 = await auditLogsService.list({
      groupId: GROUP_ID,
      filter: AUDIT_LOG_FILTERS.SETTLEMENTS,
      searchQuery: "  cycle  ",
      page: 1,
      pageSize: 10,
    });
    expect(res1).toEqual({
      groupId: GROUP_ID,
      entries: [MOCK_AUDIT_LOG],
      totalCount: 5,
    });
    expect(rawClient.from).toHaveBeenCalledWith("group_audit_logs");
    expect(builder.select).toHaveBeenCalledWith("*", { count: "exact" });
    expect(builder.eq).toHaveBeenCalledWith("group_id", GROUP_ID);
    expect(builder.order).toHaveBeenCalledWith("created_at", {
      ascending: false,
    });
    expect(builder.in).toHaveBeenCalledWith("event_type", [
      GROUP_AUDIT_EVENT_TYPE.BILLING_CYCLE_CLOSED,
    ]);
    expect(builder.ilike).toHaveBeenCalledWith("summary", "%cycle%");
    expect(builder.range).toHaveBeenCalledWith(0, 9);

    vi.clearAllMocks();
    getClientMock.mockResolvedValue(client);
    const res2 = await auditLogsService.list({
      groupId: GROUP_ID,
      filter: AUDIT_LOG_FILTERS.RULES,
      searchQuery: "   ",
    });
    expect(res2.totalCount).toBe(1);
    expect(builder.in).toHaveBeenCalledWith("event_type", [
      GROUP_AUDIT_EVENT_TYPE.RATIOS_UPDATED,
      GROUP_AUDIT_EVENT_TYPE.SPLIT_MODE_CHANGED,
      GROUP_AUDIT_EVENT_TYPE.NEEDS_RATIO_UPDATE_FLAGGED,
      GROUP_AUDIT_EVENT_TYPE.NEEDS_RATIO_UPDATE_CLEARED,
      GROUP_AUDIT_EVENT_TYPE.ARCHIVE_RULES_UPDATED,
    ]);
    expect(builder.ilike).not.toHaveBeenCalled();

    vi.clearAllMocks();
    getClientMock.mockResolvedValue(client);
    await auditLogsService.list({
      groupId: GROUP_ID,
      filter: AUDIT_LOG_FILTERS.EXPENSES,
    });
    expect(builder.in).toHaveBeenCalledWith("event_type", [
      GROUP_AUDIT_EVENT_TYPE.GROUP_CREATED,
      GROUP_AUDIT_EVENT_TYPE.MEMBER_JOINED,
      GROUP_AUDIT_EVENT_TYPE.MEMBER_REJOINED,
      GROUP_AUDIT_EVENT_TYPE.MEMBER_LEFT,
      GROUP_AUDIT_EVENT_TYPE.MEMBER_REMOVED,
      GROUP_AUDIT_EVENT_TYPE.MEMBER_MARKED_FORMER,
      GROUP_AUDIT_EVENT_TYPE.MEMBER_ROLE_CHANGED,
      GROUP_AUDIT_EVENT_TYPE.INVITE_LINK_REGENERATED,
      GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
      GROUP_AUDIT_EVENT_TYPE.GROUP_UNARCHIVED,
    ]);

    vi.clearAllMocks();
    getClientMock.mockResolvedValue(client);
    await auditLogsService.list({ groupId: GROUP_ID });
    expect(builder.in).not.toHaveBeenCalled();
  });

  it("getById optionally scopes by groupId", async () => {
    const { client, builder } = createSpyClient([
      { data: MOCK_AUDIT_LOG, error: null },
      { data: MOCK_AUDIT_LOG, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    await auditLogsService.getById(LOG_ID, GROUP_ID);
    expect(builder.eq).toHaveBeenCalledWith("id", LOG_ID);
    expect(builder.eq).toHaveBeenCalledWith("group_id", GROUP_ID);

    vi.clearAllMocks();
    getClientMock.mockResolvedValue(client);
    await auditLogsService.getById(LOG_ID);
    expect(builder.eq).toHaveBeenCalledTimes(1);
    expect(builder.eq).toHaveBeenCalledWith("id", LOG_ID);
  });

  it("create supports user vs admin client, explicit vs null vs omitted actorId, metadata, and createdAt", async () => {
    const userSpy = createSpyClient([{ data: MOCK_AUDIT_LOG, error: null }]);
    const adminSpy = createSpyClient([{ data: MOCK_AUDIT_LOG, error: null }]);
    getClientMock.mockResolvedValue(userSpy.client);
    getAdminClientMock.mockResolvedValue(adminSpy.client);

    await auditLogsService.create({
      groupId: GROUP_ID,
      eventType: GROUP_AUDIT_EVENT_TYPE.GROUP_CREATED,
      summary: "Created",
    });
    expect(getUserIdMock).toHaveBeenCalledTimes(1);
    const userPayload = userSpy.builder.insert.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(userPayload.actor_id).toBe(USER_ID);
    expect(userPayload.metadata).toEqual({});
    expect(typeof userPayload.id).toBe("string");
    expect(typeof userPayload.created_at).toBe("string");

    await auditLogsService.create({
      groupId: GROUP_ID,
      actorId: null,
      eventType: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
      summary: "Archived",
      metadata: { reason: "done" },
      createdAt: TS,
      useAdminClient: true,
    });
    expect(getAdminClientMock).toHaveBeenCalledTimes(1);
    const adminPayload = adminSpy.builder.insert.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(adminPayload.actor_id).toBeNull();
    expect(adminPayload.metadata).toEqual({ reason: "done" });
    expect(adminPayload.created_at).toBe(TS);
  });
});

describe("healthService mutation coverage", () => {
  it("returns missing/skipped when Supabase env is unconfigured", async () => {
    hasSupabaseEnvMock.mockReturnValue(false);
    const res = await healthService.checkReadiness();
    expect(res.ready).toBe(false);
    expect(res.dbReachable).toBe(false);
    expect(res.checks).toEqual({
      env: HEALTH_STATUS.MISSING,
      supabase: HEALTH_STATUS.SKIPPED,
    });
    expect(typeof res.timestamp).toBe("string");
  });

  it("probes auth and rest endpoints with trailing slash stripped, Bearer header for JWT keys, and caches for 2000ms", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"));

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-jwt.supabase.co///";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "part1.part2.part3";

    const cancelMock = vi.fn().mockResolvedValue(undefined);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        body: { cancel: cancelMock },
      } as unknown as Response),
    );

    const [first, concurrent] = await Promise.all([
      healthService.checkReadiness(),
      healthService.checkReadiness(),
    ]);
    expect(first.ready).toBe(true);
    expect(concurrent).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      "https://proj-jwt.supabase.co" + COMMON_HEALTH_PROBE.AUTH_HEALTH_PATH,
      expect.objectContaining({
        method: COMMON_HTTP_METHOD.GET,
        headers: { apikey: "part1.part2.part3" },
        cache: COMMON_FETCH_CACHE.NO_STORE,
      }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      "https://proj-jwt.supabase.co" + COMMON_HEALTH_PROBE.REST_ROOT_PATH,
      expect.objectContaining({
        method: COMMON_HTTP_METHOD.HEAD,
        headers: {
          apikey: "part1.part2.part3",
          Authorization: COMMON_HEALTH_PROBE.BEARER_PREFIX + "part1.part2.part3",
        },
        cache: COMMON_FETCH_CACHE.NO_STORE,
      }),
    );
    expect(cancelMock).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(1999);
    const cached = await healthService.checkReadiness();
    expect(cached).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(1);
    await healthService.checkReadiness();
    expect(fetchSpy).toHaveBeenCalledTimes(4);

    // Changing Supabase URL or anon key invalidates cache immediately within TTL
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "different.jwt.key";
    await healthService.checkReadiness();
    expect(fetchSpy).toHaveBeenCalledTimes(6);

    // clearTimeout is called in finally when probe completes
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-clear.supabase.co";
    await healthService.checkReadiness();
    expect(clearTimeoutSpy).toHaveBeenCalled();

    // Timeout abort callback aborts the in-flight probe cleanly
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-abort.supabase.co";
    fetchSpy.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    );
    const abortPromise = healthService.checkReadiness();
    await vi.advanceTimersByTimeAsync(10_000);
    const abortRes = await abortPromise;
    expect(abortRes.ready).toBe(false);
    expect(abortRes.dbReachable).toBe(false);
  });

  it("omits Authorization header for non-JWT anon keys and accepts 401/403/404/405 REST statuses while rejecting 500 or auth failure", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:10:00.000Z"));

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-nonjwt.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_publishable_key";

    for (const status of [401, 403, 404, 405]) {
      vi.advanceTimersByTime(3000);
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce({ ok: true, status: 200, body: null } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status,
          body: null,
        } as Response);

      const res = await healthService.checkReadiness();
      expect(res.ready).toBe(true);
      expect(res.dbReachable).toBe(true);
      expect(res.checks).toEqual({
        env: HEALTH_STATUS.OK,
        supabase: HEALTH_STATUS.OK,
      });
      const restInit = fetchSpy.mock.calls[1]?.[1] as RequestInit;
      expect(restInit.headers).toEqual({ apikey: "sb_publishable_key" });
      fetchSpy.mockRestore();
    }

    vi.advanceTimersByTime(3000);
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({ ok: true, status: 200, body: null } as Response)
      .mockResolvedValueOnce({ ok: false, status: 500, body: null } as Response);
    const restFail = await healthService.checkReadiness();
    expect(restFail.ready).toBe(false);
    expect(restFail.dbReachable).toBe(false);
    expect(restFail.checks).toEqual({
      env: HEALTH_STATUS.OK,
      supabase: HEALTH_STATUS.ERROR,
    });

    vi.advanceTimersByTime(3000);
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({ ok: false, status: 500, body: null } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, body: null } as Response);
    const authFail = await healthService.checkReadiness();
    expect(authFail.ready).toBe(false);
    expect(authFail.checks).toEqual({
      env: HEALTH_STATUS.OK,
      supabase: HEALTH_STATUS.ERROR,
    });
  });

  it("logs stderr JSON on body.cancel failure and fetch rejection (Error and non-Error)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:20:00.000Z"));
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-err.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "nonjwt-key";

    const stderrSpy = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { cancel: vi.fn().mockRejectedValue(new Error("cancel boom")) },
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { cancel: vi.fn().mockRejectedValue("cancel str") },
      } as unknown as Response);

    const okRes = await healthService.checkReadiness();
    expect(okRes.ready).toBe(true);
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining(COMMON_HEALTH_LOG_EVENT.CANCEL_BODY_FAILED),
    );
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining("cancel boom"),
    );
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining("cancel str"),
    );

    vi.advanceTimersByTime(3000);
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("net down"));
    const errRes1 = await healthService.checkReadiness();
    expect(errRes1.ready).toBe(false);
    expect(errRes1.dbReachable).toBe(false);
    expect(errRes1.checks).toEqual({
      env: HEALTH_STATUS.OK,
      supabase: HEALTH_STATUS.ERROR,
    });
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining(COMMON_HEALTH_LOG_EVENT.PROBE_FAILED),
    );
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("net down"));

    vi.advanceTimersByTime(3000);
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce("raw failure");
    const errRes2 = await healthService.checkReadiness();
    expect(errRes2.ready).toBe(false);
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining("raw failure"),
    );
  });
});

describe("reportTemplatesService mutation coverage", () => {
  it("list handles pinned, sanitized/escaped search, all 3 sort modes, count fallback, and RecordNotFoundError", async () => {
    const { client, rawClient, builder } = createSpyClient([
      { data: [MOCK_TEMPLATE], error: null, count: 3 },
      { data: [MOCK_TEMPLATE], error: null, count: null },
      { data: [MOCK_TEMPLATE], error: null, count: 1 },
      { data: null, error: { code: "PGRST116", message: "none" } },
      { data: null, error: { code: "XX000", message: "boom" } },
    ]);
    getClientMock.mockResolvedValue(client);

    const res1 = await reportTemplatesService.list(USER_ID, {
      page: 2,
      pageSize: 5,
      pinned: true,
      search: "  food, (100%_*)\\test  ",
      sort: REPORT_TEMPLATE_SORT.NAME,
    });
    expect(res1).toEqual({ templates: [MOCK_TEMPLATE], totalCount: 3 });
    expect(rawClient.from).toHaveBeenCalledWith(
      REPORT_TEMPLATE_TABLE.REPORT_TEMPLATES,
    );
    expect(builder.select).toHaveBeenCalledWith(COMMON_DB_SELECT.ALL, {
      count: COMMON_DB_COUNT.EXACT,
    });
    expect(builder.eq).toHaveBeenCalledWith(
      REPORT_TEMPLATE_COLUMN.USER_ID,
      USER_ID,
    );
    expect(builder.eq).toHaveBeenCalledWith(
      REPORT_TEMPLATE_COLUMN.IS_PINNED,
      true,
    );
    expect(builder.or).toHaveBeenCalledWith(
      "name.ilike.%food   100\\%\\_\\* \\\\test%,description.ilike.%food   100\\%\\_\\* \\\\test%",
    );
    expect(builder.order).toHaveBeenCalledWith(
      REPORT_TEMPLATE_COLUMN.IS_PINNED,
      { ascending: false },
    );
    expect(builder.order).toHaveBeenCalledWith(REPORT_TEMPLATE_COLUMN.NAME, {
      ascending: true,
    });
    expect(builder.range).toHaveBeenCalledWith(5, 9);

    vi.clearAllMocks();
    getClientMock.mockResolvedValue(client);
    const res2 = await reportTemplatesService.list(USER_ID, {
      search: ",()",
      sort: REPORT_TEMPLATE_SORT.ROWS,
    });
    expect(res2.totalCount).toBe(1);
    expect(builder.or).not.toHaveBeenCalled();
    expect(builder.order).toHaveBeenCalledWith(
      REPORT_TEMPLATE_COLUMN.IS_PINNED,
      { ascending: false },
    );
    expect(builder.order).toHaveBeenCalledWith(
      REPORT_TEMPLATE_COLUMN.LAST_RUN_ROW_COUNT,
      { ascending: false, nullsFirst: false },
    );
    expect(builder.order).toHaveBeenCalledWith(
      REPORT_TEMPLATE_COLUMN.UPDATED_AT,
      { ascending: false },
    );
    expect(builder.range).toHaveBeenCalledWith(0, 19);

    vi.clearAllMocks();
    getClientMock.mockResolvedValue(client);
    await reportTemplatesService.list(USER_ID, {
      pageSize: 999,
      search: "   ",
    });
    expect(builder.or).not.toHaveBeenCalled();
    expect(builder.range).toHaveBeenCalledWith(0, 99);
    expect(builder.order).toHaveBeenCalledWith(
      REPORT_TEMPLATE_COLUMN.LAST_RUN_AT,
      { ascending: false, nullsFirst: false },
    );
    expect(builder.order).toHaveBeenCalledWith(
      REPORT_TEMPLATE_COLUMN.UPDATED_AT,
      { ascending: false },
    );

    expect(await reportTemplatesService.list(USER_ID)).toEqual({
      templates: [],
      totalCount: 0,
    });

    await expect(reportTemplatesService.list(USER_ID)).rejects.toThrow(
      DatabaseOperationError,
    );
  });

  it("get, create, update, and remove enforce user scoping and payload transformations", async () => {
    const { client, builder } = createSpyClient([
      { data: MOCK_TEMPLATE, error: null },
      { data: MOCK_TEMPLATE, error: null },
      { data: MOCK_TEMPLATE, error: null },
      { data: MOCK_TEMPLATE, error: null },
      { data: MOCK_TEMPLATE, error: null },
      { data: MOCK_TEMPLATE, error: null },
      { data: MOCK_TEMPLATE, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    expect(await reportTemplatesService.get(TEMPLATE_ID, USER_ID)).toEqual(
      MOCK_TEMPLATE,
    );
    expect(builder.eq).toHaveBeenCalledWith(
      REPORT_TEMPLATE_COLUMN.ID,
      TEMPLATE_ID,
    );
    expect(builder.eq).toHaveBeenCalledWith(
      REPORT_TEMPLATE_COLUMN.USER_ID,
      USER_ID,
    );

    await reportTemplatesService.create(USER_ID, {
      name: "  Trimmed  ",
      description: "   ",
      spec: MOCK_SPEC,
      isPinned: true,
    });
    expect(builder.insert).toHaveBeenCalledWith({
      user_id: USER_ID,
      name: "Trimmed",
      description: null,
      dataset: MOCK_SPEC.dataset,
      schema_version: MOCK_SPEC.schemaVersion,
      spec_json: MOCK_SPEC,
      is_pinned: true,
      last_run_at: null,
      last_run_row_count: null,
    });

    await reportTemplatesService.create(USER_ID, {
      name: "Second",
      description: "  Desc  ",
      spec: MOCK_SPEC,
    });
    expect(builder.insert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        description: "Desc",
        is_pinned: false,
      }),
    );

    await reportTemplatesService.update(TEMPLATE_ID, USER_ID, {
      name: "  New Name ",
      description: "  New Desc ",
      isPinned: true,
      spec: MOCK_SPEC,
      lastRunAt: TS,
      lastRunRowCount: 42,
    });
    const fullUpdate = builder.update.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(fullUpdate.name).toBe("New Name");
    expect(fullUpdate.description).toBe("New Desc");
    expect(fullUpdate.is_pinned).toBe(true);
    expect(fullUpdate.dataset).toBe(MOCK_SPEC.dataset);
    expect(fullUpdate.schema_version).toBe(MOCK_SPEC.schemaVersion);
    expect(fullUpdate.spec_json).toEqual(MOCK_SPEC);
    expect(fullUpdate.last_run_at).toBe(TS);
    expect(fullUpdate.last_run_row_count).toBe(42);
    expect(typeof fullUpdate.updated_at).toBe("string");

    await reportTemplatesService.update(TEMPLATE_ID, USER_ID, {
      description: "   ",
    });
    const emptyDescUpdate = builder.update.mock.calls[1]?.[0] as Record<
      string,
      unknown
    >;
    expect(Object.keys(emptyDescUpdate).sort()).toEqual([
      "description",
      "updated_at",
    ]);
    expect(emptyDescUpdate.description).toBeNull();

    await reportTemplatesService.update(TEMPLATE_ID, USER_ID, {
      name: "  Only Name ",
    });
    const nameOnlyUpdate = builder.update.mock.calls[2]?.[0] as Record<
      string,
      unknown
    >;
    expect(Object.keys(nameOnlyUpdate).sort()).toEqual(["name", "updated_at"]);

    expect(await reportTemplatesService.remove(TEMPLATE_ID, USER_ID)).toEqual(
      MOCK_TEMPLATE,
    );
    expect(builder.delete).toHaveBeenCalledTimes(1);
  });
});

describe("authService mutation coverage", () => {
  it("sendMagicLink validates env, email, OTP error, and builds callback redirect", async () => {
    const signInWithOtp = vi.fn();
    const { client } = createSpyClient([], { signInWithOtp });
    getClientMock.mockResolvedValue(client);

    hasSupabaseEnvMock.mockReturnValueOnce(false);
    await expect(
      authService.sendMagicLink(
        { email: "alice@example.com" },
        "https://app.test",
      ),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.SUPABASE_UNCONFIGURED },
    });

    await expect(
      authService.sendMagicLink({ email: "   " }, "https://app.test"),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.INVALID_EMAIL },
    });

    await expect(
      authService.sendMagicLink(
        { email: undefined as unknown as string },
        "https://app.test",
      ),
    ).rejects.toThrow(ValidationDomainError);

    await expect(
      authService.sendMagicLink(
        { email: "bad alice@example.com" },
        "https://app.test",
      ),
    ).rejects.toThrow(ValidationDomainError);

    await expect(
      authService.sendMagicLink(
        { email: "alice@example.com trailing" },
        "https://app.test",
      ),
    ).rejects.toThrow(ValidationDomainError);

    signInWithOtp.mockResolvedValueOnce({ error: { message: "rate limit" } });
    await expect(
      authService.sendMagicLink(
        { email: " alice@example.com ", redirectTo: "/groups" },
        "https://app.test",
      ),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.MAGIC_LINK_FAILED },
    });
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: "alice@example.com",
      options: {
        emailRedirectTo: "https://app.test/auth/callback?next=%2Fgroups",
      },
    });

    signInWithOtp.mockResolvedValueOnce({ error: null });
    expect(
      await authService.sendMagicLink(
        { email: "alice@example.com" },
        "https://app.test",
      ),
    ).toEqual({ sent: true });
  });

  it("initiateGoogleOAuth validates env, handles errors/missing url, and returns OAuth URL", async () => {
    const signInWithOAuth = vi.fn();
    const { client } = createSpyClient([], { signInWithOAuth });
    getClientMock.mockResolvedValue(client);

    hasSupabaseEnvMock.mockReturnValueOnce(false);
    await expect(
      authService.initiateGoogleOAuth({}, "https://app.test"),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.SUPABASE_UNCONFIGURED },
    });

    signInWithOAuth.mockResolvedValueOnce({
      error: { message: "err" },
      data: { url: "https://google.test" },
    });
    await expect(
      authService.initiateGoogleOAuth({}, "https://app.test"),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.OAUTH_FAILED },
    });

    signInWithOAuth.mockResolvedValueOnce({ error: null, data: null });
    await expect(
      authService.initiateGoogleOAuth({}, "https://app.test"),
    ).rejects.toThrow(DomainConflictError);

    signInWithOAuth.mockResolvedValueOnce({ error: null, data: { url: "" } });
    await expect(
      authService.initiateGoogleOAuth({}, "https://app.test"),
    ).rejects.toThrow(DomainConflictError);

    signInWithOAuth.mockResolvedValueOnce({
      error: null,
      data: { url: "https://accounts.google.com/o/oauth2" },
    });
    const res = await authService.initiateGoogleOAuth(
      { redirectTo: "/settings" },
      "https://app.test",
    );
    expect(res).toEqual({ url: "https://accounts.google.com/o/oauth2" });
    expect(signInWithOAuth).toHaveBeenLastCalledWith({
      provider: OAUTH_PROVIDER.GOOGLE,
      options: {
        redirectTo: "https://app.test/auth/callback?next=%2Fsettings",
      },
    });
  });

  it("handleCallback covers oauthError allowlist, missing code, unconfigured env, exchange error, and user profile resolution", async () => {
    const exchangeCodeForSession = vi.fn();
    const { client } = createSpyClient([], { exchangeCodeForSession });
    getClientMock.mockResolvedValue(client);

    const knownErr = await authService.handleCallback({
      origin: "https://app.test",
      oauthError: "  ACCESS_DENIED ",
      next: "/groups",
    });
    expect(knownErr.redirectUrl).toBe(
      `https://app.test${COMMON_AUTH_ROUTE.LOGIN}?error=${AUTH_ERROR_CODES.ACCESS_DENIED}&next=%2Fgroups`,
    );

    const unknownErr = await authService.handleCallback({
      origin: "https://app.test",
      oauthError: "weird_error",
    });
    expect(unknownErr.redirectUrl).toBe(
      `https://app.test${COMMON_AUTH_ROUTE.LOGIN}?error=${AUTH_ERROR_CODES.AUTH_FAILED}`,
    );

    hasSupabaseEnvMock.mockReturnValueOnce(false);
    const noEnv = await authService.handleCallback({
      origin: "https://app.test",
      code: "abc",
    });
    expect(noEnv.redirectUrl).toBe(
      `https://app.test${COMMON_AUTH_ROUTE.LOGIN}?error=${AUTH_ERROR_CODES.TEMPORARILY_UNAVAILABLE}`,
    );

    exchangeCodeForSession.mockResolvedValueOnce({ error: { message: "bad" } });
    const exchErr = await authService.handleCallback({
      origin: "https://app.test",
      code: "abc",
      next: "/expenses",
    });
    expect(exchErr.redirectUrl).toBe(
      `https://app.test${COMMON_AUTH_ROUTE.LOGIN}?error=${AUTH_ERROR_CODES.OTP_EXPIRED}&next=%2Fexpenses`,
    );

    exchangeCodeForSession.mockResolvedValueOnce({ error: { message: "bad" } });
    const exchErrDefault = await authService.handleCallback({
      origin: "https://app.test",
      code: "abc",
    });
    expect(exchErrDefault.redirectUrl).toBe(
      `https://app.test${COMMON_AUTH_ROUTE.LOGIN}?error=${AUTH_ERROR_CODES.OTP_EXPIRED}`,
    );

    exchangeCodeForSession.mockResolvedValueOnce({
      error: null,
      data: {
        user: {
          id: USER_ID,
          email: "alice@example.com",
          user_metadata: { full_name: "  Alice Smith  " },
        },
      },
    });
    const okFull = await authService.handleCallback({
      origin: "https://app.test",
      code: "ok1",
      next: "/groups",
    });
    expect(okFull).toEqual({
      redirectUrl: "https://app.test/groups",
      userId: USER_ID,
      userProfile: {
        id: USER_ID,
        email: "alice@example.com",
        fullName: "Alice Smith",
      },
    });

    exchangeCodeForSession.mockResolvedValueOnce({
      error: null,
      data: {
        user: {
          id: USER_ID,
          email: "bob@example.com",
          user_metadata: { name: "  Bob  " },
        },
      },
    });
    const okName = await authService.handleCallback({
      origin: "https://app.test",
      code: "ok2",
    });
    expect(okName.userProfile?.fullName).toBe("Bob");

    exchangeCodeForSession.mockResolvedValueOnce({
      error: null,
      data: { user: { id: USER_ID, email: "charlie@example.com" } },
    });
    const okPrefix = await authService.handleCallback({
      origin: "https://app.test",
      code: "ok3",
    });
    expect(okPrefix.userProfile?.fullName).toBe("charlie");

    exchangeCodeForSession.mockResolvedValueOnce({
      error: null,
      data: { user: { id: USER_ID, email: "@example.com" } },
    });
    const okDefaultName = await authService.handleCallback({
      origin: "https://app.test",
      code: "ok4",
    });
    expect(okDefaultName.userProfile?.fullName).toBe(
      COMMON_DEFAULT.USER_FULL_NAME,
    );

    exchangeCodeForSession.mockResolvedValueOnce({
      error: null,
      data: { user: { id: USER_ID, email: null } },
    });
    const okNoEmail = await authService.handleCallback({
      origin: "https://app.test",
      code: "ok5",
    });
    expect(okNoEmail.userProfile).toBeUndefined();

    exchangeCodeForSession.mockResolvedValueOnce({
      error: null,
      data: null,
    });
    const okNullData = await authService.handleCallback({
      origin: "https://app.test",
      code: "ok6",
    });
    expect(okNullData.userId).toBeUndefined();
    expect(okNullData.userProfile).toBeUndefined();
  });

  it("signOut handles success, supabase error, unconfigured env, and redirect target defaults", async () => {
    const signOutMock = vi.fn();
    const { client } = createSpyClient([], { signOut: signOutMock });
    getClientMock.mockResolvedValue(client);

    signOutMock.mockResolvedValueOnce({ error: null });
    expect(await authService.signOut({ origin: "https://app.test" })).toEqual({
      redirectUrl: `https://app.test${COMMON_AUTH_ROUTE.LOGIN}`,
      clearSupabaseCookies: false,
    });

    signOutMock.mockResolvedValueOnce({ error: { message: "fail" } });
    expect(
      await authService.signOut({
        origin: "https://app.test",
        redirectTo: "/goodbye",
      }),
    ).toEqual({
      redirectUrl: "https://app.test/goodbye",
      clearSupabaseCookies: true,
    });

    hasSupabaseEnvMock.mockReturnValueOnce(false);
    expect(await authService.signOut({ origin: "https://app.test" })).toEqual({
      redirectUrl: `https://app.test${COMMON_AUTH_ROUTE.LOGIN}`,
      clearSupabaseCookies: true,
    });

    // Explicit redirectTo=/dashboard is preserved rather than rewritten to /login
    signOutMock.mockResolvedValueOnce({ error: null });
    expect(
      await authService.signOut({
        origin: "https://app.test",
        redirectTo: COMMON_AUTH_ROUTE.DASHBOARD,
      }),
    ).toEqual({
      redirectUrl: `https://app.test${COMMON_AUTH_ROUTE.DASHBOARD}`,
      clearSupabaseCookies: false,
    });
  });

  it("devDemoLogin enforces NODE_ENV, LEDGERSPLIT_DEMO_MODE, env config, and password sign-in", async () => {
    const signInWithPassword = vi.fn();
    const { client } = createSpyClient([], { signInWithPassword });
    getClientMock.mockResolvedValue(client);

    process.env.LEDGERSPLIT_DEMO_MODE = "false";
    await expect(
      authService.devDemoLogin({ origin: "https://app.test" }),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.FORBIDDEN },
    });

    process.env.LEDGERSPLIT_DEMO_MODE = COMMON_DEMO_AUTH.ENABLED_FLAG;
    vi.stubEnv("NODE_ENV", COMMON_DEMO_AUTH.NODE_ENV_PRODUCTION);
    await expect(
      authService.devDemoLogin({ origin: "https://app.test" }),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.FORBIDDEN },
    });
    vi.unstubAllEnvs();

    process.env.LEDGERSPLIT_DEMO_MODE = COMMON_DEMO_AUTH.ENABLED_FLAG;
    hasSupabaseEnvMock.mockReturnValueOnce(false);
    await expect(
      authService.devDemoLogin({ origin: "https://app.test" }),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.SUPABASE_UNCONFIGURED },
    });

    signInWithPassword.mockResolvedValueOnce({
      error: null,
      data: null,
    });
    await expect(
      authService.devDemoLogin({ origin: "https://app.test" }),
    ).rejects.toThrow(DomainConflictError);

    signInWithPassword.mockResolvedValueOnce({
      error: { message: "bad creds" },
      data: { user: null },
    });
    await expect(
      authService.devDemoLogin({ origin: "https://app.test" }),
    ).rejects.toMatchObject({
      details: { code: ERROR_DETAIL_CODES.OAUTH_FAILED },
    });

    delete process.env.DEMO_USER_EMAIL;
    delete process.env.DEMO_USER_PASSWORD;
    signInWithPassword.mockResolvedValueOnce({
      error: null,
      data: { user: { id: USER_ID, email: null } },
    });
    const res = await authService.devDemoLogin({
      origin: "https://app.test",
      next: "/groups",
    });
    expect(signInWithPassword).toHaveBeenLastCalledWith({
      email: COMMON_DEMO_AUTH.DEFAULT_EMAIL,
      password: COMMON_DEMO_AUTH.DEFAULT_PASSWORD,
    });
    expect(res).toEqual({
      redirectUrl: "https://app.test/groups",
      userId: USER_ID,
      userProfile: {
        id: USER_ID,
        email: COMMON_DEMO_AUTH.DEFAULT_EMAIL,
        fullName: COMMON_DEMO_AUTH.DEFAULT_EMAIL.split("@")[0],
      },
    });
  });
});
