import { z } from "zod";
import type {
  HelperActionProposalResource,
  HelperRedirectProposalResource,
} from "@/dto/ai-helper";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  HELPER_ACTION_TYPE,
  HELPER_CHAT_ROLE,
  HELPER_HTTP_METHOD,
  HELPER_PAGE_ID,
  HELPER_PAGE_PATH,
  HELPER_PROPOSAL_REJECT_REASON,
  MEMBER_ROLE,
  PAYMENT_RAIL,
  REMINDER_CHANNEL,
  SETTLEMENT_HANDLE_PROVIDER,
  SPLIT_METHOD,
  SPLIT_MODE,
  type HelperActionType,
  type HelperHttpMethod,
  type HelperOperationalPageId,
  type HelperPageId,
  type HelperPagePath,
} from "@/types";

export interface HelperPageRegistryEntry {
  readonly pageId: HelperPageId;
  readonly displayName: string;
  readonly basePath: HelperPagePath;
  readonly isOperationalPage: boolean;
  readonly purpose: string;
  readonly capabilities: readonly string[];
  readonly quickChips: readonly [string, string] | readonly [];
  readonly allowlistedActionTypes: readonly HelperActionType[];
}

export interface HelperActionRegistryEntry {
  readonly actionType: HelperActionType;
  readonly owningPageId: HelperOperationalPageId;
  readonly title: string;
  readonly confirmLabel: string;
  readonly targetMethod: HelperHttpMethod;
  readonly endpointTemplate: string;
  readonly requiresAdmin: boolean;
  readonly blockedWhenArchived: boolean;
  readonly blockedWhenLocked: boolean;
  readonly buildEndpoint: (validatedPayload: Record<string, unknown>) => string;
  readonly extractBody: (
    validatedPayload: Record<string, unknown>,
  ) => Record<string, unknown>;
}

export interface HelperRedirectContext {
  activeGroupId?: string | null;
  cycleSlug?: string | null;
}

export interface ValidateHelperActionProposalInput {
  currentPageId: HelperOperationalPageId;
  actionType: string;
  rawPayload: unknown;
  previewFields: readonly { label: string; value: string }[];
  activeGroupId?: string | null;
  cycleSlug?: string | null;
}

export type HelperActionProposalValidationResult =
  | {
      ok: true;
      proposal: HelperActionProposalResource;
    }
  | {
      ok: false;
      reason: typeof HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE;
      redirectProposal: HelperRedirectProposalResource;
    }
  | {
      ok: false;
      reason:
        | typeof HELPER_PROPOSAL_REJECT_REASON.DANGER_ZONE
        | typeof HELPER_PROPOSAL_REJECT_REASON.UNKNOWN_ACTION
        | typeof HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD;
      issues: string[];
    };

