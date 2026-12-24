import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import * as Sentry from "@sentry/nextjs";
import { accountController } from "@/controllers/account.controller";
import { aiHelperController } from "@/controllers/ai-helper.controller";
import { aiReportsController } from "@/controllers/ai-reports.controller";
import { aiReportsQuickController } from "@/controllers/ai-reports-quick.controller";
import { auditLogsController } from "@/controllers/audit-logs.controller";
import { authController } from "@/controllers/auth.controller";
import { billingCyclesController } from "@/controllers/billing-cycles.controller";
import { expenseAdjustmentsController } from "@/controllers/expense-adjustments.controller";
import { expenseReportsController } from "@/controllers/expense-reports.controller";
import { expenseRevisionsController } from "@/controllers/expense-revisions.controller";
import { expensesController } from "@/controllers/expenses.controller";
import { fxController } from "@/controllers/fx.controller";
import { groupBalancesController } from "@/controllers/group-balances.controller";
import { groupCycleSummariesController } from "@/controllers/group-cycle-summaries.controller";
import { groupDebtsController } from "@/controllers/group-debts.controller";
import { groupInvitesController } from "@/controllers/group-invites.controller";
import { groupMembersController } from "@/controllers/group-members.controller";
import { groupSettingsController } from "@/controllers/group-settings.controller";
import { groupsController } from "@/controllers/groups.controller";
import { healthController } from "@/controllers/health.controller";
import { notificationsController } from "@/controllers/notifications.controller";
import { realtimeController } from "@/controllers/realtime.controller";
import { receiptsController } from "@/controllers/receipts.controller";
import { remindersController } from "@/controllers/reminders.controller";
import { reportOutboxController } from "@/controllers/report-outbox.controller";
import { reportTemplatesController } from "@/controllers/report-templates.controller";
import { reportsController } from "@/controllers/reports.controller";
import { securitySessionsController } from "@/controllers/security-sessions.controller";
import { settlementHandlesController } from "@/controllers/settlement-handles.controller";
import { settlementsController } from "@/controllers/settlements.controller";
import { shellController } from "@/controllers/shell.controller";
import { userSettingsController } from "@/controllers/user-settings.controller";
import type { ApiErrorResponse } from "@/dto/common";
import type { DispatchContext } from "@/lib/api/dispatch";
import { RateLimitExceededError, ValidationDomainError } from "@/lib/errors";
import { mapDomainErrorToHttp } from "@/lib/errors/http";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  DEFAULT_AUTH_REDIRECT,
  sanitizeRedirectPath,
} from "@/lib/auth/redirects";
import { authSession } from "@/lib/auth/session";

export const maxDuration = 60;

export const app = new Hono().basePath("/api");

app.notFound((c) => {
  const body: ApiErrorResponse = { error: "Not found", code: "NOT_FOUND" };
  return c.json(body, 404);
});

app.onError((err, c) => {
  const mapped = mapDomainErrorToHttp(err);
  if (mapped.status >= 500) {
    Sentry.captureException(err);
  }
  if (mapped.headers) {
    for (const [key, value] of Object.entries(mapped.headers)) {
      c.header(key, value);
    }
  }
  const body: ApiErrorResponse = {
    error: mapped.message,
    code: mapped.code,
    ...(mapped.details !== undefined ? { details: mapped.details } : {}),
  };
  return c.json(body, mapped.status as ContentfulStatusCode);
});

app.use("*", async (c, next) => {
  if (typeof authSession.runWithRequestSessionCache === "function") {
    const authHeader = c.req.header("authorization") ?? "";
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    const bearerToken = bearerMatch ? bearerMatch[1].trim() : undefined;
    return authSession.runWithRequestSessionCache(() => next(), bearerToken);
  }
  return next();
});

const RATE_LIMIT_EXEMPT_PATHS = new Set<string>([
  "/api/health",
  "/api/ready",
  "/api/ai-helper/status",
  "/api/ai/reports/status",
]);

const READ_ONLY_METHODS = new Set<string>(["GET", "HEAD", "OPTIONS"]);

