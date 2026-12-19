import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    accountRemove: vi.fn(),
    aiHelperChat: vi.fn(),
    aiReportsChatTurn: vi.fn(),
    aiReportsLivePreview: vi.fn(),
    aiReportsQuickChat: vi.fn(),
    auditLogsList: vi.fn(),
    authDevDemoLogin: vi.fn(),
    authSendMagicLink: vi.fn(),
    authInitiateGoogleOAuth: vi.fn(),
    authHandleCallback: vi.fn(),
    authSignOut: vi.fn(),
    authHandlePasskeyProxy: vi.fn(),
    billingCyclesList: vi.fn(),
    billingCyclesClose: vi.fn(),
    expenseAdjustmentsList: vi.fn(),
    expenseAdjustmentsCreate: vi.fn(),
    expenseReportsList: vi.fn(),
    expenseRevisionsList: vi.fn(),
    expensesList: vi.fn(),
    expensesCreate: vi.fn(),
    expensesUpdate: vi.fn(),
    expensesRemove: vi.fn(),
    fxGetRate: vi.fn(),
    groupBalancesList: vi.fn(),
    groupBalancesListByUser: vi.fn(),
    groupCycleSummariesList: vi.fn(),
    groupDebtsList: vi.fn(),
    groupInvitesList: vi.fn(),
    groupInvitesPreview: vi.fn(),
    groupInvitesCreate: vi.fn(),
    groupInvitesRevoke: vi.fn(),
    groupInvitesAccept: vi.fn(),
    groupMembersList: vi.fn(),
    groupMembersAdd: vi.fn(),
    groupMembersUpdateRole: vi.fn(),
    groupMembersRemove: vi.fn(),
    groupSettingsGet: vi.fn(),
    groupSettingsUpdate: vi.fn(),
    groupsList: vi.fn(),
    groupsCreate: vi.fn(),
    groupsGetById: vi.fn(),
    groupsUpdate: vi.fn(),
    groupsRemove: vi.fn(),
    groupsArchive: vi.fn(),
    groupsRestore: vi.fn(),
    healthGet: vi.fn(),
    healthGetReady: vi.fn(),
    notificationsList: vi.fn(),
    notificationsMarkRead: vi.fn(),
    receiptsGetSignedUrl: vi.fn(),
    receiptsUpload: vi.fn(),
    remindersList: vi.fn(),
    remindersCreate: vi.fn(),
    remindersSendBatch: vi.fn(),
    remindersUpdate: vi.fn(),
    remindersRemove: vi.fn(),
    reportOutboxRunCron: vi.fn(),
    reportTemplatesList: vi.fn(),
    reportTemplatesGet: vi.fn(),
    reportTemplatesCreate: vi.fn(),
    reportTemplatesUpdate: vi.fn(),
    reportTemplatesDuplicate: vi.fn(),
    reportTemplatesRemove: vi.fn(),
    reportsPreview: vi.fn(),
    reportsExecuteUnsaved: vi.fn(),
    securitySessionsList: vi.fn(),
    securitySessionsRevoke: vi.fn(),
    securitySessionsRevokeOthers: vi.fn(),
    settlementHandlesList: vi.fn(),
    settlementHandlesCreate: vi.fn(),
    settlementHandlesUpdate: vi.fn(),
    settlementHandlesRemove: vi.fn(),
    settlementHandlesSetDefault: vi.fn(),
    settlementsList: vi.fn(),
    settlementsCreate: vi.fn(),
    settlementsConfirm: vi.fn(),
    settlementsRemove: vi.fn(),
    shellGetContext: vi.fn(),
    userSettingsGet: vi.fn(),
    userSettingsUpdate: vi.fn(),
  },
}));