function omitKeys(
  payload: Record<string, unknown>,
  keysToOmit: readonly string[],
): Record<string, unknown> {
  const omitted = new Set<string>(keysToOmit);
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!omitted.has(key) && value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

function copyDefinedEntries(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

export const HELPER_PAGE_REGISTRY: Readonly<
  Record<HelperPageId, HelperPageRegistryEntry>
> = Object.freeze({
  [HELPER_PAGE_ID.DASHBOARD]: {
    pageId: HELPER_PAGE_ID.DASHBOARD,
    displayName: "Dashboard",
    basePath: HELPER_PAGE_PATH.DASHBOARD,
    isOperationalPage: true,
    purpose:
      "Track net balances, record or confirm settlements, and send payment reminders.",
    capabilities: [
      "Explain current net balances and pending settlements",
      "Record a settlement payment",
      "Confirm a pending settlement",
      "Send a payment reminder to a debtor",
    ],
    quickChips: ["Record a settlement", "Send a payment reminder"],
    allowlistedActionTypes: [
      HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
      HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
      HELPER_ACTION_TYPE.SEND_REMINDER,
    ],
  },
  [HELPER_PAGE_ID.EXPENSES]: {
    pageId: HELPER_PAGE_ID.EXPENSES,
    displayName: "Expenses",
    basePath: HELPER_PAGE_PATH.EXPENSES,
    isOperationalPage: true,
    purpose:
      "Log shared expenses, update unlocked entries, and add adjustments.",
    capabilities: [
      "Explain cycle totals, filters, and split breakdowns",
      "Add a new shared expense",
      "Update an unlocked expense",
      "Add an adjustment to an expense",
    ],
    quickChips: ["Add a shared expense", "Add an expense adjustment"],
    allowlistedActionTypes: [
      HELPER_ACTION_TYPE.CREATE_EXPENSE,
      HELPER_ACTION_TYPE.UPDATE_EXPENSE,
      HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
    ],
  },
  [HELPER_PAGE_ID.SPLIT_GROUPS]: {
    pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
    displayName: "Split Groups",
    basePath: HELPER_PAGE_PATH.SPLIT_GROUPS,
    isOperationalPage: true,
    purpose:
      "Create groups, manage split rules and group settings, invite members, and close billing cycles.",
    capabilities: [
      "Explain group split modes, roles, and billing cycle rules",
      "Create a new split group",
      "Update group details or group settings",
      "Invite a member or close the billing cycle",
    ],
    quickChips: ["Create a new group", "Invite a group member"],
    allowlistedActionTypes: [
      HELPER_ACTION_TYPE.CREATE_GROUP,
      HELPER_ACTION_TYPE.UPDATE_GROUP,
      HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS,
      HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
      HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
    ],
  },
  [HELPER_PAGE_ID.SETTINGS]: {
    pageId: HELPER_PAGE_ID.SETTINGS,
    displayName: "Settings",
    basePath: HELPER_PAGE_PATH.SETTINGS,
    isOperationalPage: true,
    purpose:
      "Configure user notification preferences, default split method, and payout settlement handles.",
    capabilities: [
      "Explain notification preferences and default split behavior",
      "Update user settings and notification preferences",
      "Add or update a payout settlement handle",
      "Set a default settlement handle",
    ],
    quickChips: ["Add a settlement handle", "Update notification settings"],
    allowlistedActionTypes: [
      HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
      HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
      HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
    ],
  },
  [HELPER_PAGE_ID.REPORTS]: {
    pageId: HELPER_PAGE_ID.REPORTS,
    displayName: "Reports",
    basePath: HELPER_PAGE_PATH.REPORTS,
    isOperationalPage: false,
    purpose:
      "Review and export printable billing cycle reports and summaries.",
    capabilities: ["View and export group billing cycle reports"],
    quickChips: [],
    allowlistedActionTypes: [],
  },
});

export const HELPER_ACTION_REGISTRY: Readonly<
  Record<HelperActionType, HelperActionRegistryEntry>
> = Object.freeze({
  [HELPER_ACTION_TYPE.RECORD_SETTLEMENT]: {
    actionType: HELPER_ACTION_TYPE.RECORD_SETTLEMENT,
    owningPageId: HELPER_PAGE_ID.DASHBOARD,
    title: "Record Settlement",
    confirmLabel: "Record Settlement",
    targetMethod: HELPER_HTTP_METHOD.POST,
    endpointTemplate: "/api/settlements",
    requiresAdmin: false,
    blockedWhenArchived: true,
    blockedWhenLocked: false,
    buildEndpoint: (): string => "/api/settlements",
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      copyDefinedEntries(payload),
  },
  [HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT]: {
    actionType: HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
    owningPageId: HELPER_PAGE_ID.DASHBOARD,
    title: "Confirm Settlement",
    confirmLabel: "Confirm Settlement",
    targetMethod: HELPER_HTTP_METHOD.POST,
    endpointTemplate: "/api/settlements/:settlementId/confirm",
    requiresAdmin: false,
    blockedWhenArchived: true,
    blockedWhenLocked: false,
    buildEndpoint: (payload: Record<string, unknown>): string =>
      `/api/settlements/${encodeURIComponent(String(payload.settlementId))}/confirm`,
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      ({ groupId: payload.groupId }),
  },
  [HELPER_ACTION_TYPE.SEND_REMINDER]: {
    actionType: HELPER_ACTION_TYPE.SEND_REMINDER,
    owningPageId: HELPER_PAGE_ID.DASHBOARD,
    title: "Send Payment Reminder",
    confirmLabel: "Send Reminder",
    targetMethod: HELPER_HTTP_METHOD.POST,
    endpointTemplate: "/api/reminders",
    requiresAdmin: false,
    blockedWhenArchived: true,
    blockedWhenLocked: false,
    buildEndpoint: (): string => "/api/reminders",
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      copyDefinedEntries(payload),
  },
  [HELPER_ACTION_TYPE.CREATE_EXPENSE]: {
    actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
    owningPageId: HELPER_PAGE_ID.EXPENSES,
    title: "Create Expense",
    confirmLabel: "Create Expense",
    targetMethod: HELPER_HTTP_METHOD.POST,
    endpointTemplate: "/api/expenses",
    requiresAdmin: false,
    blockedWhenArchived: true,
    blockedWhenLocked: true,
    buildEndpoint: (): string => "/api/expenses",
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      copyDefinedEntries(payload),
  },
  [HELPER_ACTION_TYPE.UPDATE_EXPENSE]: {
    actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
    owningPageId: HELPER_PAGE_ID.EXPENSES,
    title: "Update Expense",
    confirmLabel: "Save Expense",
    targetMethod: HELPER_HTTP_METHOD.PATCH,
    endpointTemplate: "/api/expenses/:expenseId",
    requiresAdmin: false,
    blockedWhenArchived: true,
    blockedWhenLocked: true,
    buildEndpoint: (payload: Record<string, unknown>): string =>
      `/api/expenses/${encodeURIComponent(String(payload.expenseId))}`,
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      omitKeys(payload, ["expenseId"]),
  },
  [HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT]: {
    actionType: HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
    owningPageId: HELPER_PAGE_ID.EXPENSES,
    title: "Add Expense Adjustment",
    confirmLabel: "Add Adjustment",
    targetMethod: HELPER_HTTP_METHOD.POST,
    endpointTemplate: "/api/expenses/:expenseId/adjustments",
    requiresAdmin: false,
    blockedWhenArchived: true,
    blockedWhenLocked: false,
    buildEndpoint: (payload: Record<string, unknown>): string =>
      `/api/expenses/${encodeURIComponent(String(payload.expenseId))}/adjustments`,
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      omitKeys(payload, ["expenseId"]),
  },
  [HELPER_ACTION_TYPE.CREATE_GROUP]: {
    actionType: HELPER_ACTION_TYPE.CREATE_GROUP,
    owningPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
    title: "Create Split Group",
    confirmLabel: "Create Group",
    targetMethod: HELPER_HTTP_METHOD.POST,
    endpointTemplate: "/api/groups",
    requiresAdmin: false,
    blockedWhenArchived: false,
    blockedWhenLocked: false,
    buildEndpoint: (): string => "/api/groups",
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      copyDefinedEntries(payload),
  },
  [HELPER_ACTION_TYPE.UPDATE_GROUP]: {
    actionType: HELPER_ACTION_TYPE.UPDATE_GROUP,
    owningPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
    title: "Update Split Group",
    confirmLabel: "Save Group",
    targetMethod: HELPER_HTTP_METHOD.PATCH,
    endpointTemplate: "/api/groups/:groupId",
    requiresAdmin: true,
    blockedWhenArchived: true,
    blockedWhenLocked: false,
    buildEndpoint: (payload: Record<string, unknown>): string =>
      `/api/groups/${encodeURIComponent(String(payload.groupId))}`,
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      omitKeys(payload, ["groupId"]),
  },
  [HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS]: {
    actionType: HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS,
    owningPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
    title: "Update Group Settings",
    confirmLabel: "Save Group Settings",
    targetMethod: HELPER_HTTP_METHOD.PATCH,
    endpointTemplate: "/api/groups/:groupId/settings",
    requiresAdmin: true,
    blockedWhenArchived: true,
    blockedWhenLocked: false,
    buildEndpoint: (payload: Record<string, unknown>): string =>
      `/api/groups/${encodeURIComponent(String(payload.groupId))}/settings`,
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      omitKeys(payload, ["groupId"]),
  },
  [HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER]: {
    actionType: HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER,
    owningPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
    title: "Invite Group Member",
    confirmLabel: "Send Invite",
    targetMethod: HELPER_HTTP_METHOD.POST,
    endpointTemplate: "/api/group-invites",
    requiresAdmin: true,
    blockedWhenArchived: true,
    blockedWhenLocked: false,
    buildEndpoint: (): string => "/api/group-invites",
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      copyDefinedEntries(payload),
  },
  [HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE]: {
    actionType: HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE,
    owningPageId: HELPER_PAGE_ID.SPLIT_GROUPS,
    title: "Close Billing Cycle",
    confirmLabel: "Close Cycle",
    targetMethod: HELPER_HTTP_METHOD.POST,
    endpointTemplate: "/api/billing-cycles/close",
    requiresAdmin: true,
    blockedWhenArchived: true,
    blockedWhenLocked: true,
    buildEndpoint: (): string => "/api/billing-cycles/close",
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      copyDefinedEntries(payload),
  },
  [HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS]: {
    actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
    owningPageId: HELPER_PAGE_ID.SETTINGS,
    title: "Update User Settings",
    confirmLabel: "Save Settings",
    targetMethod: HELPER_HTTP_METHOD.PATCH,
    endpointTemplate: "/api/settings/user",
    requiresAdmin: false,
    blockedWhenArchived: false,
    blockedWhenLocked: false,
    buildEndpoint: (): string => "/api/settings/user",
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      copyDefinedEntries(payload),
  },
  [HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE]: {
    actionType: HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
    owningPageId: HELPER_PAGE_ID.SETTINGS,
    title: "Add Settlement Handle",
    confirmLabel: "Add Handle",
    targetMethod: HELPER_HTTP_METHOD.POST,
    endpointTemplate: "/api/settings/handles",
    requiresAdmin: false,
    blockedWhenArchived: false,
    blockedWhenLocked: false,
    buildEndpoint: (): string => "/api/settings/handles",
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      copyDefinedEntries(payload),
  },
  [HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE]: {
    actionType: HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE,
    owningPageId: HELPER_PAGE_ID.SETTINGS,
    title: "Update Settlement Handle",
    confirmLabel: "Save Handle",
    targetMethod: HELPER_HTTP_METHOD.PATCH,
    endpointTemplate: "/api/settings/handles/:handleId",
    requiresAdmin: false,
    blockedWhenArchived: false,
    blockedWhenLocked: false,
    buildEndpoint: (payload: Record<string, unknown>): string =>
      `/api/settings/handles/${encodeURIComponent(String(payload.handleId))}`,
    extractBody: (payload: Record<string, unknown>): Record<string, unknown> =>
      omitKeys(payload, ["handleId"]),
  },
  [HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE]: {
    actionType: HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE,
    owningPageId: HELPER_PAGE_ID.SETTINGS,
    title: "Set Default Settlement Handle",
    confirmLabel: "Set as Default",
    targetMethod: HELPER_HTTP_METHOD.POST,
    endpointTemplate: "/api/settings/handles/:handleId/default",
    requiresAdmin: false,
    blockedWhenArchived: false,
    blockedWhenLocked: false,
    buildEndpoint: (payload: Record<string, unknown>): string =>
      `/api/settings/handles/${encodeURIComponent(String(payload.handleId))}/default`,
    extractBody: (): Record<string, unknown> => ({}),
  },
});

export const DANGER_ZONE_EXCLUDED_ENDPOINTS: readonly string[] = Object.freeze([
  "DELETE /api/account",
  "DELETE /api/groups/:id",
  "DELETE /api/expenses/:id",
  "DELETE /api/group-members/:userId",
  "POST /api/settings/sessions/revoke",
]);

export const DANGER_ZONE_EXCLUDED_PATTERNS: readonly RegExp[] = Object.freeze([
  /^DELETE\s+\/api\/account\/?(?:\?[^\s]*)?$/i,
  /^DELETE\s+\/api\/groups\/[^/\s?]+\/?(?:\?[^\s]*)?$/i,
  /^DELETE\s+\/api\/expenses\/[^/\s?]+\/?(?:\?[^\s]*)?$/i,
  /^DELETE\s+\/api\/group-members\/[^/\s?]+\/?(?:\?[^\s]*)?$/i,
  /^POST\s+\/api\/settings\/sessions\/revoke[^\s]*$/i,
  /^(?:DELETE|REMOVE)_ACCOUNT$/i,
  /^(?:DELETE|REMOVE)_GROUP$/i,
  /^(?:DELETE|REMOVE)_EXPENSE$/i,
  /^(?:DELETE|REMOVE)_GROUP_MEMBER$/i,
  /^REVOKE_(?:ALL_|OTHER_)?SESSIONS?$/i,
]);

export function isDangerZoneAction(actionOrEndpoint: string): boolean {
  const normalized = actionOrEndpoint.trim().replace(/\s+/g, " ");
  if (normalized.length === 0) {
    return false;
  }
  return DANGER_ZONE_EXCLUDED_PATTERNS.some((pattern) =>
    pattern.test(normalized),
  );
}

export function isAllowlistedHelperActionType(
  value: string,
): value is HelperActionType {
  return Object.prototype.hasOwnProperty.call(HELPER_ACTION_REGISTRY, value);
}

export function buildHelperRedirectProposal(
  targetPageId: HelperPageId,
  reason: string,
  context?: HelperRedirectContext,
): HelperRedirectProposalResource {
  const entry = HELPER_PAGE_REGISTRY[targetPageId];
  const params = new URLSearchParams();
  const groupId = context?.activeGroupId?.trim();
  const cycleSlug = context?.cycleSlug?.trim();

  if (groupId) {
    params.set("group", groupId);
  }
  if (cycleSlug) {
    params.set("cycle", cycleSlug);
  }

  const query = params.toString();
  const targetPath = query ? `${entry.basePath}?${query}` : entry.basePath;
  const label =
    targetPageId === HELPER_PAGE_ID.REPORTS
      ? "Open Reports →"
      : `Go to ${entry.displayName} →`;

  return {
    targetPageId,
    targetPath,
    label,
    reason,
  };
}


const paymentRailSchema = z.enum([
  PAYMENT_RAIL.VENMO,
  PAYMENT_RAIL.ZELLE,
  PAYMENT_RAIL.CASH_APP,
  PAYMENT_RAIL.CASH,
  PAYMENT_RAIL.BANK_SETTLEMENT,
  PAYMENT_RAIL.AUTO_SETTLED,
  PAYMENT_RAIL.APPLE_CARD,
  PAYMENT_RAIL.OTHER,
]);

const reminderChannelSchema = z.enum([
  REMINDER_CHANNEL.PUSH,
  REMINDER_CHANNEL.EMAIL,
  REMINDER_CHANNEL.SMS,
]);

const splitMethodSchema = z.enum([
  SPLIT_METHOD.EQUAL,
  SPLIT_METHOD.PERCENTAGE,
  SPLIT_METHOD.EXACT,
  SPLIT_METHOD.SHARES,
]);

const groupCategorySchema = z.enum([
  GROUP_CATEGORY.HOME,
  GROUP_CATEGORY.TRIP,
  GROUP_CATEGORY.DINING,
  GROUP_CATEGORY.UTILITIES,
  GROUP_CATEGORY.OTHER,
]);

const groupTypeSchema = z.enum([
  GROUP_TYPE.RESIDENTIAL,
  GROUP_TYPE.TRIP,
  GROUP_TYPE.RECURRING,
]);

const splitModeSchema = z.enum([
  SPLIT_MODE.EQUAL,
  SPLIT_MODE.PERCENTAGE,
  SPLIT_MODE.SHARES,
  SPLIT_MODE.CUSTOM,
]);

const settlementHandleProviderSchema = z.enum([
  SETTLEMENT_HANDLE_PROVIDER.VENMO,
  SETTLEMENT_HANDLE_PROVIDER.ZELLE,
  SETTLEMENT_HANDLE_PROVIDER.CASH_APP,
  SETTLEMENT_HANDLE_PROVIDER.PAYPAL,
  SETTLEMENT_HANDLE_PROVIDER.WISE,
  SETTLEMENT_HANDLE_PROVIDER.REVOLUT,
  SETTLEMENT_HANDLE_PROVIDER.BANK_TRANSFER,
  SETTLEMENT_HANDLE_PROVIDER.CUSTOM,
]);

const groupStatusSchema = z.enum([
  GROUP_STATUS.ACTIVE,
  GROUP_STATUS.NEEDS_RATIO_UPDATE,
  GROUP_STATUS.ARCHIVED,
]);

const memberRoleSchema = z.enum([MEMBER_ROLE.ADMIN, MEMBER_ROLE.MEMBER]);

const splitBreakdownItemSchema = z.object({
  userId: z.uuid(),
  shareCents: z.number().int(),
  percentage: z.number().min(0).max(100).optional(),
  shares: z.number().min(0).optional(),
});

const isoCurrencySchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, "Currency must be a 3-letter ISO code")
  .transform((value: string): string => value.toUpperCase());

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value: string): boolean => {
      const [yearStr, monthStr, dayStr] = value.split("-");
      const year = Number(yearStr);
      const month = Number(monthStr);
      const day = Number(dayStr);
      if (month < 1 || month > 12 || day < 1 || day > 31) {
        return false;
      }
      const candidate = new Date(Date.UTC(year, month - 1, day));
      return (
        candidate.getUTCFullYear() === year &&
        candidate.getUTCMonth() === month - 1 &&
        candidate.getUTCDate() === day
      );
    },
    {
      message: "Invalid calendar date",
    },
  );
const cycleSlugSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const recordSettlementPayloadSchema = z
  .object({
    groupId: z.uuid(),
    payerId: z.uuid(),
    recipientId: z.uuid(),
    amountCents: z.number().int().positive(),
    paymentRail: paymentRailSchema.optional(),
    settlementHandleId: z.uuid().nullable().optional(),
  })
  .refine(
    (data): boolean => data.payerId !== data.recipientId,
    {
      message: "payerId and recipientId must be different",
      path: ["recipientId"],
    },
  );

export const confirmSettlementPayloadSchema = z.object({
  groupId: z.uuid(),
  settlementId: z.uuid(),
});

export const sendReminderPayloadSchema = z.object({
  groupId: z.uuid(),
  debtorId: z.uuid(),
  channel: reminderChannelSchema.optional(),
  amountCents: z.number().int().positive().nullable().optional(),
});

export const createExpensePayloadSchema = z.object({
  groupId: z.uuid(),
  paidBy: z.uuid().optional(),
  description: z.string().trim().min(1),
  category: z.string().trim().min(1),
  amountCents: z.number().int().positive(),
  expenseDate: isoDateSchema.optional(),
  splitMethod: splitMethodSchema.optional(),
  splitBreakdown: z.array(splitBreakdownItemSchema).optional(),
  receiptUrl: z.string().nullable().optional(),
});

