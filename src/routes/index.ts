import { OpenAPIHono } from "@hono/zod-openapi";
import { accountRoutes } from "./account.routes";
import { auditLogsRoutes } from "./audit-logs.routes";
import { authRoutes } from "./auth.routes";
import { billingCyclesRoutes } from "./billing-cycles.routes";
import { cronRoutes } from "./cron.routes";
import { dashboardRoutes } from "./dashboard.routes";
import { expensesRoutes } from "./expenses.routes";
import { fxRoutes } from "./fx.routes";
import { groupInvitesRoutes } from "./group-invites.routes";
import { groupMembersRoutes } from "./group-members.routes";
import { groupsRoutes } from "./groups.routes";
import { healthRoutes } from "./health.routes";
import {
  formatApiErrorResponse,
  jsonError,
  zodValidationDefaultHook,
} from "./middleware";
import { notificationsRoutes } from "./notifications.routes";
import { realtimeRoutes } from "./realtime.routes";
import { receiptsRoutes } from "./receipts.routes";
import { remindersRoutes } from "./reminders.routes";
import { searchRoutes } from "./search.routes";
import { settingsRoutes } from "./settings.routes";
import { settlementsRoutes } from "./settlements.routes";

export const app = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
}).basePath("/api");

app.onError((err, c) => formatApiErrorResponse(c, err));

app.notFound((c) =>
  jsonError(c, "Route not found.", 404, { code: "NOT_FOUND" }),
);

app.route("/", healthRoutes);
app.route("/", expensesRoutes);
app.route("/", settlementsRoutes);
app.route("/", billingCyclesRoutes);
app.route("/", dashboardRoutes);
app.route("/", groupsRoutes);
app.route("/", groupMembersRoutes);
app.route("/", groupInvitesRoutes);
app.route("/", auditLogsRoutes);
app.route("/", remindersRoutes);
app.route("/", settingsRoutes);
app.route("/", notificationsRoutes);
app.route("/", receiptsRoutes);
app.route("/", accountRoutes);
app.route("/", authRoutes);
app.route("/", searchRoutes);
app.route("/", fxRoutes);
app.route("/", realtimeRoutes);
app.route("/", cronRoutes);

export function getOpenApiSpec(
  targetApp: OpenAPIHono = app,
): ReturnType<OpenAPIHono["getOpenAPIDocument"]> {
  return targetApp.getOpenAPIDocument({
    openapi: "3.1.0",
    info: {
      title: "LedgerSplit API",
      version: "2.0.0",
      description: "LedgerSplit BFF OpenAPI 3.1.0 specification.",
    },
  });
}

export type AppType = typeof app;
