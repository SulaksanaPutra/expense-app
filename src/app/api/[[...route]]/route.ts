import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { deleteAccountController } from "@/controllers/account.controller";
import { listGroupAuditLogsController } from "@/controllers/audit-logs.controller";
import {
  devDemoLoginController,
  handlePasskeyProxyController,
  initiateGoogleOAuthController,
  sendMagicLinkController,
} from "@/controllers/auth.controller";
import { closeBillingCycleController } from "@/controllers/billing-cycles.controller";
import { runCycleResetCronController } from "@/controllers/cron.controller";
import { getDashboardController } from "@/controllers/dashboard.controller";
import {
  createExpenseController,
  deleteExpenseController,
  getExpensesReportController,
  listExpensesController,
  updateExpenseController,
} from "@/controllers/expenses.controller";
import { getFxRateController } from "@/controllers/fx.controller";
import {
  joinGroupController,
  regenerateGroupInviteController,
  sendGroupInviteController,
} from "@/controllers/group-invites.controller";
import {
  claimGroupGuestController,
  createGroupGuestController,
  leaveGroupController,
  removeGroupMemberController,
} from "@/controllers/group-members.controller";
import {
  archiveGroupController,
  createGroupController,
  deleteGroupController,
  getGroupController,
  listGroupsController,
  restoreGroupController,
  updateGroupController,
  updateGroupRatiosController,
} from "@/controllers/groups.controller";
import {
  getHealthController,
  getReadyController,
} from "@/controllers/health.controller";
import {
  listNotificationsController,
  markNotificationsReadController,
} from "@/controllers/notifications.controller";
import { pollRealtimeEventsController } from "@/controllers/realtime.controller";
import {
  getReceiptSignedUrlController,
  uploadReceiptController,
} from "@/controllers/receipts.controller";
import {
  listRemindersController,
  sendBatchRemindersController,
  sendReminderController,
} from "@/controllers/reminders.controller";
import { searchWorkspaceController } from "@/controllers/search.controller";
import {
  createSettlementHandleController,
  deletePasskeyController,
  deleteSettlementHandleController,
  getSecuritySessionsController,
  getSettingsController,
  getSettingsReportController,
  listPasskeysController,
  listSettlementHandlesController,
  revokeSessionsController,
  updateSettingsController,
  updateSettlementHandleController,
} from "@/controllers/settings.controller";
import {
  confirmSettlementController,
  createSettlementController,
  deleteSettlementController,
  listSettlementsController,
} from "@/controllers/settlements.controller";
import type { ApiErrorResponse } from "@/dto/common";
import { RateLimitError, isAppError } from "@/lib/errors";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  resolveRateLimitActorKey,
  runWithRequestSessionCache,
} from "@/services/session.service";

export const app = new Hono().basePath("/api");

app.notFound((c) => {
  const errorBody: ApiErrorResponse = {
    error: "Not found",
    code: "NOT_FOUND",
  };
  return c.json(errorBody, 404);
});

app.onError((err, c) => {
  if (isAppError(err)) {
    if (err.headers) {
      for (const [key, value] of Object.entries(err.headers)) {
        c.header(key, value);
      }
    }
    const errorBody: ApiErrorResponse = {
      error: err.message,
      code: err.code,
      ...(err.details !== undefined ? { details: err.details } : {}),
    };
    return c.json(errorBody, err.status as ContentfulStatusCode);
  }

  const message =
    err instanceof Error && err.message
      ? err.message
      : "An unexpected error occurred.";

  const errorBody: ApiErrorResponse = {
    error: message,
    code: "INTERNAL_ERROR",
  };
  return c.json(errorBody, 500);
});

app.use("*", async (_c, next) => {
  if (typeof runWithRequestSessionCache === "function") {
    return runWithRequestSessionCache(() => next());
  }
  return next();
});

const RATE_LIMIT_EXEMPT_PATHS = new Set<string>([
  "/api/health",
  "/api/ready",
]);