export const updateExpensePayloadSchema = z.object({
  groupId: z.uuid(),
  expenseId: z.uuid(),
  paidBy: z.uuid().optional(),
  description: z.string().trim().min(1).optional(),
  category: z.string().trim().min(1).optional(),
  amountCents: z.number().int().positive().optional(),
  expenseDate: isoDateSchema.optional(),
  splitMethod: splitMethodSchema.optional(),
  splitBreakdown: z.array(splitBreakdownItemSchema).optional(),
  receiptUrl: z.string().nullable().optional(),
});

export const addExpenseAdjustmentPayloadSchema = z.object({
  groupId: z.uuid(),
  expenseId: z.uuid(),
  paidBy: z.uuid().optional(),
  reason: z.string().trim().min(1),
  deltaCents: z
    .number()
    .int()
    .refine((value: number): boolean => value !== 0, {
      message: "deltaCents must be non-zero",
    }),
  splitMethod: splitMethodSchema.optional(),
  splitBreakdown: z.array(splitBreakdownItemSchema).optional(),
});

export const createGroupPayloadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: groupCategorySchema,
  groupType: groupTypeSchema.optional(),
  baseCurrency: isoCurrencySchema,
  splitMode: splitModeSchema,
  operationalBudgetCents: z.number().int().min(0).nullable().optional(),
  billingCycleAnchorDay: z.number().int().min(1).max(28),
});

