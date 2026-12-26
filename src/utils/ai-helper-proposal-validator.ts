import type {
  HelperActionProposalResource,
  HelperRedirectProposalResource,
} from "@/dto/ai-helper";
import {
  GROUP_CATEGORY,
  GROUP_TYPE,
  HELPER_ACTION_TYPE,
  HELPER_PROPOSAL_REJECT_REASON,
  PAYMENT_RAIL,
  REMINDER_CHANNEL,
  SETTLEMENT_HANDLE_PROVIDER,
  SPLIT_METHOD,
  SPLIT_MODE,
  type HelperActionType,
  type HelperOperationalPageId,
} from "@/types";
import {
  HELPER_ACTION_REGISTRY,
  isAllowlistedHelperActionType,
  isDangerZoneAction,
} from "./ai-helper-action-registry";
import {
  HELPER_PAGE_REGISTRY,
  buildHelperRedirectProposal,
} from "./ai-helper-page-registry";

export interface ValidateHelperActionProposalInput {
  currentPageId: HelperOperationalPageId;
  actionType: string;
  rawPayload: unknown;
  previewFields: readonly { label: string; value: string }[];
  activeGroupId?: string | null;
  cycleSlug?: string | null;
  inspectedExpenseId?: string | null;
  inspectedGroupId?: string | null;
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

interface ValidationCtx {
  issues: string[];
  out: Record<string, unknown>;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_CURRENCY_RE = /^[A-Za-z]{3}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CYCLE_SLUG_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PAYMENT_RAILS: readonly string[] = Object.freeze(
  Object.values(PAYMENT_RAIL),
);
const REMINDER_CHANNELS: readonly string[] = Object.freeze(
  Object.values(REMINDER_CHANNEL),
);
const SPLIT_METHODS: readonly string[] = Object.freeze(
  Object.values(SPLIT_METHOD),
);
const GROUP_CATEGORIES: readonly string[] = Object.freeze(
  Object.values(GROUP_CATEGORY),
);
const GROUP_TYPES: readonly string[] = Object.freeze(Object.values(GROUP_TYPE));
const SPLIT_MODES: readonly string[] = Object.freeze(Object.values(SPLIT_MODE));
const HANDLE_PROVIDERS: readonly string[] = Object.freeze(
  Object.values(SETTLEMENT_HANDLE_PROVIDER),
);

const NOTIFICATION_BOOL_KEYS = [
  "newExpenseAdded",
  "settlementRecorded",
  "cycleCloseReminder",
  "monthlySummaryDigest",
  "smsNudgesOptIn",
  "autoSettlementReminders",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readUuid(
  raw: Record<string, unknown>,
  field: string,
  opts: { required?: boolean; nullable?: boolean },
  ctx: ValidationCtx,
): void {
  const val = raw[field];
  if (val === undefined) {
    if (opts.required) ctx.issues.push(`${field}: Required`);
    return;
  }
  if (val === null && opts.nullable) {
    ctx.out[field] = null;
    return;
  }
  if (typeof val !== "string" || !UUID_RE.test(val)) {
    ctx.issues.push(`${field}: Invalid UUID`);
    return;
  }
  ctx.out[field] = val;
}

function readString(
  raw: Record<string, unknown>,
  field: string,
  opts: {
    required?: boolean;
    nullable?: boolean;
    trim?: boolean;
    min?: number;
    max?: number;
    pattern?: RegExp;
    patternMessage?: string;
    upper?: boolean;
  },
  ctx: ValidationCtx,
): void {
  const val = raw[field];
  if (val === undefined) {
    if (opts.required) ctx.issues.push(`${field}: Required`);
    return;
  }
  if (val === null && opts.nullable) {
    ctx.out[field] = null;
    return;
  }
  if (typeof val !== "string") {
    ctx.issues.push(`${field}: Expected string`);
    return;
  }
  const normalized = opts.trim ? val.trim() : val;
  if (opts.min !== undefined && normalized.length < opts.min) {
    ctx.issues.push(`${field}: Must be at least ${opts.min} characters`);
    return;
  }
  if (opts.max !== undefined && normalized.length > opts.max) {
    ctx.issues.push(`${field}: Must be at most ${opts.max} characters`);
    return;
  }
  if (opts.pattern && !opts.pattern.test(normalized)) {
    ctx.issues.push(`${field}: ${opts.patternMessage ?? "Invalid format"}`);
    return;
  }
  ctx.out[field] = opts.upper ? normalized.toUpperCase() : normalized;
}

function readInt(
  raw: Record<string, unknown>,
  field: string,
  opts: {
    required?: boolean;
    nullable?: boolean;
    min?: number;
    max?: number;
    nonZero?: boolean;
  },
  ctx: ValidationCtx,
): void {
  const val = raw[field];
  if (val === undefined) {
    if (opts.required) ctx.issues.push(`${field}: Required`);
    return;
  }
  if (val === null && opts.nullable) {
    ctx.out[field] = null;
    return;
  }
  if (typeof val !== "number" || !Number.isInteger(val)) {
    ctx.issues.push(`${field}: Expected integer`);
    return;
  }
  if (opts.min !== undefined && val < opts.min) {
    ctx.issues.push(`${field}: Must be at least ${opts.min}`);
    return;
  }
  if (opts.max !== undefined && val > opts.max) {
    ctx.issues.push(`${field}: Must be at most ${opts.max}`);
    return;
  }
  if (opts.nonZero && val === 0) {
    ctx.issues.push(`${field}: Must be non-zero`);
    return;
  }
  ctx.out[field] = val;
}

function readBool(
  raw: Record<string, unknown>,
  field: string,
  ctx: ValidationCtx,
): void {
  const val = raw[field];
  if (val === undefined) return;
  if (typeof val !== "boolean") {
    ctx.issues.push(`${field}: Expected boolean`);
    return;
  }
  ctx.out[field] = val;
}

function readEnum(
  raw: Record<string, unknown>,
  field: string,
  allowed: readonly string[],
  required: boolean,
  ctx: ValidationCtx,
): void {
  const val = raw[field];
  if (val === undefined) {
    if (required) ctx.issues.push(`${field}: Required`);
    return;
  }
  if (typeof val !== "string" || !allowed.includes(val)) {
    ctx.issues.push(`${field}: Invalid enum value`);
    return;
  }
  ctx.out[field] = val;
}

function readExpenseDate(
  raw: Record<string, unknown>,
  ctx: ValidationCtx,
): void {
  const val = raw.expenseDate;
  if (val === undefined) return;
  if (typeof val !== "string" || !ISO_DATE_RE.test(val)) {
    ctx.issues.push("expenseDate: Invalid calendar date");
    return;
  }
  const [yearStr, monthStr, dayStr] = val.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  const valid =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31 &&
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day;
  if (!valid) {
    ctx.issues.push("expenseDate: Invalid calendar date");
    return;
  }
  ctx.out.expenseDate = val;
}

function readSplitBreakdown(
  raw: Record<string, unknown>,
  ctx: ValidationCtx,
): void {
  const val = raw.splitBreakdown;
  if (val === undefined) return;
  if (!Array.isArray(val)) {
    ctx.issues.push("splitBreakdown: Expected array");
    return;
  }
  const items: Record<string, unknown>[] = [];
  for (let i = 0; i < val.length; i += 1) {
    const entry = val[i];
    if (!isPlainObject(entry)) {
      ctx.issues.push(`splitBreakdown.${i}: Expected object`);
      continue;
    }
    const item: Record<string, unknown> = {};
    if (typeof entry.userId !== "string" || !UUID_RE.test(entry.userId)) {
      ctx.issues.push(`splitBreakdown.${i}.userId: Invalid UUID`);
    } else {
      item.userId = entry.userId;
    }
    if (
      typeof entry.shareCents !== "number" ||
      !Number.isInteger(entry.shareCents)
    ) {
      ctx.issues.push(`splitBreakdown.${i}.shareCents: Expected integer`);
    } else {
      item.shareCents = entry.shareCents;
    }
    if (entry.percentage !== undefined) {
      if (
        typeof entry.percentage !== "number" ||
        !Number.isFinite(entry.percentage) ||
        entry.percentage < 0 ||
        entry.percentage > 100
      ) {
        ctx.issues.push(
          `splitBreakdown.${i}.percentage: Must be between 0 and 100`,
        );
      } else {
        item.percentage = entry.percentage;
      }
    }
    if (entry.shares !== undefined) {
      if (
        typeof entry.shares !== "number" ||
        !Number.isFinite(entry.shares) ||
        entry.shares < 0
      ) {
        ctx.issues.push(`splitBreakdown.${i}.shares: Must be non-negative`);
      } else {
        item.shares = entry.shares;
      }
    }
    items.push(item);
  }
  ctx.out.splitBreakdown = items;
}

type ActionValidator = (
  raw: Record<string, unknown>,
  ctx: ValidationCtx,
) => void;

const ACTION_PAYLOAD_VALIDATORS: Readonly<
  Record<HelperActionType, ActionValidator>
> = Object.freeze({
  [HELPER_ACTION_TYPE.RECORD_SETTLEMENT]: (raw, ctx): void => {
    readUuid(raw, "groupId", { required: true }, ctx);
    readUuid(raw, "payerId", { required: true }, ctx);
    readUuid(raw, "recipientId", { required: true }, ctx);
    readInt(raw, "amountCents", { required: true, min: 1 }, ctx);
    readEnum(raw, "paymentRail", PAYMENT_RAILS, false, ctx);
    readUuid(raw, "settlementHandleId", { nullable: true }, ctx);
    if (
      typeof ctx.out.payerId === "string" &&
      ctx.out.payerId === ctx.out.recipientId
    ) {
      ctx.issues.push("recipientId: payerId and recipientId must be different");
    }
  },
  [HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT]: (raw, ctx): void => {
    readUuid(raw, "groupId", { required: true }, ctx);
    readUuid(raw, "settlementId", { required: true }, ctx);
  },
  [HELPER_ACTION_TYPE.SEND_REMINDER]: (raw, ctx): void => {
    readUuid(raw, "groupId", { required: true }, ctx);
    readUuid(raw, "debtorId", { required: true }, ctx);
    readEnum(raw, "channel", REMINDER_CHANNELS, false, ctx);
    readInt(raw, "amountCents", { nullable: true, min: 1 }, ctx);
  },
  [HELPER_ACTION_TYPE.CREATE_EXPENSE]: (raw, ctx): void => {
    readUuid(raw, "groupId", { required: true }, ctx);
    readUuid(raw, "paidBy", {}, ctx);
    readString(raw, "description", { required: true, trim: true, min: 1 }, ctx);
    readString(raw, "category", { required: true, trim: true, min: 1 }, ctx);
    readInt(raw, "amountCents", { required: true, min: 1 }, ctx);
    readExpenseDate(raw, ctx);
    readEnum(raw, "splitMethod", SPLIT_METHODS, false, ctx);
    readSplitBreakdown(raw, ctx);
    readString(raw, "receiptUrl", { nullable: true }, ctx);
  },
  [HELPER_ACTION_TYPE.UPDATE_EXPENSE]: (raw, ctx): void => {
    readUuid(raw, "groupId", { required: true }, ctx);
    readUuid(raw, "expenseId", { required: true }, ctx);
    readUuid(raw, "paidBy", {}, ctx);
    readString(raw, "description", { trim: true, min: 1 }, ctx);
    readString(raw, "category", { trim: true, min: 1 }, ctx);
    readInt(raw, "amountCents", { min: 1 }, ctx);
    readExpenseDate(raw, ctx);
    readEnum(raw, "splitMethod", SPLIT_METHODS, false, ctx);
    readSplitBreakdown(raw, ctx);
    readString(raw, "receiptUrl", { nullable: true }, ctx);
    const hasEditableField = [
      "paidBy", "description", "category", "amountCents",
      "expenseDate", "splitMethod", "splitBreakdown", "receiptUrl",
    ].some((key) => raw[key] !== undefined);
    if (!hasEditableField && ctx.issues.length === 0) {
      ctx.issues.push("At least one expense field to update is required");
    }
  },
  [HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT]: (raw, ctx): void => {
    readUuid(raw, "groupId", { required: true }, ctx);
    readUuid(raw, "expenseId", { required: true }, ctx);
    readUuid(raw, "paidBy", {}, ctx);
    readString(raw, "reason", { required: true, trim: true, min: 1 }, ctx);
    readInt(raw, "deltaCents", { required: true, nonZero: true }, ctx);
    readEnum(raw, "splitMethod", SPLIT_METHODS, false, ctx);
    readSplitBreakdown(raw, ctx);
  },
  [HELPER_ACTION_TYPE.CREATE_GROUP]: (raw, ctx): void => {
    readString(
      raw,
      "name",
      { required: true, trim: true, min: 1, max: 120 },
      ctx,
    );
    readEnum(raw, "category", GROUP_CATEGORIES, true, ctx);
    readEnum(raw, "groupType", GROUP_TYPES, false, ctx);
    readString(
      raw,
      "baseCurrency",
      {
        required: true,
        trim: true,
        pattern: ISO_CURRENCY_RE,
        patternMessage: "Currency must be a 3-letter ISO code",
        upper: true,
      },
      ctx,
    );
    readEnum(raw, "splitMode", SPLIT_MODES, true, ctx);
    readInt(raw, "operationalBudgetCents", { nullable: true, min: 0 }, ctx);
    readInt(
      raw,
      "billingCycleAnchorDay",
      { required: true, min: 1, max: 28 },
      ctx,
    );
  },
  [HELPER_ACTION_TYPE.UPDATE_GROUP]: (raw, ctx): void => {
    readUuid(raw, "groupId", { required: true }, ctx);
    readString(raw, "name", { trim: true, min: 1, max: 120 }, ctx);
    readEnum(raw, "category", GROUP_CATEGORIES, false, ctx);
    readString(
      raw,
      "baseCurrency",
      {
        trim: true,
        pattern: ISO_CURRENCY_RE,
        patternMessage: "Currency must be a 3-letter ISO code",
        upper: true,
      },
      ctx,
    );
    readEnum(raw, "splitMode", SPLIT_MODES, false, ctx);
    readInt(raw, "cycleResetDay", { min: 1, max: 28 }, ctx);
  },
  [HELPER_ACTION_TYPE.UPDATE_GROUP_SETTINGS]: (raw, ctx): void => {
    readUuid(raw, "groupId", { required: true }, ctx);
    readBool(raw, "autoSettleOnReset", ctx);
    readBool(raw, "allowAnyMemberAddExpense", ctx);
    readBool(raw, "requireReceiptOver100", ctx);
    readBool(raw, "sendCycleCloseReminders", ctx);
    readUuid(raw, "defaultSettlementHandleId", {}, ctx);
  },
  [HELPER_ACTION_TYPE.INVITE_GROUP_MEMBER]: (raw, ctx): void => {
    readUuid(raw, "groupId", { required: true }, ctx);
    readString(
      raw,
      "email",
      {
        required: true,
        trim: true,
        pattern: EMAIL_RE,
        patternMessage: "Invalid email",
      },
      ctx,
    );
  },
  [HELPER_ACTION_TYPE.CLOSE_BILLING_CYCLE]: (raw, ctx): void => {
    readUuid(raw, "groupId", { required: true }, ctx);
    readString(raw, "cycleSlug", { pattern: CYCLE_SLUG_RE }, ctx);
  },
  [HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS]: (raw, ctx): void => {
    readBool(raw, "autoIncludeInExpenses", ctx);
    if (raw.notificationPrefs !== undefined) {
      if (!isPlainObject(raw.notificationPrefs)) {
        ctx.issues.push("notificationPrefs: Expected object");
        return;
      }
      const prefsCtx: ValidationCtx = { issues: [], out: {} };
      for (const key of NOTIFICATION_BOOL_KEYS) {
        readBool(raw.notificationPrefs, key, prefsCtx);
      }
      readEnum(
        raw.notificationPrefs,
        "defaultSplitMethod",
        SPLIT_METHODS,
        false,
        prefsCtx,
      );
      for (const issue of prefsCtx.issues) {
        ctx.issues.push(`notificationPrefs.${issue}`);
      }
      ctx.out.notificationPrefs = prefsCtx.out;
    }
  },
  [HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE]: (raw, ctx): void => {
    readEnum(raw, "provider", HANDLE_PROVIDERS, true, ctx);
    readString(
      raw,
      "handle",
      { required: true, trim: true, min: 1, max: 120 },
      ctx,
    );
    readString(
      raw,
      "displayNote",
      { nullable: true, trim: true, max: 120 },
      ctx,
    );
    readBool(raw, "isDefault", ctx);
  },
  [HELPER_ACTION_TYPE.UPDATE_SETTLEMENT_HANDLE]: (raw, ctx): void => {
    readUuid(raw, "handleId", { required: true }, ctx);
    readEnum(raw, "provider", HANDLE_PROVIDERS, false, ctx);
    readString(raw, "handle", { trim: true, min: 1, max: 120 }, ctx);
    readString(
      raw,
      "displayNote",
      { nullable: true, trim: true, max: 120 },
      ctx,
    );
    readBool(raw, "isDefault", ctx);
  },
  [HELPER_ACTION_TYPE.SET_DEFAULT_SETTLEMENT_HANDLE]: (raw, ctx): void => {
    readUuid(raw, "handleId", { required: true }, ctx);
  },
});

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

  if (!isPlainObject(input.rawPayload)) {
    return {
      ok: false,
      reason: HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
      issues: ["Payload must be a JSON object."],
    };
  }

  const effectivePayload =
    entry.actionType === HELPER_ACTION_TYPE.UPDATE_EXPENSE
      ? {
          ...input.rawPayload,
          ...(input.rawPayload.expenseId === undefined &&
          typeof input.inspectedExpenseId === "string" &&
          UUID_RE.test(input.inspectedExpenseId.trim())
            ? { expenseId: input.inspectedExpenseId.trim() }
            : {}),
          ...(input.rawPayload.groupId === undefined &&
          UUID_RE.test(String(input.inspectedGroupId ?? input.activeGroupId ?? "").trim())
            ? { groupId: String(input.inspectedGroupId ?? input.activeGroupId).trim() }
            : {}),
        }
      : input.rawPayload;

  const payloadCtx: ValidationCtx = { issues: [], out: {} };
  ACTION_PAYLOAD_VALIDATORS[entry.actionType](effectivePayload, payloadCtx);
  if (payloadCtx.issues.length > 0) {
    return { ok: false, reason: HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD, issues: payloadCtx.issues };
  }

  if (!Array.isArray(input.previewFields) || input.previewFields.length > 12) {
    return {
      ok: false,
      reason: HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD,
      issues: ["previewFields: Must be an array of at most 12 items"],
    };
  }

  const previewFields: Array<{ label: string; value: string }> = [];
  const previewIssues: string[] = [];
  for (let i = 0; i < input.previewFields.length; i += 1) {
    const field = input.previewFields[i] as unknown;
    if (!isPlainObject(field)) { previewIssues.push(`${i}: Expected object`); continue; }
    if (Object.keys(field).some((k) => k !== "label" && k !== "value")) {
      previewIssues.push(`${i}: Unrecognized keys in preview field`);
      continue;
    }
    const label = typeof field.label === "string" ? field.label.trim() : "";
    const value = typeof field.value === "string" ? field.value.trim() : "";
    if (label.length < 1 || label.length > 80) previewIssues.push(`${i}.label: Must be 1-80 characters`);
    if (value.length < 1 || value.length > 200) previewIssues.push(`${i}.value: Must be 1-200 characters`);
    previewFields.push({ label, value });
  }

  if (previewIssues.length > 0) {
    return { ok: false, reason: HELPER_PROPOSAL_REJECT_REASON.INVALID_PAYLOAD, issues: previewIssues };
  }

  const targetEndpoint = entry.buildEndpoint(payloadCtx.out);
  const requestBody = entry.extractBody(payloadCtx.out);

  return {
    ok: true,
    proposal: {
      actionType: entry.actionType,
      title: entry.title,
      targetMethod: entry.targetMethod,
      targetEndpoint,
      confirmLabel: entry.confirmLabel,
      payloadJson: JSON.stringify(requestBody),
      previewFields,
    },
  };
}