function rateLimit(
  bucket: string,
  limit: number,
  windowSeconds: number,
  options?: { readOnlyLimit?: number; skipReadOnly?: boolean },
): (c: Context, next: () => Promise<void>) => Promise<void> {
  return async (c: Context, next: () => Promise<void>): Promise<void> => {
    const path = c.req.path;
    const method = c.req.method.toUpperCase();
    const isReadOnly = READ_ONLY_METHODS.has(method);
    if (
      bucket === "api" &&
      (RATE_LIMIT_EXEMPT_PATHS.has(path) || path.startsWith("/api/cron/"))
    ) {
      await next();
      return;
    }
    if (options?.skipReadOnly && isReadOnly) {
      await next();
      return;
    }

    const fallbackIp =
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
      c.req.header("x-real-ip")?.trim() ||
      "anonymous";
    const isAnonymousBucket =
      path === "/api/settings/sessions" || path.startsWith("/api/auth/");
    const actorKey =
      !isAnonymousBucket &&
      typeof authSession.resolveRateLimitActorKey === "function"
        ? await authSession.resolveRateLimitActorKey()
        : "anonymous";
    const resolvedKey =
      actorKey !== "anonymous" ? actorKey : `ip:${fallbackIp}`;

    const isReadOnlyGlobalBucket = bucket === "api" && isReadOnly;
    const effectiveBucket = isReadOnlyGlobalBucket ? "api-read" : bucket;
    const effectiveLimit =
      isReadOnly && options?.readOnlyLimit !== undefined
        ? options.readOnlyLimit
        : limit;
    const result = await checkRateLimit({
      key: `${effectiveBucket}:${resolvedKey}`,
      limit: effectiveLimit,
      windowSeconds,
      backend: isReadOnlyGlobalBucket ? "memory" : "supabase",
    });
    if (result.degraded && process.env.NODE_ENV !== "production") {
      c.header("X-RateLimit-Backend", "memory-degraded");
    }
    if (!result.allowed) {
      throw new RateLimitExceededError({
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }
    await next();
  };
}

app.use("*", rateLimit("api", 120, 60, { readOnlyLimit: 600 }));
app.use("/auth/*", rateLimit("auth", 20, 60));
app.use("/fx", rateLimit("fx", 60, 60));
app.use("/reminders", rateLimit("reminders", 30, 60));
app.use("/reminders/*", rateLimit("reminders", 30, 60));
app.use("/receipts", rateLimit("receipts", 30, 60));
app.use("/account", rateLimit("account", 10, 60));
app.use(
  "/group-invites",
  rateLimit("invites", 30, 60, { skipReadOnly: true }),
);
app.use("/group-invites/*", rateLimit("invites", 30, 60));
app.use("/ai/reports/builder", rateLimit("ai-reports-daily", 100, 86400));
app.use("/ai/reports/builder", rateLimit("ai-reports-hourly", 20, 3600));
app.use("/ai/reports/quick-chat", rateLimit("ai-reports-daily", 100, 86400));
app.use("/ai/reports/quick-chat", rateLimit("ai-reports-hourly", 20, 3600));
app.use("/ai-helper/chat", rateLimit("ai_helper_hourly", 40, 3600));
app.use("/ai-helper/chat", rateLimit("ai_helper_daily", 200, 86400));

async function parseJsonBody(c: Context): Promise<Record<string, unknown>> {
  const method = c.req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return {};
  const contentType = c.req.header("content-type") ?? "";
  if (!contentType.includes("application/json")) return {};
  const rawText = await c.req.text();
  if (!rawText.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new ValidationDomainError({
      cause: err instanceof Error ? err.message : "INVALID_JSON",
    });
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
  return {};
}

async function extractRawInput(c: Context): Promise<Record<string, unknown>> {
  const params = c.req.param();
  const query = c.req.query();
  const body = await parseJsonBody(c);
  return { ...query, ...body, ...params };
}

function extractDeviceMeta(c: Context): {
  userAgent: string | null;
  ipAddress: string | null;
  location: string | null;
} {
  return {
    userAgent: c.req.header("user-agent") ?? null,
    ipAddress:
      c.req.header("x-forwarded-for") || c.req.header("x-real-ip") || null,
    location:
      c.req.header("x-vercel-ip-city") || c.req.header("cf-ipcity") || null,
  };
}

function dispatch<T>(
  controllerFn: (rawInput: unknown, context?: DispatchContext) => Promise<T>,
  successStatus: ContentfulStatusCode = 200,
): (c: Context) => Promise<Response> {
  return async (c: Context): Promise<Response> => {
    const rawInput = await extractRawInput(c);
    const result = await controllerFn(rawInput, { signal: c.req.raw.signal });
    return c.json(result, successStatus);
  };
}

function dispatchWithOrigin<T>(
  controllerFn: (rawInput: unknown) => Promise<T>,
  successStatus: ContentfulStatusCode = 200,
): (c: Context) => Promise<Response> {
  return async (c: Context): Promise<Response> => {
    const rawInput = await extractRawInput(c);
    const result = await controllerFn({
      ...rawInput,
      origin: new URL(c.req.url).origin,
    });
    return c.json(result, successStatus);
  };
}

function dispatchWithDeviceMeta<T>(
  controllerFn: (rawInput: unknown) => Promise<T>,
  includeInput = false,
): (c: Context) => Promise<Response> {
  return async (c: Context): Promise<Response> => {
    const rawInput = includeInput ? await extractRawInput(c) : {};
    const result = await controllerFn({ ...rawInput, ...extractDeviceMeta(c) });
    return c.json(result, 200);
  };
}

app.get("/health", async (c) => {
  c.header("Cache-Control", "no-store");
  const result = await healthController.get();
  return c.json(result, 200);
});

app.get("/ready", async (c) => {
  c.header("Cache-Control", "no-store");
  const result = await healthController.getReady();
  return c.json(result, result.ok ? 200 : 503);
});

app.get("/dev/demo-login", async (c) => {
  const rawInput = await extractRawInput(c);
  const origin = new URL(c.req.url).origin;
  const result = await authController.devDemoLogin({
    ...rawInput,
    origin,
  });
  const parsed = new URL(result.redirectUrl, origin);
  const safePath = sanitizeRedirectPath(
    `${parsed.pathname}${parsed.search}${parsed.hash}`,
    DEFAULT_AUTH_REDIRECT,
  );
  return c.newResponse(null, 302, {
    Location: new URL(safePath, origin).toString(),
  });
});

app.post("/auth/magic-link", dispatchWithOrigin(authController.sendMagicLink));
app.post(
  "/auth/oauth/google",
  dispatchWithOrigin(authController.initiateGoogleOAuth),
);
app.get("/auth/callback", dispatchWithOrigin(authController.handleCallback));
app.post("/auth/sign-out", dispatchWithOrigin(authController.signOut));
app.get("/auth/passkey", dispatch(authController.handlePasskeyProxy));
app.post("/auth/passkey", dispatch(authController.handlePasskeyProxy));
app.post("/auth/passkey/:action", dispatch(authController.handlePasskeyProxy));

app.get("/shell", dispatch(shellController.getContext));
app.delete("/account", dispatch(accountController.remove));

app.get(
  "/settings/user",
  dispatch(() => userSettingsController.get()),
);
app.patch("/settings/user", dispatch(userSettingsController.update));
app.get(
  "/settings/handles",
  dispatch(() => settlementHandlesController.list()),
);
app.post(
  "/settings/handles",
  dispatch(settlementHandlesController.create, 201),
);
app.patch(
  "/settings/handles/:handleId",
  dispatch(settlementHandlesController.update),
);
app.delete(
  "/settings/handles/:handleId",
  dispatch(settlementHandlesController.remove),
);
app.post(
  "/settings/handles/:handleId/default",
  dispatch(settlementHandlesController.setDefault),
);
app.get(
  "/settings/sessions",
  dispatchWithDeviceMeta(securitySessionsController.list),
);
app.post(
  "/settings/sessions/revoke",
  dispatchWithDeviceMeta(securitySessionsController.revoke, true),
);
app.post(
  "/settings/sessions/revoke-others",
  dispatchWithDeviceMeta(securitySessionsController.revokeOthers),
);

app.get("/expenses", dispatch(expensesController.list));
app.get("/expenses/report", dispatch(expenseReportsController.list));
app.post("/expenses", dispatch(expensesController.create, 201));
app.patch("/expenses/:expenseId", dispatch(expensesController.update));
app.delete("/expenses/:expenseId", dispatch(expensesController.remove));
app.get(
  "/expenses/:expenseId/revisions",
  dispatch(expenseRevisionsController.list),
);
app.get(
  "/expenses/:expenseId/adjustments",
  dispatch(expenseAdjustmentsController.list),
);
app.post(
  "/expenses/:expenseId/adjustments",
  dispatch(expenseAdjustmentsController.create, 201),
);

app.post("/reports/preview", dispatch(reportsController.preview));
app.post("/reports/execute", dispatch(reportsController.executeUnsaved));

app.get("/ai/reports/status", async (c) => {
  c.header("Cache-Control", "no-store");
  const result = await aiReportsQuickController.status();
  return c.json(result, 200);
});
app.post("/ai/reports/builder", dispatch(aiReportsController.createChatTurn));
app.post(
  "/ai/reports/preview",
  dispatch(aiReportsController.createLivePreview),
);
app.post(
  "/ai/reports/quick-chat",
  dispatch(aiReportsQuickController.quickChat),
);

app.get("/report-templates", dispatch(reportTemplatesController.list));
app.get(
  "/report-templates/:templateId",
  dispatch(reportTemplatesController.get),
);
app.post("/report-templates", dispatch(reportTemplatesController.create, 201));
app.patch(
  "/report-templates/:templateId",
  dispatch(reportTemplatesController.update),
);
app.post(
  "/report-templates/:templateId/duplicate",
  dispatch(reportTemplatesController.duplicate, 201),
);
app.delete(
  "/report-templates/:templateId",
  dispatch(reportTemplatesController.remove),
);

app.get("/settlements", dispatch(settlementsController.list));
app.post("/settlements", dispatch(settlementsController.create, 201));
app.post(
  "/settlements/:settlementId/confirm",
  dispatch(settlementsController.confirm),
);
app.delete(
  "/settlements/:settlementId",
  dispatch(settlementsController.remove),
);

app.get("/billing-cycles", dispatch(billingCyclesController.list));
app.post("/billing-cycles/close", dispatch(billingCyclesController.close));

app.get("/groups", dispatch(groupsController.list));
app.post("/groups", dispatch(groupsController.create, 201));
app.get("/groups/:groupId", dispatch(groupsController.getById));
app.patch("/groups/:groupId", dispatch(groupsController.update));
app.delete("/groups/:groupId", dispatch(groupsController.remove));
app.post("/groups/:groupId/archive", dispatch(groupsController.archive));
app.post("/groups/:groupId/restore", dispatch(groupsController.restore));
app.get("/groups/:groupId/settings", dispatch(groupSettingsController.get));
app.patch(
  "/groups/:groupId/settings",
  dispatch(groupSettingsController.update),
);
app.get("/groups/:groupId/members", dispatch(groupMembersController.list));
app.get("/groups/:groupId/balances", dispatch(groupBalancesController.list));
app.get("/groups/:groupId/debts", dispatch(groupDebtsController.list));
app.get(
  "/groups/:groupId/cycle-summaries",
  dispatch(groupCycleSummariesController.list),
);

app.get(
  "/group-balances",
  dispatch(() => groupBalancesController.listByUser()),
);
app.get(
  "/group-balances/active",
  dispatch(() => groupBalancesController.list()),
);
app.get(
  "/group-debts",
  dispatch(() => groupDebtsController.list()),
);
app.get("/group-cycle-summaries", dispatch(groupCycleSummariesController.list));

app.get("/group-members", dispatch(groupMembersController.list));
app.post("/group-members", dispatch(groupMembersController.add, 201));
app.patch(
  "/group-members/:userId",
  dispatch(groupMembersController.updateRole),
);
app.put("/group-members/shares", dispatch(groupMembersController.updateShares));
app.delete("/group-members/:userId", dispatch(groupMembersController.remove));

app.get("/group-invites", dispatch(groupInvitesController.list));
app.get("/group-invites/preview", dispatch(groupInvitesController.preview));
app.post("/group-invites", dispatch(groupInvitesController.create, 201));
app.delete("/group-invites/:inviteId", dispatch(groupInvitesController.revoke));
app.post("/group-invites/accept", dispatch(groupInvitesController.accept));

app.get("/audit-logs", dispatch(auditLogsController.list));
app.get("/reminders", dispatch(remindersController.list));
app.post("/reminders", dispatch(remindersController.create, 201));
app.post("/reminders/batch", dispatch(remindersController.sendBatch));
app.patch("/reminders/:reminderId", dispatch(remindersController.update));
app.delete("/reminders/:reminderId", dispatch(remindersController.remove));

app.get("/notifications", dispatch(notificationsController.list));
app.patch("/notifications", dispatch(notificationsController.markRead));
app.get("/realtime/events", async (c) => {
  const stream = await realtimeController.openStream(
    c.req.query(),
    c.req.raw.signal,
  );
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
});

app.get("/receipts", async (c) => {
  const query = c.req.query();
  const result = await receiptsController.getSignedUrl(query);
  if (query.format === "redirect") {
    const signedUrl = result.data.signedUrl;
    const parsedSignedUrl = new URL(signedUrl, new URL(c.req.url).origin);
    if (
      parsedSignedUrl.protocol !== "https:" &&
      parsedSignedUrl.protocol !== "http:"
    ) {
      throw new ValidationDomainError({
        message: "Invalid receipt redirect URL.",
      });
    }
    return c.newResponse(null, 302, { Location: signedUrl });
  }
  return c.json(result, 200);
});

app.post("/receipts", async (c) => {
  const contentType = c.req.header("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const formData = await c.req.formData();
    const fileEntry = formData.get("file");
    const groupIdEntry = formData.get("groupId");
    const file = fileEntry instanceof File ? fileEntry : null;
    const fileBytes = file
      ? new Uint8Array(await file.arrayBuffer())
      : undefined;
    const result = await receiptsController.upload(
      {
        groupId:
          typeof groupIdEntry === "string" && groupIdEntry.trim().length > 0
            ? groupIdEntry.trim()
            : undefined,
        fileName: file?.name ?? "",
        mimeType: file?.type || "application/octet-stream",
        sizeBytes: file?.size ?? 0,
      },
      fileBytes,
    );
    return c.json(result, 201);
  }
  const rawInput = await extractRawInput(c);
  return c.json(await receiptsController.upload(rawInput), 201);
});

app.get("/fx", dispatch(fxController.getRate));
app.get("/ai-helper/status", async (c) => {
  c.header("Cache-Control", "no-store");
  const result = await aiHelperController.status();
  return c.json(result, 200);
});
app.post("/ai-helper/chat", dispatch(aiHelperController.chat));

app.post("/cron/reports", async (c) => {
  const rawInput = await extractRawInput(c);
  const authHeader = c.req.header("authorization") ?? "";
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const bearerToken = bearerMatch ? bearerMatch[1].trim() : "";
  const result = await reportOutboxController.runCron({
    ...rawInput,
    bearerToken,
  });
  return c.json(result, 200);
});

export async function GET(request: Request): Promise<Response> {
  return app.fetch(request);
}
export async function POST(request: Request): Promise<Response> {
  return app.fetch(request);
}
export async function PATCH(request: Request): Promise<Response> {
  return app.fetch(request);
}
export async function PUT(request: Request): Promise<Response> {
  return app.fetch(request);
}
export async function DELETE(request: Request): Promise<Response> {
  return app.fetch(request);
}
export async function OPTIONS(request: Request): Promise<Response> {
  return app.fetch(request);
}
