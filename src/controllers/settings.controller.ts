import { z } from "zod";
import type { ExpenseResource } from "@/dto/expenses";
import type {
  CreateSettlementHandleResponse,
  DeletePasskeyResponse,
  DeleteSettlementHandleResponse,
  GetSecuritySessionsResponse,
  GetSettingsResponse,
  ListPasskeysResponse,
  ListSettlementHandlesResponse,
  RevokeSessionsResponse,
  SettingsNotificationPrefsResource,
  SettingsReportResponse,
  SettlementHandleResource,
  UpdateSettingsResponse,
  UpdateSettlementHandleResponse,
  UserProfileResource,
} from "@/dto/settings";
import { ValidationError } from "@/lib/errors";
import {
  type RequestDeviceMeta,
  SETTINGS_REPORT_MAX_ROWS,
  createSettlementHandle,
  deletePasskey,
  deleteSettlementHandle,
  getSecuritySessions,
  getSettings,
  getSettingsReport,
  listPasskeys,
  listSettlementHandles,
  revokeSessions,
  updateSettings,
  updateSettlementHandle,
} from "@/services/settings.service";
import type { Expense, SettlementHandle, User } from "@/types";

export type { RequestDeviceMeta };

const providerSchema = z.enum([
  "VENMO",
  "ZELLE",
  "CASH_APP",
  "PAYPAL",
  "WISE",
  "REVOLUT",
  "BANK_TRANSFER",
  "CUSTOM",
]);

const getSettingsSchema = z
  .object({
    includeHandles: z
      .union([
        z.boolean(),
        z.enum(["true", "false"]).transform((v) => v !== "false"),
      ])
      .optional(),
  })
  .optional()
  .default({});

const updateSettingsSchema = z.object({
  fullName: z.string().min(2).max(100).optional(),
  phoneNumber: z.string().max(32).nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
  timezone: z.string().max(80).optional(),
  displayCurrency: z.string().min(3).max(3).optional(),
  personalShareCapCents: z.number().int().min(0).nullable().optional(),
  autoIncludeInExpenses: z.boolean().optional(),
  notificationPrefs: z
    .object({
      newExpenseAdded: z.boolean().optional(),
      settlementRecorded: z.boolean().optional(),
      cycleCloseReminder: z.boolean().optional(),
      monthlySummaryDigest: z.boolean().optional(),
    })
    .optional(),
});

const createHandleSchema = z.object({
  provider: providerSchema,
  handle: z.string().min(1).max(120),
  displayNote: z.string().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
});

const updateHandleSchema = z.object({
  handleId: z.string().uuid(),
  provider: providerSchema.optional(),
  handle: z.string().min(1).max(120).optional(),
  displayNote: z.string().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
});

const deleteHandleSchema = z.object({
  handleId: z.string().uuid(),
});

const deviceMetaSchema = z
  .object({
    userAgent: z.string().nullable().optional(),
    ipAddress: z.string().nullable().optional(),
    location: z.string().nullable().optional(),
  })
  .optional()
  .default({});

const revokeSessionsSchema = z.object({
  scope: z.enum(["others", "local"]).optional(),
  sessionId: z.string().optional(),
  userAgent: z.string().nullable().optional(),
  ipAddress: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
});

const deletePasskeySchema = z.object({
  passkeyId: z.string().min(1),
});

const settingsReportSchema = z
  .object({
    groupId: z.string().uuid().optional(),
  })
  .optional()
  .default({});

function parseInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstMessage =
      parsed.error.issues[0]?.message || "Request validation failed.";
    throw new ValidationError(firstMessage, parsed.error.flatten());
  }
  return parsed.data;
}

function mapNotificationPrefs(
  raw: User["notification_prefs"] | undefined,
): SettingsNotificationPrefsResource {
  const prefs = raw ?? {};
  return {
    newExpenseAdded: Boolean(
      prefs.new_expense_added ?? prefs.new_expense ?? true,
    ),
    settlementRecorded: Boolean(
      prefs.settlement_recorded ?? prefs.settlement_confirmation ?? true,
    ),
    cycleCloseReminder: Boolean(prefs.cycle_close_reminder ?? true),
    monthlySummaryDigest: Boolean(
      prefs.monthly_summary_digest ?? prefs.monthly_recap ?? true,
    ),
  };
}

export function mapUserToProfileResource(user: User): UserProfileResource {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    avatarUrl: null,
    phoneNumber: user.phone_number,
    timezone: user.timezone,
    displayCurrency: user.display_currency || user.base_currency || "USD",
    personalShareCapCents: user.personal_share_cap_cents,
    autoIncludeInExpenses: user.auto_include_in_expenses,
    notificationPrefs: mapNotificationPrefs(user.notification_prefs),
    createdAt: user.created_at,
  };
}

export function mapSettlementHandleToResource(
  handle: SettlementHandle,
): SettlementHandleResource {
  return {
    id: handle.id,
    userId: handle.user_id,
    provider: handle.provider,
    handle: handle.handle,
    displayNote: handle.display_note,
    isDefault: handle.is_default,
    createdAt: handle.created_at,
    updatedAt: handle.updated_at,
  };
}