app.use("*", async (c, next) => {
  const path = c.req.path;
  if (
    RATE_LIMIT_EXEMPT_PATHS.has(path) ||
    path.startsWith("/api/cron/") ||
    path.startsWith("/api/realtime/")
  ) {
    await next();
    return;
  }

  const fallbackIp =
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    c.req.header("x-real-ip")?.trim() ||
    "anonymous";
  const actorKey =
    path === "/api/settings/sessions"
      ? "anonymous"
      : typeof resolveRateLimitActorKey === "function"
        ? await resolveRateLimitActorKey()
        : "anonymous";
  const resolvedKey =
    actorKey !== "anonymous" ? actorKey : `ip:${fallbackIp}`;

  const result = await checkRateLimit({
    key: `api:${resolvedKey}`,
    limit: 120,
    windowSeconds: 60,
  });

  if (!result.allowed) {
    throw new RateLimitError(
      "Too many requests. Please try again shortly.",
      result.retryAfterSeconds,
    );
  }

  await next();
});

async function parseJsonBody(c: Context): Promise<Record<string, unknown>> {
  const method = c.req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return {};
  }
  const contentType = c.req.header("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return {};
  }
  try {
    const parsed: unknown = await c.req.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

async function extractRawInput(c: Context): Promise<Record<string, unknown>> {
  const params = c.req.param();
  const query = c.req.query();
  const body = await parseJsonBody(c);
  return {
    ...params,
    ...query,
    ...body,
  };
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
  controllerFn: (rawInput: unknown) => Promise<T>,
  successStatus: ContentfulStatusCode = 200,
) {
  return async (c: Context): Promise<Response> => {
    const rawInput = await extractRawInput(c);
    const result = await controllerFn(rawInput);
    return c.json(result, successStatus);
  };
}

// Health & Dev
app.get("/health", async (c) => {
  c.header("Cache-Control", "no-store");
  const result = await getHealthController();
  return c.json(result, 200);
});

app.get("/ready", async (c) => {
  c.header("Cache-Control", "no-store");
  const { httpStatus, ...readyBody } = await getReadyController();
  return c.json(readyBody, httpStatus as ContentfulStatusCode);
});

app.get("/dev/demo-login", async () => {
  return devDemoLoginController();
});

// Expenses
app.get("/expenses", dispatch(listExpensesController));
app.get("/expenses/report", dispatch(getExpensesReportController));
app.post("/expenses", dispatch(createExpenseController, 201));
app.patch("/expenses/:expenseId", dispatch(updateExpenseController));
app.delete("/expenses/:expenseId", dispatch(deleteExpenseController));

// Settlements
app.get("/settlements", dispatch(listSettlementsController));
app.post("/settlements", dispatch(createSettlementController, 201));
app.patch("/settlements/:settlementId", dispatch(confirmSettlementController));
app.delete("/settlements/:settlementId", dispatch(deleteSettlementController));

// Billing Cycles & Dashboard
app.post("/billing-cycles/close", dispatch(closeBillingCycleController));
app.get("/dashboard", dispatch(getDashboardController));

// Groups
app.get("/groups", dispatch(listGroupsController));
app.post("/groups", dispatch(createGroupController, 201));
app.get("/groups/:groupId", dispatch(getGroupController));
app.patch("/groups/:groupId", dispatch(updateGroupController));
app.delete("/groups/:groupId", dispatch(deleteGroupController));
app.post("/groups/:groupId/archive", dispatch(archiveGroupController));
app.post("/groups/:groupId/restore", dispatch(restoreGroupController));
app.post("/groups/:groupId/leave", dispatch(leaveGroupController));
app.patch("/groups/:groupId/ratios", dispatch(updateGroupRatiosController));

// Group Members
app.patch("/group-members/:userId", async (c) => {
  const rawInput = await extractRawInput(c);
  const result = await claimGroupGuestController({
    ...rawInput,
    guestUserId: c.req.param("userId"),
  });
  return c.json(result, 200);
});

app.delete("/group-members/:userId", async (c) => {
  const rawInput = await extractRawInput(c);
  const result = await removeGroupMemberController({
    ...rawInput,
    targetUserId: c.req.param("userId"),
  });
  return c.json(result, 200);
});

app.post("/group-members/guests", dispatch(createGroupGuestController, 201));
app.post("/group-members/guests/claim", dispatch(claimGroupGuestController));

// Group Invites
app.post("/group-invites", dispatch(sendGroupInviteController, 201));
app.post(
  "/group-invites/regenerate",
  dispatch(regenerateGroupInviteController),
);
app.post("/group-invites/join", dispatch(joinGroupController));

// Audit Logs & Reminders
app.get("/audit-logs", dispatch(listGroupAuditLogsController));
app.get("/reminders", dispatch(listRemindersController));
app.post("/reminders", async (c) => {
  const rawInput = await extractRawInput(c);
  const result =
    "targets" in rawInput
      ? await sendBatchRemindersController(rawInput)
      : await sendReminderController(rawInput);
  return c.json(result, 200);
});

// Settings
app.get("/settings", dispatch(getSettingsController));
app.patch("/settings", dispatch(updateSettingsController));
app.get("/settings/report", dispatch(getSettingsReportController));
app.get(
  "/settings/settlement-handles",
  dispatch(listSettlementHandlesController),
);
app.post(
  "/settings/settlement-handles",
  dispatch(createSettlementHandleController, 201),
);
app.patch(
  "/settings/settlement-handles/:handleId",
  dispatch(updateSettlementHandleController),
);
app.delete(
  "/settings/settlement-handles/:handleId",
  dispatch(deleteSettlementHandleController),
);

app.get("/settings/sessions", async (c) => {
  const result = await getSecuritySessionsController(extractDeviceMeta(c));
  return c.json(result, 200);
});

app.delete("/settings/sessions", async (c) => {
  const rawInput = await extractRawInput(c);
  const result = await revokeSessionsController({
    ...rawInput,
    ...extractDeviceMeta(c),
  });
  return c.json(result, 200);
});

app.get("/settings/passkeys", dispatch(listPasskeysController));
app.post("/settings/passkeys", dispatch(handlePasskeyProxyController));
app.delete("/settings/passkeys", dispatch(deletePasskeyController));

// Notifications
app.get("/notifications", dispatch(listNotificationsController));
app.patch("/notifications", dispatch(markNotificationsReadController));

// Receipts
app.get("/receipts", async (c) => {
  const query = c.req.query();
  const result = await getReceiptSignedUrlController(query);
  if (query.format === "redirect") {
    return c.redirect(result.data.signedUrl, 302);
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

    const result = await uploadReceiptController(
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
  const result = await uploadReceiptController(rawInput);
  return c.json(result, 201);
});

// Account
app.delete("/account", async (c) => {
  const rawInput = await extractRawInput(c);
  const result = await deleteAccountController(rawInput);
  return c.json(result, 200);
});

// Auth
app.post("/auth/magic-link", async (c) => {
  const rawInput = await extractRawInput(c);
  const result = await sendMagicLinkController({
    ...rawInput,
    origin: new URL(c.req.url).origin,
  });
  return c.json(result, 200);
});

app.post("/auth/oauth/google", async (c) => {
  const rawInput = await extractRawInput(c);
  const result = await initiateGoogleOAuthController({
    ...rawInput,
    origin: new URL(c.req.url).origin,
  });
  return c.json(result, 200);
});

app.get("/auth/passkey", dispatch(handlePasskeyProxyController));
app.post("/auth/passkey", dispatch(handlePasskeyProxyController));
app.post("/auth/passkey/:action", dispatch(handlePasskeyProxyController));

// Search & FX
app.get("/search", dispatch(searchWorkspaceController));
app.get("/fx", dispatch(getFxRateController));

// Realtime
app.get("/realtime/events", async (c) => {
  const query = c.req.query();
  const wantsStream =
    query.stream === "true" ||
    (c.req.header("accept") ?? "").includes("text/event-stream");

  const payload = await pollRealtimeEventsController({
    groupId: query.groupId,
    since: query.since ?? null,
  });

  if (wantsStream) {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: "ledger_update",
        data: JSON.stringify(payload.data),
      });
    });
  }

  c.header("Cache-Control", "no-store");
  return c.json(payload, 200);
});

// Cron
app.post("/cron/cycle-reset", async (c) => {
  const rawInput = await extractRawInput(c);
  const authHeader = c.req.header("authorization") ?? "";
  const bearerToken = authHeader.replace(/^Bearer\s+/i, "").trim() || undefined;
  const result = await runCycleResetCronController({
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