export const updateGroupPayloadSchema = z.object({
  groupId: z.uuid(),
  name: z.string().trim().min(1).max(120).optional(),
  category: groupCategorySchema.optional(),
  baseCurrency: isoCurrencySchema.optional(),
  splitMode: splitModeSchema.optional(),
  cycleResetDay: z.number().int().min(1).max(28).optional(),
});

export const updateGroupSettingsPayloadSchema = z.object({
  groupId: z.uuid(),
  autoSettleOnReset: z.boolean().optional(),
  allowAnyMemberAddExpense: z.boolean().optional(),
  requireReceiptOver100: z.boolean().optional(),
  sendCycleCloseReminders: z.boolean().optional(),
  defaultSettlementHandleId: z.uuid().optional(),
});

export const inviteGroupMemberPayloadSchema = z.object({
  groupId: z.uuid(),
  email: z.string().trim().email(),
});

export const closeBillingCyclePayloadSchema = z.object({
  groupId: z.uuid(),
  cycleSlug: cycleSlugSchema.optional(),
});

export const updateUserSettingsPayloadSchema = z.object({
  autoIncludeInExpenses: z.boolean().optional(),
  notificationPrefs: z
    .object({
      newExpenseAdded: z.boolean().optional(),
      settlementRecorded: z.boolean().optional(),
      cycleCloseReminder: z.boolean().optional(),
      monthlySummaryDigest: z.boolean().optional(),
      smsNudgesOptIn: z.boolean().optional(),
      autoSettlementReminders: z.boolean().optional(),
      defaultSplitMethod: splitMethodSchema.optional(),
    })
    .optional(),
});