vi.mock("@/controllers/account.controller", () => ({
  accountController: { remove: ctrl.accountRemove },
}));
vi.mock("@/controllers/ai-helper.controller", () => ({
  aiHelperController: { chat: ctrl.aiHelperChat },
}));
vi.mock("@/controllers/ai-reports.controller", () => ({
  aiReportsController: {
    createChatTurn: ctrl.aiReportsChatTurn,
    createLivePreview: ctrl.aiReportsLivePreview,
    quickChat: ctrl.aiReportsQuickChat,
  },
}));
vi.mock("@/controllers/audit-logs.controller", () => ({
  auditLogsController: { list: ctrl.auditLogsList },
}));
vi.mock("@/controllers/auth.controller", () => ({
  authController: {
    devDemoLogin: ctrl.authDevDemoLogin,
    sendMagicLink: ctrl.authSendMagicLink,
    initiateGoogleOAuth: ctrl.authInitiateGoogleOAuth,
    handleCallback: ctrl.authHandleCallback,
    signOut: ctrl.authSignOut,
    handlePasskeyProxy: ctrl.authHandlePasskeyProxy,
  },
}));
vi.mock("@/controllers/billing-cycles.controller", () => ({
  billingCyclesController: {
    list: ctrl.billingCyclesList,
    close: ctrl.billingCyclesClose,
  },
}));
vi.mock("@/controllers/expense-adjustments.controller", () => ({
  expenseAdjustmentsController: {
    list: ctrl.expenseAdjustmentsList,
    create: ctrl.expenseAdjustmentsCreate,
  },
}));
vi.mock("@/controllers/expense-reports.controller", () => ({
  expenseReportsController: { list: ctrl.expenseReportsList },
}));
vi.mock("@/controllers/expense-revisions.controller", () => ({
  expenseRevisionsController: { list: ctrl.expenseRevisionsList },
}));
vi.mock("@/controllers/expenses.controller", () => ({
  expensesController: {
    list: ctrl.expensesList,
    create: ctrl.expensesCreate,
    update: ctrl.expensesUpdate,
    remove: ctrl.expensesRemove,
  },
}));
vi.mock("@/controllers/fx.controller", () => ({
  fxController: { getRate: ctrl.fxGetRate },
}));
vi.mock("@/controllers/group-balances.controller", () => ({
  groupBalancesController: {
    list: ctrl.groupBalancesList,
    listByUser: ctrl.groupBalancesListByUser,
  },
}));
vi.mock("@/controllers/group-cycle-summaries.controller", () => ({
  groupCycleSummariesController: { list: ctrl.groupCycleSummariesList },
}));
vi.mock("@/controllers/group-debts.controller", () => ({
  groupDebtsController: { list: ctrl.groupDebtsList },
}));
vi.mock("@/controllers/group-invites.controller", () => ({
  groupInvitesController: {
    list: ctrl.groupInvitesList,
    preview: ctrl.groupInvitesPreview,
    create: ctrl.groupInvitesCreate,
    revoke: ctrl.groupInvitesRevoke,
    accept: ctrl.groupInvitesAccept,
  },
}));
vi.mock("@/controllers/group-members.controller", () => ({
  groupMembersController: {
    list: ctrl.groupMembersList,
    add: ctrl.groupMembersAdd,
    updateRole: ctrl.groupMembersUpdateRole,
    remove: ctrl.groupMembersRemove,
  },
}));
vi.mock("@/controllers/group-settings.controller", () => ({
  groupSettingsController: {
    get: ctrl.groupSettingsGet,
    update: ctrl.groupSettingsUpdate,
  },
}));
vi.mock("@/controllers/groups.controller", () => ({
  groupsController: {
    list: ctrl.groupsList,
    create: ctrl.groupsCreate,
    getById: ctrl.groupsGetById,
    update: ctrl.groupsUpdate,
    remove: ctrl.groupsRemove,
    archive: ctrl.groupsArchive,
    restore: ctrl.groupsRestore,
  },
}));
vi.mock("@/controllers/health.controller", () => ({
  healthController: {
    get: ctrl.healthGet,
    getReady: ctrl.healthGetReady,
  },
}));
vi.mock("@/controllers/notifications.controller", () => ({
  notificationsController: {
    list: ctrl.notificationsList,
    markRead: ctrl.notificationsMarkRead,
  },
}));
vi.mock("@/controllers/receipts.controller", () => ({
  receiptsController: {
    getSignedUrl: ctrl.receiptsGetSignedUrl,
    upload: ctrl.receiptsUpload,
  },
}));
vi.mock("@/controllers/reminders.controller", () => ({
  remindersController: {
    list: ctrl.remindersList,
    create: ctrl.remindersCreate,
    sendBatch: ctrl.remindersSendBatch,
    update: ctrl.remindersUpdate,
    remove: ctrl.remindersRemove,
  },
}));
vi.mock("@/controllers/report-outbox.controller", () => ({
  reportOutboxController: { runCron: ctrl.reportOutboxRunCron },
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
vi.mock("@/controllers/reports.controller", () => ({
  reportsController: {
    preview: ctrl.reportsPreview,
    executeUnsaved: ctrl.reportsExecuteUnsaved,
  },
}));
vi.mock("@/controllers/security-sessions.controller", () => ({
  securitySessionsController: {
    list: ctrl.securitySessionsList,
    revoke: ctrl.securitySessionsRevoke,
    revokeOthers: ctrl.securitySessionsRevokeOthers,
  },
}));
vi.mock("@/controllers/settlement-handles.controller", () => ({
  settlementHandlesController: {
    list: ctrl.settlementHandlesList,
    create: ctrl.settlementHandlesCreate,
    update: ctrl.settlementHandlesUpdate,
    remove: ctrl.settlementHandlesRemove,
    setDefault: ctrl.settlementHandlesSetDefault,
  },
}));
vi.mock("@/controllers/settlements.controller", () => ({
  settlementsController: {
    list: ctrl.settlementsList,
    create: ctrl.settlementsCreate,
    confirm: ctrl.settlementsConfirm,
    remove: ctrl.settlementsRemove,
  },
}));
vi.mock("@/controllers/shell.controller", () => ({
  shellController: { getContext: ctrl.shellGetContext },
}));
vi.mock("@/controllers/user-settings.controller", () => ({
  userSettingsController: {
    get: ctrl.userSettingsGet,
    update: ctrl.userSettingsUpdate,
  },
}));

import {
  DELETE,
  GET,
  OPTIONS,
  PATCH,
  POST,
  PUT,
  app,
} from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { RateLimitExceededError, RecordNotFoundError } from "@/lib/errors";
import * as rateLimitModule from "@/lib/security/rate-limit";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("Hono catch-all API router mutation coverage", () => {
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

  it("exports GET, POST, PATCH, PUT, DELETE, and OPTIONS handlers delegating to app.fetch", async () => {
    ctrl.healthGet.mockResolvedValue({ ok: true, status: "ok" });
    ctrl.expensesCreate.mockResolvedValue({ data: { id: "e1" } });
    ctrl.expensesUpdate.mockResolvedValue({ data: { id: "e1" } });
    ctrl.expensesRemove.mockResolvedValue({ data: { id: "e1" } });

    const getRes = await GET(new Request("http://localhost:3000/api/health"));
    expect(getRes.status).toBe(200);

    const postRes = await POST(
      new Request("http://localhost:3000/api/expenses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amountCents: 100 }),
      }),
    );
    expect(postRes.status).toBe(201);

    const patchRes = await PATCH(
      new Request("http://localhost:3000/api/expenses/e1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ description: "Updated" }),
      }),
    );
    expect(patchRes.status).toBe(200);

    const delRes = await DELETE(
      new Request("http://localhost:3000/api/expenses/e1", {
        method: "DELETE",
      }),
    );
    expect(delRes.status).toBe(200);

    const putRes = await PUT(
      new Request("http://localhost:3000/api/unknown", { method: "PUT" }),
    );
    expect(putRes.status).toBe(404);

    const optRes = await OPTIONS(
      new Request("http://localhost:3000/api/unknown", { method: "OPTIONS" }),
    );
    expect(optRes.status).toBe(404);
  });

  it("handles notFound and onError with and without details/headers", async () => {
    const notFound = await app.request("/api/non-existent-route");
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toEqual({
      error: "Not found",
      code: "NOT_FOUND",
    });

    ctrl.fxGetRate.mockRejectedValueOnce(new RecordNotFoundError());
    const noDetails = await app.request("/api/fx?from=USD&to=EUR");
    expect(noDetails.status).toBe(404);
    const noDetailsBody = (await noDetails.json()) as Record<string, unknown>;
    expect(noDetailsBody).toEqual({
      error: "Record not found.",
      code: "RECORD_NOT_FOUND",
    });
    expect("details" in noDetailsBody).toBe(false);

    ctrl.fxGetRate.mockRejectedValueOnce(
      new RateLimitExceededError({ retryAfterSeconds: 25 }),
    );
    const withHeaders = await app.request("/api/fx?from=USD&to=EUR");
    expect(withHeaders.status).toBe(429);
    expect(withHeaders.headers.get("retry-after")).toBe("25");
    expect(await withHeaders.json()).toEqual({
      error: "Too many requests.",
      code: "RATE_LIMIT_EXCEEDED",
      details: { retryAfterSeconds: 25 },
    });
  });

  it("extracts bearer token into authSession.runWithRequestSessionCache", async () => {
    const cacheSpy = vi.spyOn(authSession, "runWithRequestSessionCache");
    ctrl.healthGet.mockResolvedValue({ ok: true, status: "ok" });

    await app.request("/api/health", {
      headers: { Authorization: "  bearer   tok-abc-123  " },
    });
    expect(cacheSpy).toHaveBeenCalledWith(expect.any(Function), "tok-abc-123");

    cacheSpy.mockClear();
    await app.request("/api/health", {
      headers: { Authorization: "prefix Bearer tok-ignored" },
    });
    expect(cacheSpy).toHaveBeenCalledWith(expect.any(Function), undefined);

    cacheSpy.mockClear();
    await app.request("/api/health");
    expect(cacheSpy).toHaveBeenCalledWith(expect.any(Function), undefined);
  });

  it("enforces rate limits by actor key, x-forwarded-for, x-real-ip, and exempts health/ready/cron", async () => {
    ctrl.accountRemove.mockResolvedValue({ data: { deleted: true } });

    for (let i = 0; i < 10; i += 1) {
      const res = await app.request("/api/account", {
        method: "DELETE",
        headers: { "x-forwarded-for": " 198.51.100.1 , 10.0.0.1 " },
      });
      expect(res.status).toBe(200);
    }
    const blockedForwarded = await app.request("/api/account", {
      method: "DELETE",
      headers: { "x-forwarded-for": "198.51.100.1, 10.0.0.2" },
    });
    expect(blockedForwarded.status).toBe(429);
    expect(Number(blockedForwarded.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    const blockedBody = (await blockedForwarded.json()) as {
      code: string;
      details?: { retryAfterSeconds?: number };
    };
    expect(blockedBody.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(blockedBody.details?.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    const rlSpy = vi.spyOn(rateLimitModule, "checkRateLimit");
    const realIpOk = await app.request("/api/account", {
      method: "DELETE",
      headers: { "x-real-ip": " 198.51.100.2 " },
    });
    expect(realIpOk.status).toBe(200);
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "api:ip:198.51.100.2" }),
    );
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "account:ip:198.51.100.2" }),
    );

    rlSpy.mockClear();
    await app.request("/api/account", {
      method: "DELETE",
      headers: { "x-forwarded-for": " 198.51.100.7 , 10.0.0.1 " },
    });
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "api:ip:198.51.100.7" }),
    );

    vi.spyOn(authSession, "resolveRateLimitActorKey").mockResolvedValue(
      "user:actor-1",
    );
    const actorOk = await app.request("/api/account", {
      method: "DELETE",
      headers: { "x-forwarded-for": "198.51.100.1" },
    });
    expect(actorOk.status).toBe(200);

    const actorSpy = vi.spyOn(authSession, "resolveRateLimitActorKey");
    actorSpy.mockClear();
    rlSpy.mockClear();
    ctrl.securitySessionsList.mockResolvedValue({ data: [] });
    await app.request("/api/settings/sessions");
    expect(actorSpy).not.toHaveBeenCalled();
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "api:ip:anonymous" }),
    );

    actorSpy.mockClear();
    rlSpy.mockClear();
    ctrl.authSendMagicLink.mockResolvedValue({ data: { sent: true } });
    await app.request("/api/auth/magic-link", { method: "POST" });
    expect(actorSpy).not.toHaveBeenCalled();
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "auth:ip:anonymous" }),
    );

    ctrl.healthGet.mockResolvedValue({ ok: true });
    ctrl.healthGetReady.mockResolvedValue({ ok: false });
    ctrl.reportOutboxRunCron.mockResolvedValue({ data: { claimedCount: 0 } });

    rlSpy.mockClear();
    const healthRes = await app.request("/api/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("cache-control")).toBe("no-store");
    expect(rlSpy).not.toHaveBeenCalled();

    const readyFail = await app.request("/api/ready");
    expect(readyFail.status).toBe(503);
    expect(readyFail.headers.get("cache-control")).toBe("no-store");
    expect(rlSpy).not.toHaveBeenCalled();

    const cronRes = await app.request("/api/cron/reports", {
      method: "POST",
      headers: {
        Authorization: "Bearer   cron-secret-xyz  ",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ batchSize: 5 }),
    });
    expect(cronRes.status).toBe(200);
    expect(ctrl.reportOutboxRunCron).toHaveBeenCalledWith({
      batchSize: 5,
      bearerToken: "cron-secret-xyz",
    });

    const cronNoAuth = await app.request("/api/cron/reports", {
      method: "POST",
    });
    expect(cronNoAuth.status).toBe(200);
    expect(ctrl.reportOutboxRunCron).toHaveBeenLastCalledWith({
      bearerToken: "",
    });
    expect(rlSpy).not.toHaveBeenCalled();
  });

  it("handles parseJsonBody edge cases and merges query, body, and params in precedence order", async () => {
    ctrl.expensesUpdate.mockResolvedValue({ data: { id: "param-id" } });

    const mergedRes = await app.request(
      "/api/expenses/param-id?expenseId=query-id&source=query",
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expenseId: "body-id", title: "Dinner" }),
      },
    );
    expect(mergedRes.status).toBe(200);
    expect(ctrl.expensesUpdate).toHaveBeenCalledWith({
      expenseId: "param-id",
      source: "query",
      title: "Dinner",
    });

    ctrl.expensesUpdate.mockClear();
    const nonJsonRes = await app.request("/api/expenses/e2", {
      method: "PATCH",
      headers: { "content-type": "text/plain" },
      body: "{not json",
    });
    expect(nonJsonRes.status).toBe(200);
    expect(ctrl.expensesUpdate).toHaveBeenCalledWith({ expenseId: "e2" });

    ctrl.expensesUpdate.mockClear();
    const blankJsonRes = await app.request("/api/expenses/e3", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "   ",
    });
    expect(blankJsonRes.status).toBe(200);
    expect(ctrl.expensesUpdate).toHaveBeenCalledWith({ expenseId: "e3" });

    ctrl.expensesUpdate.mockClear();
    const arrayJsonRes = await app.request("/api/expenses/e4", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([1, 2, 3]),
    });
    expect(arrayJsonRes.status).toBe(200);
    expect(ctrl.expensesUpdate).toHaveBeenCalledWith({ expenseId: "e4" });

    ctrl.expensesUpdate.mockClear();
    const stringJsonRes = await app.request("/api/expenses/e4b", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify("hello"),
    });
    expect(stringJsonRes.status).toBe(200);
    expect(ctrl.expensesUpdate).toHaveBeenCalledWith({ expenseId: "e4b" });

    const badJsonRes = await app.request("/api/expenses/e5", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{bad",
    });
    expect(badJsonRes.status).toBe(400);
    const badJsonBody = (await badJsonRes.json()) as {
      code: string;
      details?: { cause?: string };
    };
    expect(badJsonBody.code).toBe("VALIDATION_ERROR");
    expect(typeof badJsonBody.details?.cause).toBe("string");
    expect(badJsonBody.details?.cause?.length).toBeGreaterThan(0);

    vi.spyOn(JSON, "parse").mockImplementationOnce(() => {
      throw "non-error-json-failure";
    });
    const nonErrorJsonRes = await app.request("/api/expenses/e5b", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(nonErrorJsonRes.status).toBe(400);
    expect(await nonErrorJsonRes.json()).toEqual({
      error: "Validation failed.",
      code: "VALIDATION_ERROR",
      details: { cause: "INVALID_JSON" },
    });
  });

  it("extracts device metadata for sessions routes with fallback headers", async () => {
    ctrl.securitySessionsList.mockResolvedValue({ data: [] });
    ctrl.securitySessionsRevoke.mockResolvedValue({ data: { revoked: true } });
    ctrl.securitySessionsRevokeOthers.mockResolvedValue({
      data: { revoked: true },
    });

    await app.request("/api/settings/sessions?ignored=1", {
      headers: {
        "user-agent": "TestAgent/1.0",
        "x-forwarded-for": "203.0.113.5",
        "x-vercel-ip-city": "Denpasar",
      },
    });
    expect(ctrl.securitySessionsList).toHaveBeenCalledWith({
      userAgent: "TestAgent/1.0",
      ipAddress: "203.0.113.5",
      location: "Denpasar",
    });

    await app.request("/api/settings/sessions/revoke", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-real-ip": "203.0.113.9",
        "cf-ipcity": "Tokyo",
      },
      body: JSON.stringify({ scope: "current" }),
    });
    expect(ctrl.securitySessionsRevoke).toHaveBeenCalledWith({
      scope: "current",
      userAgent: null,
      ipAddress: "203.0.113.9",
      location: "Tokyo",
    });

    await app.request("/api/settings/sessions/revoke-others", {
      method: "POST",
    });
    expect(ctrl.securitySessionsRevokeOthers).toHaveBeenCalledWith({
      userAgent: null,
      ipAddress: null,
      location: null,
    });
  });

  it("handles /api/dev/demo-login redirects safely", async () => {
    ctrl.authDevDemoLogin.mockResolvedValueOnce({
      redirectUrl: "/expenses?cycle=2026-12#top",
    });

    const safeRes = await app.request(
      "http://localhost:3000/api/dev/demo-login?next=/expenses",
    );
    expect(safeRes.status).toBe(302);
    expect(safeRes.headers.get("location")).toBe(
      "http://localhost:3000/expenses?cycle=2026-12#top",
    );
    expect(ctrl.authDevDemoLogin).toHaveBeenCalledWith({
      next: "/expenses",
      origin: "http://localhost:3000",
    });

    ctrl.authDevDemoLogin.mockResolvedValueOnce({
      redirectUrl: "/login",
    });
    const loopRes = await app.request(
      "http://localhost:3000/api/dev/demo-login",
    );
    expect(loopRes.status).toBe(302);
    expect(loopRes.headers.get("location")).toBe(
      "http://localhost:3000/dashboard",
    );
  });

  it("handles GET /api/receipts JSON vs redirect and POST /api/receipts multipart vs JSON", async () => {
    ctrl.receiptsGetSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "https://storage.example/r1.png" },
    });
    const jsonRes = await app.request("/api/receipts?path=r1.png");
    expect(jsonRes.status).toBe(200);
    expect(await jsonRes.json()).toEqual({
      data: { signedUrl: "https://storage.example/r1.png" },
    });

    ctrl.receiptsGetSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "https://storage.example/r1.png" },
    });
    const httpsRedirect = await app.request(
      "/api/receipts?path=r1.png&format=redirect",
    );
    expect(httpsRedirect.status).toBe(302);
    expect(httpsRedirect.headers.get("location")).toBe(
      "https://storage.example/r1.png",
    );

    ctrl.receiptsGetSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "http://storage.local/r2.png" },
    });
    const httpRedirect = await app.request(
      "/api/receipts?path=r2.png&format=redirect",
    );
    expect(httpRedirect.status).toBe(302);
    expect(httpRedirect.headers.get("location")).toBe(
      "http://storage.local/r2.png",
    );

    ctrl.receiptsGetSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "javascript:alert(1)" },
    });
    const badProto = await app.request(
      "/api/receipts?path=r3.png&format=redirect",
    );
    expect(badProto.status).toBe(400);
    expect(await badProto.json()).toEqual({
      error: "Validation failed.",
      code: "VALIDATION_ERROR",
      details: { message: "Invalid receipt redirect URL." },
    });

    ctrl.receiptsUpload.mockResolvedValue({ data: { path: "p1" } });

    const form = new FormData();
    form.append("groupId", "  grp-123  ");
    form.append(
      "file",
      new File([new Uint8Array([1, 2, 3])], "bill.png", { type: "image/png" }),
    );
    const multiRes = await app.request("/api/receipts", {
      method: "POST",
      body: form,
    });
    expect(multiRes.status).toBe(201);
    expect(ctrl.receiptsUpload).toHaveBeenCalledWith(
      {
        groupId: "grp-123",
        fileName: "bill.png",
        mimeType: "image/png",
        sizeBytes: 3,
      },
      expect.any(Uint8Array),
    );

    ctrl.receiptsUpload.mockClear();
    const emptyForm = new FormData();
    emptyForm.append("groupId", "   ");
    const emptyMultiRes = await app.request("/api/receipts", {
      method: "POST",
      body: emptyForm,
    });
    expect(emptyMultiRes.status).toBe(201);
    expect(ctrl.receiptsUpload).toHaveBeenCalledWith(
      {
        groupId: undefined,
        fileName: "",
        mimeType: "application/octet-stream",
        sizeBytes: 0,
      },
      undefined,
    );

    ctrl.receiptsUpload.mockClear();
    const jsonUploadRes = await app.request("/api/receipts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fileName: "a.png", mimeType: "image/png" }),
    });
    expect(jsonUploadRes.status).toBe(201);
    expect(ctrl.receiptsUpload).toHaveBeenCalledWith({
      fileName: "a.png",
      mimeType: "image/png",
    });
  });

  it("wires all REST endpoints with expected methods, paths, status codes, and origin forwarding", async () => {
    const cases: Array<{
      method: string;
      path: string;
      status: number;
      mock: ReturnType<typeof vi.fn>;
      expectOrigin?: boolean;
    }> = [
      {
        method: "POST",
        path: "/api/auth/magic-link",
        status: 200,
        mock: ctrl.authSendMagicLink,
        expectOrigin: true,
      },
      {
        method: "POST",
        path: "/api/auth/oauth/google",
        status: 200,
        mock: ctrl.authInitiateGoogleOAuth,
        expectOrigin: true,
      },
      {
        method: "GET",
        path: "/api/auth/callback",
        status: 200,
        mock: ctrl.authHandleCallback,
        expectOrigin: true,
      },
      {
        method: "POST",
        path: "/api/auth/sign-out",
        status: 200,
        mock: ctrl.authSignOut,
        expectOrigin: true,
      },
      {
        method: "GET",
        path: "/api/auth/passkey",
        status: 200,
        mock: ctrl.authHandlePasskeyProxy,
      },
      {
        method: "POST",
        path: "/api/auth/passkey",
        status: 200,
        mock: ctrl.authHandlePasskeyProxy,
      },
      {
        method: "POST",
        path: "/api/auth/passkey/register",
        status: 200,
        mock: ctrl.authHandlePasskeyProxy,
      },
      {
        method: "GET",
        path: "/api/shell",
        status: 200,
        mock: ctrl.shellGetContext,
      },
      {
        method: "GET",
        path: "/api/settings/user",
        status: 200,
        mock: ctrl.userSettingsGet,
      },
      {
        method: "PATCH",
        path: "/api/settings/user",
        status: 200,
        mock: ctrl.userSettingsUpdate,
      },
      {
        method: "GET",
        path: "/api/settings/handles",
        status: 200,
        mock: ctrl.settlementHandlesList,
      },
      {
        method: "POST",
        path: "/api/settings/handles",
        status: 201,
        mock: ctrl.settlementHandlesCreate,
      },
      {
        method: "PATCH",
        path: "/api/settings/handles/h1",
        status: 200,
        mock: ctrl.settlementHandlesUpdate,
      },
      {
        method: "DELETE",
        path: "/api/settings/handles/h1",
        status: 200,
        mock: ctrl.settlementHandlesRemove,
      },
      {
        method: "POST",
        path: "/api/settings/handles/h1/default",
        status: 200,
        mock: ctrl.settlementHandlesSetDefault,
      },
      {
        method: "GET",
        path: "/api/expenses",
        status: 200,
        mock: ctrl.expensesList,
      },
      {
        method: "GET",
        path: "/api/expenses/report",
        status: 200,
        mock: ctrl.expenseReportsList,
      },
      {
        method: "GET",
        path: "/api/expenses/e1/revisions",
        status: 200,
        mock: ctrl.expenseRevisionsList,
      },
      {
        method: "GET",
        path: "/api/expenses/e1/adjustments",
        status: 200,
        mock: ctrl.expenseAdjustmentsList,
      },
      {
        method: "POST",
        path: "/api/expenses/e1/adjustments",
        status: 201,
        mock: ctrl.expenseAdjustmentsCreate,
      },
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
        method: "GET",
        path: "/api/settlements",
        status: 200,
        mock: ctrl.settlementsList,
      },
      {
        method: "POST",
        path: "/api/settlements",
        status: 201,
        mock: ctrl.settlementsCreate,
      },
      {
        method: "POST",
        path: "/api/settlements/s1/confirm",
        status: 200,
        mock: ctrl.settlementsConfirm,
      },
      {
        method: "DELETE",
        path: "/api/settlements/s1",
        status: 200,
        mock: ctrl.settlementsRemove,
      },
      {
        method: "GET",
        path: "/api/billing-cycles",
        status: 200,
        mock: ctrl.billingCyclesList,
      },
      {
        method: "POST",
        path: "/api/billing-cycles/close",
        status: 200,
        mock: ctrl.billingCyclesClose,
      },
      {
        method: "GET",
        path: "/api/groups",
        status: 200,
        mock: ctrl.groupsList,
      },
      {
        method: "POST",
        path: "/api/groups",
        status: 201,
        mock: ctrl.groupsCreate,
      },
      {
        method: "GET",
        path: "/api/groups/g1",
        status: 200,
        mock: ctrl.groupsGetById,
      },
      {
        method: "PATCH",
        path: "/api/groups/g1",
        status: 200,
        mock: ctrl.groupsUpdate,
      },
      {
        method: "DELETE",
        path: "/api/groups/g1",
        status: 200,
        mock: ctrl.groupsRemove,
      },
      {
        method: "POST",
        path: "/api/groups/g1/archive",
        status: 200,
        mock: ctrl.groupsArchive,
      },
      {
        method: "POST",
        path: "/api/groups/g1/restore",
        status: 200,
        mock: ctrl.groupsRestore,
      },
      {
        method: "GET",
        path: "/api/groups/g1/settings",
        status: 200,
        mock: ctrl.groupSettingsGet,
      },
      {
        method: "PATCH",
        path: "/api/groups/g1/settings",
        status: 200,
        mock: ctrl.groupSettingsUpdate,
      },
      {
        method: "GET",
        path: "/api/groups/g1/balances",
        status: 200,
        mock: ctrl.groupBalancesList,
      },
      {
        method: "GET",
        path: "/api/groups/g1/debts",
        status: 200,
        mock: ctrl.groupDebtsList,
      },
      {
        method: "GET",
        path: "/api/groups/g1/cycle-summaries",
        status: 200,
        mock: ctrl.groupCycleSummariesList,
      },
      {
        method: "GET",
        path: "/api/group-balances",
        status: 200,
        mock: ctrl.groupBalancesListByUser,
      },
      {
        method: "GET",
        path: "/api/group-members",
        status: 200,
        mock: ctrl.groupMembersList,
      },
      {
        method: "POST",
        path: "/api/group-members",
        status: 201,
        mock: ctrl.groupMembersAdd,
      },
      {
        method: "PATCH",
        path: "/api/group-members/u1",
        status: 200,
        mock: ctrl.groupMembersUpdateRole,
      },
      {
        method: "DELETE",
        path: "/api/group-members/u1",
        status: 200,
        mock: ctrl.groupMembersRemove,
      },
      {
        method: "GET",
        path: "/api/group-invites",
        status: 200,
        mock: ctrl.groupInvitesList,
      },
      {
        method: "GET",
        path: "/api/group-invites/preview",
        status: 200,
        mock: ctrl.groupInvitesPreview,
      },
      {
        method: "POST",
        path: "/api/group-invites",
        status: 201,
        mock: ctrl.groupInvitesCreate,
      },
      {
        method: "DELETE",
        path: "/api/group-invites/inv1",
        status: 200,
        mock: ctrl.groupInvitesRevoke,
      },
      {
        method: "POST",
        path: "/api/group-invites/accept",
        status: 200,
        mock: ctrl.groupInvitesAccept,
      },
      {
        method: "GET",
        path: "/api/audit-logs",
        status: 200,
        mock: ctrl.auditLogsList,
      },
      {
        method: "GET",
        path: "/api/reminders",
        status: 200,
        mock: ctrl.remindersList,
      },
      {
        method: "POST",
        path: "/api/reminders",
        status: 201,
        mock: ctrl.remindersCreate,
      },
      {
        method: "POST",
        path: "/api/reminders/batch",
        status: 200,
        mock: ctrl.remindersSendBatch,
      },
      {
        method: "PATCH",
        path: "/api/reminders/rem1",
        status: 200,
        mock: ctrl.remindersUpdate,
      },
      {
        method: "DELETE",
        path: "/api/reminders/rem1",
        status: 200,
        mock: ctrl.remindersRemove,
      },
      {
        method: "GET",
        path: "/api/notifications",
        status: 200,
        mock: ctrl.notificationsList,
      },
      {
        method: "PATCH",
        path: "/api/notifications",
        status: 200,
        mock: ctrl.notificationsMarkRead,
      },
      {
        method: "GET",
        path: "/api/fx",
        status: 200,
        mock: ctrl.fxGetRate,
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
    }
  });

  it("handles missing authSession hooks, skips body read on GET/HEAD, and trims/validates raw headers", async () => {
    ctrl.healthGet.mockResolvedValue({ ok: true, status: "ok" });
    ctrl.fxGetRate.mockResolvedValue({ data: { rate: 1 } });
    ctrl.reportOutboxRunCron.mockResolvedValue({ data: { claimedCount: 0 } });
    ctrl.receiptsUpload.mockResolvedValue({ data: { path: "p-no-ct" } });

    // L66:7 — runWithRequestSessionCache not a function
    const sessionRecord = authSession as unknown as Record<string, unknown>;
    const origRunCache = sessionRecord.runWithRequestSessionCache;
    sessionRecord.runWithRequestSessionCache = undefined;
    try {
      const res = await app.request("/api/health");
      expect(res.status).toBe(200);
    } finally {
      sessionRecord.runWithRequestSessionCache = origRunCache;
    }

    // L100:7 — resolveRateLimitActorKey not a function
    const rlSpy = vi.spyOn(rateLimitModule, "checkRateLimit");
    const origResolveActor = sessionRecord.resolveRateLimitActorKey;
    sessionRecord.resolveRateLimitActorKey = undefined;
    try {
      rlSpy.mockClear();
      const res = await app.request("/api/fx?from=USD&to=EUR");
      expect(res.status).toBe(200);
      expect(rlSpy).toHaveBeenCalledWith(
        expect.objectContaining({ key: "api:ip:anonymous" }),
      );
    } finally {
      sessionRecord.resolveRateLimitActorKey = origResolveActor;
    }

    // L137-138 — GET and HEAD do not read JSON body even with application/json header
    const getReq = new Request("http://localhost:3000/api/fx?from=USD&to=EUR", {
      method: "GET",
      headers: { "content-type": "application/json" },
    });
    vi.spyOn(getReq, "text").mockResolvedValue("{bad");
    const getRes = await app.fetch(getReq);
    expect(getRes.status).toBe(200);

    const headReq = new Request("http://localhost:3000/api/fx?from=USD&to=EUR", {
      method: "HEAD",
      headers: { "content-type": "application/json" },
    });
    vi.spyOn(headReq, "text").mockResolvedValue("{bad");
    const headRes = await app.fetch(headReq);
    expect(headRes.status).toBe(200);

    // L68:49 & L68:25 — raw Authorization header with leading/trailing spaces & newline
    const cacheSpy = vi.spyOn(authSession, "runWithRequestSessionCache");
    const makeReqWithRawHeaders = (
      url: string,
      method: string,
      rawHeaders: Record<string, string>,
    ): Request => {
      const req = new Request(url, { method });
      const origGet = req.headers.get.bind(req.headers);
      vi.spyOn(req.headers, "get").mockImplementation((name: string) => {
        const lower = name.toLowerCase();
        if (lower in rawHeaders) return rawHeaders[lower];
        return origGet(name);
      });
      return req;
    };

    cacheSpy.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/health", "GET", {
        authorization: "   Bearer tok-raw-trim   ",
      }),
    );
    expect(cacheSpy).toHaveBeenCalledWith(expect.any(Function), "tok-raw-trim");

    cacheSpy.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/health", "GET", {
        authorization: "Bearer tok-line1\nextra",
      }),
    );
    expect(cacheSpy).toHaveBeenCalledWith(expect.any(Function), undefined);

    // L94:7 — raw x-real-ip with untrimmed whitespace
    rlSpy.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/fx", "GET", {
        "x-real-ip": "  198.51.100.99  ",
      }),
    );
    expect(rlSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: "api:ip:198.51.100.99" }),
    );

    // L457:23 & L457:47 — /api/cron/reports raw Authorization header edge cases
    ctrl.reportOutboxRunCron.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/cron/reports", "POST", {
        authorization: "  Bearer cron-trimmed  ",
      }),
    );
    expect(ctrl.reportOutboxRunCron).toHaveBeenLastCalledWith({
      bearerToken: "cron-trimmed",
    });

    ctrl.reportOutboxRunCron.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/cron/reports", "POST", {
        authorization: "prefix Bearer cron-ignored",
      }),
    );
    expect(ctrl.reportOutboxRunCron).toHaveBeenLastCalledWith({
      bearerToken: "",
    });

    ctrl.reportOutboxRunCron.mockClear();
    await app.fetch(
      makeReqWithRawHeaders("http://localhost:3000/api/cron/reports", "POST", {
        authorization: "Bearer cron-line1\nextra",
      }),
    );
    expect(ctrl.reportOutboxRunCron).toHaveBeenLastCalledWith({
      bearerToken: "",
    });

    // L424 — POST /api/receipts with no content-type header
    const noCtReceipt = await app.request("/api/receipts", { method: "POST" });
    expect(noCtReceipt.status).toBe(201);
  });
});