function mapReportExpenseToResource(expense: Expense): ExpenseResource {
  return {
    id: expense.id,
    groupId: expense.group_id,
    groupName: "Split Group",
    groupBaseCurrency: expense.currency,
    groupBillingAnchorDay: 1,
    createdBy: expense.created_by,
    paidBy: expense.paid_by,
    payerName: "Member",
    description: expense.description,
    category: expense.category,
    expenseDate: expense.expense_date,
    amountCents: expense.amount_cents,
    currency: expense.currency,
    splitMethod: expense.split_method,
    splitBreakdown: Array.isArray(expense.split_breakdown)
      ? expense.split_breakdown.map((item) => ({
          userId: item.user_id,
          shareCents: item.share_cents,
          ...(item.percentage !== undefined
            ? { percentage: item.percentage }
            : {}),
          ...(item.shares !== undefined ? { shares: item.shares } : {}),
        }))
      : [],
    receiptUrl: expense.receipt_url,
    adjustmentForExpenseId: expense.adjustment_for_expense_id,
    isLocked: expense.is_locked,
    isCycleClosed: false,
    isSettledByWatermark: false,
    isSettledForUser: false,
  };
}

export async function getSettingsController(
  rawInput: unknown = {},
): Promise<GetSettingsResponse> {
  const request = parseInput(getSettingsSchema, rawInput);
  const result = await getSettings(request);

  return {
    data: {
      profile: mapUserToProfileResource(result.user),
      groupCount: result.groupCount,
      settlementHandles: result.handles.map(mapSettlementHandleToResource),
    },
  };
}

export async function updateSettingsController(
  rawInput: unknown,
): Promise<UpdateSettingsResponse> {
  const request = parseInput(updateSettingsSchema, rawInput);
  const result = await updateSettings(request);

  return {
    data: mapUserToProfileResource(result.user),
  };
}

export async function listSettlementHandlesController(): Promise<ListSettlementHandlesResponse> {
  const result = await listSettlementHandles();

  return {
    data: result.handles.map(mapSettlementHandleToResource),
  };
}

export async function createSettlementHandleController(
  rawInput: unknown,
): Promise<CreateSettlementHandleResponse> {
  const request = parseInput(createHandleSchema, rawInput);
  const result = await createSettlementHandle(request);

  return {
    data: mapSettlementHandleToResource(result.handle),
    meta: {
      handles: result.handles.map(mapSettlementHandleToResource),
    },
  };
}

export async function updateSettlementHandleController(
  rawInput: unknown,
): Promise<UpdateSettlementHandleResponse> {
  const request = parseInput(updateHandleSchema, rawInput);
  const result = await updateSettlementHandle(request);

  return {
    data: mapSettlementHandleToResource(result.handle),
    meta: {
      handles: result.handles.map(mapSettlementHandleToResource),
    },
  };
}

export async function deleteSettlementHandleController(
  rawInput: unknown,
): Promise<DeleteSettlementHandleResponse> {
  const request = parseInput(deleteHandleSchema, rawInput);
  const result = await deleteSettlementHandle(request);

  return {
    data: {
      deletedHandleId: result.deletedHandleId,
      handles: result.handles.map(mapSettlementHandleToResource),
    },
  };
}

export async function getSecuritySessionsController(
  rawInput: unknown = {},
): Promise<GetSecuritySessionsResponse> {
  const meta = parseInput(deviceMetaSchema, rawInput);
  const result = await getSecuritySessions(meta);

  return {
    data: {
      sso: result.sso,
      passkeys: result.passkeys,
      sessions: result.sessions,
    },
  };
}

export async function revokeSessionsController(
  rawInput: unknown,
): Promise<RevokeSessionsResponse> {
  const input = parseInput(revokeSessionsSchema, rawInput);
  const result = await revokeSessions(
    {
      scope: input.scope,
      sessionId: input.sessionId,
    },
    {
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      location: input.location,
    },
  );

  return {
    data: {
      scope: result.scope,
      signedOutLocal: result.signedOutLocal,
      sessions: result.sessions,
    },
  };
}

export async function listPasskeysController(): Promise<ListPasskeysResponse> {
  const result = await listPasskeys();

  return {
    data: result.passkeys,
    meta: {
      managedBy: result.managedBy,
    },
  };
}

export async function deletePasskeyController(
  rawInput: unknown,
): Promise<DeletePasskeyResponse> {
  const request = parseInput(deletePasskeySchema, rawInput);
  const result = await deletePasskey(request);

  return {
    data: {
      removedPasskeyId: result.removedPasskeyId,
      passkeys: result.passkeys,
      managedBy: result.managedBy,
    },
  };
}

export async function getSettingsReportController(
  rawInput: unknown = {},
): Promise<SettingsReportResponse> {
  const request = parseInput(settingsReportSchema, rawInput);
  const result = await getSettingsReport(request);

  return {
    data: {
      expenses: result.expenses.map(mapReportExpenseToResource),
    },
    meta: {
      truncated: result.truncated,
      totalCount: result.totalCount,
      limit: SETTINGS_REPORT_MAX_ROWS,
    },
  };
}