export const addSettlementHandlePayloadSchema = z.object({
  provider: settlementHandleProviderSchema,
  handle: z.string().trim().min(1).max(120),
  displayNote: z.string().trim().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
});

export const updateSettlementHandlePayloadSchema = z.object({
  handleId: z.uuid(),
  provider: settlementHandleProviderSchema.optional(),
  handle: z.string().trim().min(1).max(120).optional(),
  displayNote: z.string().trim().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
});

export const setDefaultSettlementHandlePayloadSchema = z.object({
  handleId: z.uuid(),
});

export const HELPER_ACTION_PAYLOAD_SCHEMAS: Readonly<
  Record<HelperActionType, z.ZodType<Record<string, unknown>>>
> = Object.freeze({
  [HELPER_ACTION_TYPE.RECORD_SETTLEMENT]: recordSettlementPayloadSchema,
  [HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT]: confirmSettlementPayloadSchema,
  [HELPER_ACTION_TYPE.SEND_REMINDER]: sendReminderPayloadSchema,
  [HELPER_ACTION_TYPE.CREATE_EXPENSE]: createExpensePayloadSchema,
  [HELPER_ACTION_TYPE.UPDATE_EXPENSE]: updateExpensePayloadSchema,
  [HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT]: addExpenseAdjustmentPayloadSchema,
  [HELPER_ACTION_TYPE.CREATE_GROUP]: createGroupPayloadSchema,
  [HELPER_ACTION_TYPE.UPDATE_GROUP]: updateGroupPayloadSchema,
  [HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS]: updateGroupSettingsPayloadSchema,
  [HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER]: inviteGroupMemberPayloadSchema,
  [HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE]: closeBillingCyclePayloadSchema,
  [HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS]: updateUserSettingsPayloadSchema,
  [HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE]: addSettlementHandlePayloadSchema,
  [HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE]:
    updateSettlementHandlePayloadSchema,
  [HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE]:
    setDefaultSettlementHandlePayloadSchema,
});

export const helperKpiSnapshotItemSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    value: z.string().trim().min(1).max(120),
  })
  .strict();

export const helperPreviewFieldSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    value: z.string().trim().min(1).max(200),
  })
  .strict();

export const helperPageSnapshotSchema = z
  .object({
    pageId: z.enum([
      HELPER_PAGE_ID.DASHBOARD,
      HELPER_PAGE_ID.EXPENSES,
      HELPER_PAGE_ID.SPLIT_GROUPS,
      HELPER_PAGE_ID.SETTINGS,
    ]),
    pathname: z.string().trim().min(1).max(120),
    activeGroupId: z.uuid().nullable(),
    activeGroupName: z.string().trim().min(1).max(120).nullable(),
    activeGroupStatus: groupStatusSchema.nullable(),
    currentUserRole: memberRoleSchema.nullable(),
    cycleSlug: cycleSlugSchema.nullable(),
    currency: isoCurrencySchema.nullable(),
    isCycleLocked: z.boolean(),
    visibleKpis: z.array(helperKpiSnapshotItemSchema).max(8),
    activeFilterSummary: z.string().trim().max(200).nullable(),
  })
  .strict();

export const helperChatTurnSchema = z
  .object({
    role: z.enum([HELPER_CHAT_ROLE.USER, HELPER_CHAT_ROLE.ASSISTANT]),
    content: z.string().trim().min(1).max(2000),
  })
  .strict();

export const helperChatRequestSchema = z
  .object({
    message: z.string().trim().min(1).max(1000),
    pageSnapshot: helperPageSnapshotSchema,
    history: z.array(helperChatTurnSchema).max(10),
  })
  .strict();

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) =>
    issue.path.length > 0
      ? `${issue.path.join(".")}: ${issue.message}`
      : issue.message,
  );
}

export function validateHelperActionProposal(
  input: ValidateHelperActionProposalInput,
): HelperActionProposalValidationResult {
  if (isDangerZoneAction(input.actionType)) {
    return {
      ok: false,
      reason: HELPER_PROPOSAL_REJECT_REASON.DANGER_ZONE,
      issues: ["Action is excluded as a danger-zone operation."],
    };
  }

  if (!isAllowlistedHelperActionType(input.actionType)) {
    return {
      ok: false,
      reason: HELPER_PROPOSAL_REJECT_REASON.UNKNOWN_ACTION,
      issues: ["Action type is not in the allowlisted helper registry."],
    };
  }

  const entry = HELPER_ACTION_REGISTRY[input.actionType];

  if (entry.owningPageId !== input.currentPageId) {
    const targetPage = HELPER_PAGE_REGISTRY[entry.owningPageId];
    return {
      ok: false,
      reason: HELPER_PROPOSAL_REJECT_REASON.OFF_PAGE,
      redirectProposal: buildHelperRedirectProposal(
        entry.owningPageId,
        `${entry.title} is available on the ${targetPage.displayName} page.`,
        {
          activeGroupId: input.activeGroupId,
          cycleSlug: input.cycleSlug,
        },
      ),
    };
  }

  const schema = HELPER_ACTION_PAYLOAD_SCHEMAS[entry.actionType];
  const parsedPayload = schema.safeParse(input.rawPayload);

  if (!parsedPayload.success) {
    return {
      ok: false,
      reason: HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
      issues: formatZodIssues(parsedPayload.error),
    };
  }

  const parsedPreview = z
    .array(helperPreviewFieldSchema)
    .max(12)
    .safeParse(input.previewFields);

  if (!parsedPreview.success) {
    return {
      ok: false,
      reason: HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
      issues: formatZodIssues(parsedPreview.error),
    };
  }

  const targetEndpoint = entry.buildEndpoint(parsedPayload.data);
  const requestBody = entry.extractBody(parsedPayload.data);

  return {
    ok: true,
    proposal: {
      actionType: entry.actionType,
      title: entry.title,
      targetMethod: entry.targetMethod,
      targetEndpoint,
      confirmLabel: entry.confirmLabel,
      payloadJson: JSON.stringify(requestBody),
      previewFields: parsedPreview.data,
    },
  };
}
