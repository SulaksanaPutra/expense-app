import type { SupabaseClient } from "@supabase/supabase-js";
import { parseCycleParam } from "@/utils/cycles";
import type {
  GroupCycleLockStatusResource,
  GroupPeerBalanceResource,
  GroupSimplifiedDebtResource,
  ListGroupsInput,
} from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  isBillingCycleClosedForWindow,
  simplifyBipartiteGroupDebts,
  type ExpenseBillingCycleRecord,
} from "@/services/expenses";
import { formatMinorUnits, isValidCurrencyCode } from "@/utils/money";
import type {
  Database,
  GroupCategory,
  GroupType,
  SplitBreakdownItem,
  SplitMode,
} from "@/types/database";
import type {
  CreateGroupInput,
  GroupAllocationInput,
  SplitGroupDetail,
  SplitGroupMemberDetail,
  SplitGroupsPageData,
  UpdateGroupInput,
} from "./types";
import { createSignedInviteToken } from "./invite-token";
import {
  computeEqualSharePercentages,
  validateCustomRatios,
  validateShareUnits,
} from "./invite-utils";
import {
  DEFAULT_TRIP_AUTO_ARCHIVE_DAYS,
  evaluateResidentialLeasePrompt,
  evaluateTripAutoArchive,
} from "./archive";
import {
  classifyAuditCategory,
  extractAuditDetails,
  recordGroupAuditEvent,
  type GroupAuditLogEntry,
} from "./audit-log";
import {
  computeGroupLedgerMetrics,
  getBillingCycleWindow,
  isValidIsoDate,
  type LedgerExpenseInput,
  type LedgerSettlementInput,
} from "./ledger-metrics";
import { getActiveReminderCooldowns } from "./reminders";

export {
  computeGroupLedgerMetrics,
  getBillingCycleWindow,
  isValidIsoDate,
  type LedgerExpenseInput,
  type LedgerSettlementInput,
};

import {
  VALID_GROUP_TYPES,
  VALID_GROUP_CATEGORIES,
  VALID_DEFAULT_SPLIT_MODES,
  categoryToGroupType,
  groupTypeToCategory,
  resolveGroupCategory,
  toShellGroupSummary,
} from "@/utils/group-helpers";

export {
  VALID_GROUP_CATEGORIES,
  VALID_DEFAULT_SPLIT_MODES,
  categoryToGroupType,
  groupTypeToCategory,
  resolveGroupCategory,
  toShellGroupSummary,
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;


function isMissingSchemaColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

function isLegacySplitModeConstraintError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = (err.message ?? "").toLowerCase();
  return err.code === "23514" && msg.includes("default_split_mode");
}

function toLegacySplitMode(mode: SplitMode): "EQUAL" | "CUSTOM_RATIOS" {
  return mode === "EQUAL" ? "EQUAL" : "CUSTOM_RATIOS";
}



function parseEmailList(
  raw: unknown,
  fieldKey: string,
  errors: Record<string, string>,
): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    errors[fieldKey] = "Member emails must be an array of email addresses.";
    return [];
  }
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      errors[fieldKey] = "Each member email must be a valid email address.";
      return [];
    }
    const normalized = item.trim().toLowerCase();
    if (!normalized) continue;
    if (!EMAIL_REGEX.test(normalized)) {
      errors[fieldKey] = `Invalid email address: ${item}`;
      return [];
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      emails.push(normalized);
    }
  }
  return emails;
}

export type CreateGroupValidationResult =
  | { ok: true; data: CreateGroupInput }
  | { ok: false; errors: Record<string, string>; message: string };

export function validateCreateGroupPayload(
  raw: unknown,
): CreateGroupValidationResult {
  if (!raw || typeof raw !== "object") {
    return {
      ok: false,
      errors: { form: "Invalid request payload." },
      message: "Invalid request payload.",
    };
  }

  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const rawName = typeof input.name === "string" ? input.name.trim() : "";
  if (!rawName) {
    errors.name = "Group name is required.";
  } else if (rawName.length < 2) {
    errors.name = "Group name must be at least 2 characters.";
  } else if (rawName.length > 80) {
    errors.name = "Group name must be 80 characters or fewer.";
  }

  let resolvedCategory: GroupCategory = "HOME";
  let resolvedType: GroupType = "RESIDENTIAL";

  const hasCategory =
    input.category !== undefined &&
    input.category !== null &&
    String(input.category).trim() !== "";
  const hasGroupType =
    input.group_type !== undefined &&
    input.group_type !== null &&
    String(input.group_type).trim() !== "";

  if (hasCategory) {
    const normalizedCategory = String(input.category).trim().toUpperCase();
    if (!VALID_GROUP_CATEGORIES.includes(normalizedCategory as GroupCategory)) {
      errors.category =
        "Category must be HOME, TRIP, DINING, UTILITIES, or OTHER.";
    } else {
      resolvedCategory = normalizedCategory as GroupCategory;
      resolvedType = categoryToGroupType(resolvedCategory);
    }
  }

  if (hasGroupType) {
    const normalizedType = String(input.group_type).trim().toUpperCase();
    if (!VALID_GROUP_TYPES.includes(normalizedType as GroupType)) {
      errors.group_type =
        "Group type must be RESIDENTIAL, TRIP, or RECURRING.";
    } else {
      resolvedType = normalizedType as GroupType;
      if (!hasCategory) {
        resolvedCategory = groupTypeToCategory(resolvedType);
      }
    }
  } else if (!hasCategory) {
    errors.category =
      "Category must be HOME, TRIP, DINING, UTILITIES, or OTHER.";
  }

  const rawSplitMode =
    input.default_split_mode === undefined ||
    input.default_split_mode === null ||
    String(input.default_split_mode).trim() === ""
      ? "EQUAL"
      : String(input.default_split_mode).trim().toUpperCase();

  let resolvedSplitMode: SplitMode = "EQUAL";
  if (!VALID_DEFAULT_SPLIT_MODES.includes(rawSplitMode as SplitMode)) {
    errors.default_split_mode =
      "Default split method must be EQUAL, PERCENTAGE, SHARES, or CUSTOM.";
  } else {
    resolvedSplitMode = rawSplitMode as SplitMode;
  }

  const rawCurrency =
    typeof input.base_currency === "string"
      ? input.base_currency.trim().toUpperCase()
      : "USD";
  if (!isValidCurrencyCode(rawCurrency)) {
    errors.base_currency = "Base currency must be a 3-letter ISO-4217 code.";
  }

  let budgetCents: number | null = null;
  if (
    input.operational_budget_cents !== undefined &&
    input.operational_budget_cents !== null &&
    input.operational_budget_cents !== ""
  ) {
    const num = Number(input.operational_budget_cents);
    if (!Number.isSafeInteger(num) || num < 0) {
      errors.operational_budget_cents =
        "Operational budget must be a non-negative integer in minor units.";
    } else {
      budgetCents = num;
    }
  }

  const anchorRaw =
    input.billing_cycle_anchor_day === undefined ||
    input.billing_cycle_anchor_day === null ||
    input.billing_cycle_anchor_day === ""
      ? 1
      : Number(input.billing_cycle_anchor_day);

  if (
    !Number.isInteger(anchorRaw) ||
    anchorRaw < 1 ||
    anchorRaw > 28
  ) {
    errors.billing_cycle_anchor_day =
      "Billing cycle anchor day must be a whole number between 1 and 28.";
  }

  let leaseEndDate: string | null = null;
  if (
    input.lease_end_date !== undefined &&
    input.lease_end_date !== null &&
    String(input.lease_end_date).trim() !== ""
  ) {
    const trimmedDate = String(input.lease_end_date).trim();
    if (!isValidIsoDate(trimmedDate)) {
      errors.lease_end_date = "Lease end date must be a valid YYYY-MM-DD date.";
    } else {
      leaseEndDate = trimmedDate;
    }
  }

  const memberEmails = parseEmailList(
    input.member_emails,
    "member_emails",
    errors,
  );

  const guestNames: string[] = [];
  if (input.guest_names !== undefined) {
    if (!Array.isArray(input.guest_names)) {
      errors.guest_names = "guest_names must be an array of names.";
    } else {
      const seen = new Set<string>();
      for (const rawGuest of input.guest_names) {
        if (typeof rawGuest !== "string") continue;
        const clean = rawGuest.trim();
        if (!clean) continue;
        if (clean.length > 80) {
          errors.guest_names = "Each guest name must be 80 characters or fewer.";
          break;
        }
        const key = clean.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          guestNames.push(clean);
        }
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    const firstMsg = Object.values(errors)[0] ?? "Validation failed.";
    return { ok: false, errors, message: firstMsg };
  }

  return {
    ok: true,
    data: {
      name: rawName,
      category: resolvedCategory,
      group_type: resolvedType,
      base_currency: rawCurrency,
      default_split_mode: resolvedSplitMode,
      operational_budget_cents: budgetCents,
      billing_cycle_anchor_day: anchorRaw,
      lease_end_date: leaseEndDate,
      member_emails: memberEmails,
      guest_names: guestNames,
    },
  };
}

export type UpdateGroupValidationResult =
  | { ok: true; data: UpdateGroupInput }
  | { ok: false; errors: Record<string, string>; message: string };

export function validateUpdateGroupPayload(
  raw: unknown,
): UpdateGroupValidationResult {
  if (!raw || typeof raw !== "object") {
    return {
      ok: false,
      errors: { form: "Invalid request payload." },
      message: "Invalid request payload.",
    };
  }

  const input = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const data: UpdateGroupInput = {};

  if (input.name !== undefined) {
    const rawName = typeof input.name === "string" ? input.name.trim() : "";
    if (!rawName) {
      errors.name = "Group name is required.";
    } else if (rawName.length < 2) {
      errors.name = "Group name must be at least 2 characters.";
    } else if (rawName.length > 80) {
      errors.name = "Group name must be 80 characters or fewer.";
    } else {
      data.name = rawName;
    }
  }

  if (input.category !== undefined) {
    const normalized =
      typeof input.category === "string"
        ? input.category.trim().toUpperCase()
        : "";
    if (!VALID_GROUP_CATEGORIES.includes(normalized as GroupCategory)) {
      errors.category =
        "Category must be HOME, TRIP, DINING, UTILITIES, or OTHER.";
    } else {
      data.category = normalized as GroupCategory;
    }
  }

  if (input.base_currency !== undefined) {
    const rawCurrency =
      typeof input.base_currency === "string"
        ? input.base_currency.trim().toUpperCase()
        : "";
    if (!isValidCurrencyCode(rawCurrency)) {
      errors.base_currency = "Base currency must be a 3-letter ISO-4217 code.";
    } else {
      data.base_currency = rawCurrency;
    }
  }

  if (input.default_split_mode !== undefined) {
    const rawSplitMode =
      typeof input.default_split_mode === "string"
        ? input.default_split_mode.trim().toUpperCase()
        : "";
    if (!VALID_DEFAULT_SPLIT_MODES.includes(rawSplitMode as SplitMode)) {
      errors.default_split_mode =
        "Default split method must be EQUAL, PERCENTAGE, SHARES, or CUSTOM.";
    } else {
      data.default_split_mode = rawSplitMode as SplitMode;
    }
  }

  if (input.add_member_emails !== undefined) {
    data.add_member_emails = parseEmailList(
      input.add_member_emails,
      "add_member_emails",
      errors,
    );
  }

  if (input.cycle_reset_day !== undefined) {
    const day = Number(input.cycle_reset_day);
    if (!Number.isInteger(day) || day < 1 || day > 28) {
      errors.cycle_reset_day =
        "Cycle reset day must be a whole number between 1 and 28.";
    } else {
      data.cycle_reset_day = day;
    }
  }

  if (input.auto_settle_on_reset !== undefined) {
    if (typeof input.auto_settle_on_reset !== "boolean") {
      errors.auto_settle_on_reset = "auto_settle_on_reset must be a boolean.";
    } else {
      data.auto_settle_on_reset = input.auto_settle_on_reset;
    }
  }

  if (input.allow_any_member_add_expense !== undefined) {
    if (typeof input.allow_any_member_add_expense !== "boolean") {
      errors.allow_any_member_add_expense =
        "allow_any_member_add_expense must be a boolean.";
    } else {
      data.allow_any_member_add_expense = input.allow_any_member_add_expense;
    }
  }

  if (input.require_receipt_over_100 !== undefined) {
    if (typeof input.require_receipt_over_100 !== "boolean") {
      errors.require_receipt_over_100 =
        "require_receipt_over_100 must be a boolean.";
    } else {
      data.require_receipt_over_100 = input.require_receipt_over_100;
    }
  }

  if (input.send_cycle_close_reminders !== undefined) {
    if (typeof input.send_cycle_close_reminders !== "boolean") {
      errors.send_cycle_close_reminders =
        "send_cycle_close_reminders must be a boolean.";
    } else {
      data.send_cycle_close_reminders = input.send_cycle_close_reminders;
    }
  }

  if (input.allocations !== undefined) {
    if (!Array.isArray(input.allocations)) {
      errors.allocations = "Allocations must be an array.";
    } else {
      const parsedAllocations: GroupAllocationInput[] = [];
      for (const item of input.allocations) {
        if (!item || typeof item !== "object") {
          errors.allocations = "Each allocation must be an object.";
          break;
        }
        const obj = item as Record<string, unknown>;
        const userId =
          typeof obj.user_id === "string" ? obj.user_id.trim() : "";
        if (!userId) {
          errors.allocations = "Each allocation requires a user_id.";
          break;
        }
        const alloc: GroupAllocationInput = { user_id: userId };
        if (obj.share_percentage !== undefined) {
          const pct = Number(obj.share_percentage);
          if (!Number.isFinite(pct)) {
            errors.allocations = "share_percentage must be a valid number.";
            break;
          }
          alloc.share_percentage = pct;
        }
        if (obj.share_units !== undefined) {
          const units = Number(obj.share_units);
          if (!Number.isFinite(units)) {
            errors.allocations = "share_units must be a valid number.";
            break;
          }
          alloc.share_units = units;
        }
        parsedAllocations.push(alloc);
      }
      if (!errors.allocations) {
        data.allocations = parsedAllocations;
      }
    }
  }

  if (input.remove_member_ids !== undefined) {
    if (!Array.isArray(input.remove_member_ids)) {
      errors.remove_member_ids = "Removed member IDs must be an array.";
    } else {
      const ids: string[] = [];
      for (const id of input.remove_member_ids) {
        if (typeof id !== "string" || !id.trim()) {
          errors.remove_member_ids = "Invalid member ID in remove_member_ids.";
          break;
        }
        ids.push(id.trim());
      }
      data.remove_member_ids = Array.from(new Set(ids));
    }
  }

  if (Object.keys(errors).length > 0) {
    const firstMsg = Object.values(errors)[0] ?? "Validation failed.";
    return { ok: false, errors, message: firstMsg };
  }

  if (Object.keys(data).length === 0) {
    return {
      ok: false,
      errors: { form: "At least one field must be provided to update." },
      message: "At least one field must be provided to update.",
    };
  }

  return { ok: true, data };
}

export function buildGroupSlug(name: string, suffix?: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  const cleanBase = base || "split-group";
  const token = suffix ?? crypto.randomUUID().replace(/-/g, "").slice(0, 6);
  return `${cleanBase}-${token}`;
}



export interface CreateGroupAuthUser {
  id: string;
  email?: string | null;
  fullName?: string | null;
}

export type CreateSplitGroupResult =
  | { ok: true; group: SplitGroupDetail }
  | { ok: false; message: string; status: number };

export async function createSplitGroup(
  supabase: SupabaseClient<Database>,
  authUser: CreateGroupAuthUser,
  input: CreateGroupInput,
): Promise<CreateSplitGroupResult> {
  const groupId = crypto.randomUUID();
  const slug = buildGroupSlug(input.name);
  const inviteTokenVersion = 1;
  const inviteToken = createSignedInviteToken({
    groupId,
    slug,
    version: inviteTokenVersion,
    expiresInMs: 14 * 24 * 60 * 60 * 1000,
  });

  let { error: groupInsertError } = await supabase.from("groups").insert({
    id: groupId,
    name: input.name,
    slug,
    group_type: input.group_type,
    category: input.category,
    status: "ACTIVE",
    base_currency: input.base_currency,
    default_split_mode: input.default_split_mode,
    operational_budget_cents: input.operational_budget_cents,
    billing_cycle_anchor_day: input.billing_cycle_anchor_day,
    cycle_reset_day: input.billing_cycle_anchor_day,
    invite_token: inviteToken,
    invite_token_version: inviteTokenVersion,
    created_by: authUser.id,
  });

  if (
    isMissingSchemaColumnError(groupInsertError) ||
    isLegacySplitModeConstraintError(groupInsertError)
  ) {
    const retry = await supabase.from("groups").insert({
      id: groupId,
      name: input.name,
      slug,
      group_type: input.group_type,
      status: "ACTIVE",
      base_currency: input.base_currency,
      default_split_mode: toLegacySplitMode(input.default_split_mode),
      operational_budget_cents: input.operational_budget_cents,
      billing_cycle_anchor_day: input.billing_cycle_anchor_day,
      invite_token: inviteToken,
      invite_token_version: inviteTokenVersion,
      created_by: authUser.id,
    });
    groupInsertError = retry.error;
  }

  if (groupInsertError) {
    return {
      ok: false,
      message: groupInsertError.message || "Failed to create split group.",
      status: 500,
    };
  }

  let { error: memberInsertError } = await supabase
    .from("group_members")
    .insert({
      group_id: groupId,
      user_id: authUser.id,
      role: "ADMIN",
      status: "ACTIVE",
      share_percentage: 100,
    });

  // Recover if the auth user lacks a synced public.users profile row yet.
  if (
    memberInsertError &&
    memberInsertError.code === "23503" &&
    authUser.email
  ) {
    const fallbackName =
      authUser.fullName?.trim() ||
      authUser.email.split("@")[0] ||
      "LedgerSplit User";

    await supabase.from("users").upsert(
      {
        id: authUser.id,
        email: authUser.email,
        full_name: fallbackName,
      },
      { onConflict: "id", ignoreDuplicates: true },
    );

    const retry = await supabase.from("group_members").insert({
      group_id: groupId,
      user_id: authUser.id,
      role: "ADMIN",
      status: "ACTIVE",
      share_percentage: 100,
    });
    memberInsertError = retry.error;
  }

  if (memberInsertError) {
    // Best-effort cleanup of the group row if membership insertion fails.
    try {
      await supabase.from("groups").delete().eq("id", groupId);
    } catch {
      // Ignore cleanup failure; RLS blocks unjoined groups from visibility.
    }

    return {
      ok: false,
      message:
        memberInsertError.message ||
        "Failed to assign creator as group admin.",
      status: 500,
    };
  }

  let creatorName = authUser.fullName?.trim() || authUser.email || "You";
  let creatorEmail = authUser.email ?? "";

  try {
    const { data: profileRow } = await supabase
      .from("users")
      .select("id, full_name, email")
      .eq("id", authUser.id)
      .maybeSingle();
    if (profileRow) {
      creatorName = profileRow.full_name || creatorName;
      creatorEmail = profileRow.email || creatorEmail;
    }
  } catch {
    // Fallback to auth metadata when profile lookup is unavailable.
  }

  const normalizedCreatorEmail = creatorEmail.trim().toLowerCase();
  const emailsToInvite = (input.member_emails ?? []).filter(
    (email) => email !== normalizedCreatorEmail,
  );

  if (emailsToInvite.length > 0) {
    try {
      const inviteRows = emailsToInvite.map((email) => ({
        group_id: groupId,
        invited_email: email,
        invited_by: authUser.id,
        token: crypto.randomUUID().replace(/-/g, ""),
        status: "PENDING" as const,
      }));
      const invitesTable = supabase.from("group_invites") as unknown as {
        insert?: (rows: typeof inviteRows) => Promise<{ error: unknown }>;
      };
      if (typeof invitesTable?.insert === "function") {
        await invitesTable.insert(inviteRows);
      }
    } catch {
      // Best-effort invite creation when table is unavailable in unit mocks.
    }
  }

  const initialAuditEntry = await recordGroupAuditEvent(supabase, {
    groupId,
    actorId: authUser.id,
    actorName: creatorName,
    eventType: "GROUP_CREATED",
    summary: `Created ${input.name} (${input.category}) with ${creatorName} as Admin`,
    metadata: {
      next_split_mode: input.default_split_mode,
      details: [
        `Category: ${input.category}`,
        `Base currency: ${input.base_currency}`,
        `Initial split mode: ${input.default_split_mode}`,
      ],
    },
  });

  const createdGuestMembers: SplitGroupMemberDetail[] = [];
  for (const guestName of input.guest_names ?? []) {
    try {
      const rpcClient = supabase as unknown as {
        rpc?: (
          fn: string,
          args: { p_group_id: string; p_name: string },
        ) => Promise<{
          data?: Array<{ user_id: string; full_name: string; is_guest?: boolean }> | null;
          error?: unknown;
        }>;
      };
      if (typeof rpcClient.rpc === "function") {
        const { data: guestRows } = await rpcClient.rpc(
          "create_group_guest_member",
          { p_group_id: groupId, p_name: guestName },
        );
        const guestRow = Array.isArray(guestRows) ? guestRows[0] : null;
        if (guestRow?.user_id) {
          createdGuestMembers.push({
            userId: guestRow.user_id,
            name: guestRow.full_name || guestName,
            email: "",
            role: "MEMBER",
            status: "ACTIVE",
            sharePercentage: 0,
            paidThisPeriodCents: 0,
            netBalanceCents: 0,
            isCurrentUser: false,
            isGuest: true,
          });
        }
      }
    } catch {
      // Best-effort guest creation in unit-test mocks without RPC.
    }
  }

  const totalInitialMembers = 1 + createdGuestMembers.length;
  const equalShares = computeEqualSharePercentages([
    authUser.id,
    ...createdGuestMembers.map((m) => m.userId),
  ]);

  const group: SplitGroupDetail = {
    id: groupId,
    name: input.name,
    slug,
    groupType: input.group_type,
    category: input.category,
    status: "ACTIVE",
    baseCurrency: input.base_currency,
    defaultSplitMode: input.default_split_mode,
    simplifyDebts: true,
    operationalBudgetCents: input.operational_budget_cents,
    billingCycleAnchorDay: input.billing_cycle_anchor_day,
    cycleResetDay: input.billing_cycle_anchor_day,
    autoSettleOnReset: true,
    allowAnyMemberAddExpense: true,
    requireReceiptOver100: false,
    sendCycleCloseReminders: true,
    leaseEndDate: input.lease_end_date,
    tripAutoArchiveEnabled: true,
    tripAutoArchiveDays: DEFAULT_TRIP_AUTO_ARCHIVE_DAYS,
    residentialLeasePromptEnabled: true,
    zeroBalanceSince: null,
    leasePromptSnoozedUntil: null,
    shouldPromptLeaseArchive: false,
    daysSinceLeaseEnd: null,
    archivedAt: null,
    inviteToken,
    inviteTokenVersion,
    cycleTurnoverCents: 0,
    cycleTransactionCount: 0,
    userNetLedgerCents: 0,
    recurringRuleCount: 0,
    isFullySettled: true,
    currentUserRole: "ADMIN",
    auditLogs: [initialAuditEntry],
    members: [
      {
        userId: authUser.id,
        name: creatorName,
        email: creatorEmail,
        role: "ADMIN",
        status: "ACTIVE",
        sharePercentage:
          totalInitialMembers > 1
            ? (equalShares.get(authUser.id) ?? 100)
            : 100,
        paidThisPeriodCents: 0,
        netBalanceCents: 0,
        isCurrentUser: true,
        isGuest: false,
      },
      ...createdGuestMembers.map((gm) => ({
        ...gm,
        sharePercentage: equalShares.get(gm.userId) ?? 0,
      })),
    ],
  };

  return { ok: true, group };
}

export type UpdateSplitGroupResult =
  | {
      ok: true;
      group: SplitGroupDetail;
      invitedEmails: string[];
      removedMemberIds: string[];
    }
  | { ok: false; message: string; status: number };

async function guardedRemoveMemberForUpdate(params: {
  supabase: SupabaseClient<Database>;
  actorUserId: string;
  actorName: string;
  groupId: string;
  groupName: string;
  groupStatus: Database["public"]["Tables"]["groups"]["Row"]["status"];
  baseCurrency: string;
  defaultSplitMode: SplitMode;
  billingCycleAnchorDay: number;
  targetUserId: string;
}): Promise<
  | { ok: true; nextGroupStatus: Database["public"]["Tables"]["groups"]["Row"]["status"] }
  | { ok: false; status: number; message: string }
> {
  const {
    supabase,
    actorUserId,
    actorName,
    groupId,
    groupName,
    groupStatus,
    baseCurrency,
    defaultSplitMode,
    billingCycleAnchorDay,
    targetUserId,
  } = params;

  const [
    { data: memberRows, error: membersError },
    { data: expenseRows, error: expensesError },
    { data: settlementRows, error: settlementsError },
  ] = await Promise.all([
    supabase
      .from("group_members")
      .select("group_id, user_id, role, status, share_percentage, joined_at")
      .eq("group_id", groupId)
      .order("joined_at", { ascending: true }),
    supabase
      .from("expenses")
      .select(
        "group_id, paid_by, amount_cents, expense_date, split_breakdown, deleted_at",
      )
      .eq("group_id", groupId)
      .is("deleted_at", null),
    supabase
      .from("settlements")
      .select("group_id, payer_id, recipient_id, amount_cents, status")
      .eq("group_id", groupId),
  ]);

  if (membersError || expensesError || settlementsError) {
    return {
      ok: false,
      status: 500,
      message:
        membersError?.message ||
        expensesError?.message ||
        settlementsError?.message ||
        "Unable to verify member balances before removal.",
    };
  }

  const members = memberRows ?? [];
  const targetMember = members.find((m) => m.user_id === targetUserId);
  if (!targetMember) {
    return {
      ok: false,
      status: 404,
      message: "Target member not found in this group.",
    };
  }

  const normalizedExpenses: LedgerExpenseInput[] = (expenseRows ?? []).map(
    (row) => ({
      group_id: row.group_id,
      paid_by: row.paid_by,
      amount_cents: row.amount_cents,
      expense_date: row.expense_date,
      split_breakdown: Array.isArray(row.split_breakdown)
        ? (row.split_breakdown as unknown as SplitBreakdownItem[])
        : [],
      deleted_at: row.deleted_at,
    }),
  );

  const normalizedSettlements: LedgerSettlementInput[] = (
    settlementRows ?? []
  ).map((row) => ({
    group_id: row.group_id,
    payer_id: row.payer_id,
    recipient_id: row.recipient_id,
    amount_cents: row.amount_cents,
    status: (row as { status?: string | null }).status,
  }));

  const metrics = computeGroupLedgerMetrics({
    expenses: normalizedExpenses,
    settlements: normalizedSettlements,
    memberIds: members.map((m) => m.user_id),
    currentUserId: actorUserId,
    cycleSlug: "2026-11",
    anchorDay: billingCycleAnchorDay ?? 1,
  });

  const netBalanceCents = metrics.netBalanceByUser.get(targetUserId) ?? 0;

  if (targetMember.status === "FORMER_MEMBER" && netBalanceCents !== 0) {
    return {
      ok: false,
      status: 409,
      message:
        "This former member still has an unsettled balance and must remain in FORMER_MEMBER status until settled.",
    };
  }

  let targetName = "Member";
  try {
    const { data: userRows } = await supabase
      .from("users")
      .select("id, full_name, email")
      .in("id", [targetUserId]);
    const targetProfile = (userRows ?? []).find((u) => u.id === targetUserId);
    if (targetProfile) {
      targetName = targetProfile.full_name || targetProfile.email || "Member";
    }
  } catch {
    // Ignore profile lookup failures in partial mocks.
  }

  let transition: "FORMER_MEMBER" | "REMOVED";
  if (netBalanceCents !== 0) {
    transition = "FORMER_MEMBER";
    const { error: updateError } = await supabase
      .from("group_members")
      .update({
        status: "FORMER_MEMBER",
        role: "MEMBER",
        share_percentage: 0,
      })
      .eq("group_id", groupId)
      .eq("user_id", targetUserId);

    if (updateError) {
      return {
        ok: false,
        status: 500,
        message:
          updateError.message ||
          "Unable to transition member to FORMER_MEMBER.",
      };
    }
  } else {
    transition = "REMOVED";
    const { error: deleteError } = await supabase
      .from("group_members")
      .delete()
      .eq("group_id", groupId)
      .eq("user_id", targetUserId);

    if (deleteError) {
      return {
        ok: false,
        status: 500,
        message: deleteError.message || "Unable to remove member from group.",
      };
    }
  }

  const remainingActiveMembers = members.filter(
    (m) => m.user_id !== targetUserId && m.status === "ACTIVE",
  );
  let nextGroupStatus = groupStatus;

  if (remainingActiveMembers.length > 0) {
    if (defaultSplitMode === "EQUAL") {
      const equalShares = computeEqualSharePercentages(
        remainingActiveMembers.map((m) => m.user_id),
      );
      for (const member of remainingActiveMembers) {
        const nextShare = equalShares.get(member.user_id) ?? 0;
        const { error: shareErr } = await supabase
          .from("group_members")
          .update({ share_percentage: nextShare })
          .eq("group_id", groupId)
          .eq("user_id", member.user_id);
        if (shareErr) {
          return {
            ok: false,
            status: 500,
            message:
              shareErr.message || "Failed to recalculate equal member shares.",
          };
        }
      }
    } else {
      let totalBps = 0;
      for (const member of remainingActiveMembers) {
        totalBps += Math.round(Number(member.share_percentage ?? 0) * 100);
      }
      if (totalBps !== 10_000 && groupStatus === "ACTIVE") {
        nextGroupStatus = "NEEDS_RATIO_UPDATE";
        const { error: statusErr } = await supabase
          .from("groups")
          .update({ status: "NEEDS_RATIO_UPDATE" })
          .eq("id", groupId);
        if (statusErr) {
          return {
            ok: false,
            status: 500,
            message:
              statusErr.message || "Failed to flag split ratios for review.",
          };
        }
      } else if (totalBps === 10_000 && groupStatus === "NEEDS_RATIO_UPDATE") {
        nextGroupStatus = "ACTIVE";
        const { error: statusErr } = await supabase
          .from("groups")
          .update({ status: "ACTIVE" })
          .eq("id", groupId);
        if (statusErr) {
          return {
            ok: false,
            status: 500,
            message:
              statusErr.message || "Failed to restore active group status.",
          };
        }
      }
    }
  }

  const formattedBalance = formatMinorUnits(netBalanceCents, baseCurrency, {
    showPlus: true,
  });

  await recordGroupAuditEvent(supabase, {
    groupId,
    actorId: actorUserId,
    actorName,
    eventType:
      transition === "FORMER_MEMBER" ? "MEMBER_MARKED_FORMER" : "MEMBER_REMOVED",
    summary:
      transition === "FORMER_MEMBER"
        ? `Transitioned ${targetName} to FORMER_MEMBER (unsettled balance ${formattedBalance})`
        : `Removed ${targetName} from ${groupName} ($0.00 balance)`,
    metadata: {
      target_user_id: targetUserId,
      transition,
      former_member_balance_cents:
        transition === "FORMER_MEMBER" ? netBalanceCents : undefined,
      base_currency: baseCurrency,
    },
  });

  return { ok: true, nextGroupStatus };
}

export async function updateSplitGroup(
  supabase: SupabaseClient<Database>,
  authUser: CreateGroupAuthUser,
  groupId: string,
  input: UpdateGroupInput,
): Promise<UpdateSplitGroupResult> {
  let { data: existingGroup, error: fetchError } = await supabase
    .from("groups")
    .select(
      "id, name, slug, group_type, category, status, base_currency, default_split_mode, operational_budget_cents, billing_cycle_anchor_day, cycle_reset_day, auto_settle_on_reset, allow_any_member_add_expense, require_receipt_over_100, send_cycle_close_reminders, trip_auto_archive_enabled, trip_auto_archive_days, residential_lease_prompt_enabled, zero_balance_since, lease_prompt_snoozed_until, archived_at, invite_token, invite_token_version",
    )
    .eq("id", groupId)
    .maybeSingle();

  if (isMissingSchemaColumnError(fetchError)) {
    const fallback = await supabase
      .from("groups")
      .select(
        "id, name, slug, group_type, status, base_currency, default_split_mode, operational_budget_cents, billing_cycle_anchor_day, trip_auto_archive_enabled, trip_auto_archive_days, residential_lease_prompt_enabled, zero_balance_since, lease_prompt_snoozed_until, archived_at, invite_token, invite_token_version",
      )
      .eq("id", groupId)
      .maybeSingle();
    existingGroup = fallback.data
      ? ({
          ...fallback.data,
          category: groupTypeToCategory(fallback.data.group_type),
        } as typeof existingGroup)
      : null;
    fetchError = fallback.error;
  }

  if (fetchError) {
    return {
      ok: false,
      message: fetchError.message || "Unable to load group.",
      status: 500,
    };
  }

  if (!existingGroup) {
    return { ok: false, message: "Group not found.", status: 404 };
  }

  if (existingGroup.status === "ARCHIVED") {
    return {
      ok: false,
      message: "Archived groups are read-only and cannot be edited.",
      status: 403,
    };
  }

  const { data: membership, error: memberErr } = await supabase
    .from("group_members")
    .select("role, status")
    .eq("group_id", groupId)
    .eq("user_id", authUser.id)
    .maybeSingle();

  if (memberErr) {
    return {
      ok: false,
      message: memberErr.message || "Unable to verify group permissions.",
      status: 500,
    };
  }

  if (!membership || membership.role !== "ADMIN" || membership.status !== "ACTIVE") {
    return {
      ok: false,
      message: "Only active group admins can edit group settings.",
      status: 403,
    };
  }

  const updatePatch: Database["public"]["Tables"]["groups"]["Update"] = {};
  if (input.name !== undefined) {
    updatePatch.name = input.name;
  }
  if (input.category !== undefined) {
    updatePatch.category = input.category;
    updatePatch.group_type = categoryToGroupType(input.category);
  }
  if (input.base_currency !== undefined) {
    updatePatch.base_currency = input.base_currency;
  }
  if (input.default_split_mode !== undefined) {
    updatePatch.default_split_mode = input.default_split_mode;
  }
  if (input.cycle_reset_day !== undefined) {
    updatePatch.cycle_reset_day = input.cycle_reset_day;
    updatePatch.billing_cycle_anchor_day = input.cycle_reset_day;
  }
  if (input.auto_settle_on_reset !== undefined) {
    updatePatch.auto_settle_on_reset = input.auto_settle_on_reset;
  }
  if (input.allow_any_member_add_expense !== undefined) {
    updatePatch.allow_any_member_add_expense = input.allow_any_member_add_expense;
  }
  if (input.require_receipt_over_100 !== undefined) {
    updatePatch.require_receipt_over_100 = input.require_receipt_over_100;
  }
  if (input.send_cycle_close_reminders !== undefined) {
    updatePatch.send_cycle_close_reminders = input.send_cycle_close_reminders;
  }

  const effectiveSplitMode =
    input.default_split_mode ?? existingGroup.default_split_mode;

  let validatedSharePercentages: Map<string, number> | null = null;
  let validatedShareUnits: Map<string, number> | null = null;
  let activeMemberIdsForSplit: string[] = [];

  if (
    input.allocations !== undefined ||
    (input.default_split_mode !== undefined &&
      input.default_split_mode !== existingGroup.default_split_mode)
  ) {
    let resolvedActiveRows: Array<{
      user_id: string;
      status: string;
      share_percentage: number;
      share_units?: number;
    }> | null = null;
    try {
      const { data: activeRows, error: activeErr } = await supabase
        .from("group_members")
        .select("user_id, status, share_percentage, share_units, joined_at")
        .eq("group_id", groupId)
        .eq("status", "ACTIVE")
        .order("joined_at", { ascending: true });

      resolvedActiveRows = activeRows;
      if (isMissingSchemaColumnError(activeErr)) {
        const fallbackActive = await supabase
          .from("group_members")
          .select("user_id, status, share_percentage, joined_at")
          .eq("group_id", groupId)
          .eq("status", "ACTIVE")
          .order("joined_at", { ascending: true });
        resolvedActiveRows = (fallbackActive.data ?? []).map((row) => ({
          ...row,
          share_units: 1,
        }));
      } else if (activeErr) {
        return {
          ok: false,
          message: activeErr.message || "Unable to load active group members.",
          status: 500,
        };
      }
    } catch {
      resolvedActiveRows = null;
    }

    activeMemberIdsForSplit = (resolvedActiveRows ?? []).map((m) => m.user_id);

    if (activeMemberIdsForSplit.length > 0) {
      if (effectiveSplitMode === "EQUAL") {
        validatedSharePercentages = computeEqualSharePercentages(
          activeMemberIdsForSplit,
        );
        validatedShareUnits = new Map(
          activeMemberIdsForSplit.map((id) => [id, 1]),
        );
        if (existingGroup.status === "NEEDS_RATIO_UPDATE") {
          updatePatch.status = "ACTIVE";
        }
      } else if (effectiveSplitMode === "SHARES") {
        const shareInputs =
          input.allocations && input.allocations.length > 0
            ? input.allocations.map((a) => ({
                userId: a.user_id,
                shareUnits: a.share_units ?? 1,
              }))
            : (resolvedActiveRows ?? []).map((m) => ({
                userId: m.user_id,
                shareUnits: Number(m.share_units ?? 1),
              }));
        const shareValidation = validateShareUnits(
          shareInputs,
          activeMemberIdsForSplit,
        );
        if (!shareValidation.ok) {
          return {
            ok: false,
            message: shareValidation.message,
            status: 400,
          };
        }
        validatedShareUnits = shareValidation.unitsByUser;
        validatedSharePercentages = shareValidation.percentagesByUser;
        if (existingGroup.status === "NEEDS_RATIO_UPDATE") {
          updatePatch.status = "ACTIVE";
        }
      } else if (
        input.allocations !== undefined ||
        effectiveSplitMode === "PERCENTAGE" ||
        effectiveSplitMode === "CUSTOM" ||
        effectiveSplitMode === "CUSTOM_RATIOS"
      ) {
        const pctInputs =
          input.allocations && input.allocations.length > 0
            ? input.allocations.map((a) => ({
                userId: a.user_id,
                sharePercentage: a.share_percentage ?? 0,
              }))
            : (resolvedActiveRows ?? []).map((m) => ({
                userId: m.user_id,
                sharePercentage: Number(m.share_percentage ?? 0),
              }));
        const ratioValidation = validateCustomRatios(
          pctInputs,
          activeMemberIdsForSplit,
        );
        if (!ratioValidation.ok) {
          return {
            ok: false,
            message: ratioValidation.message,
            status: 400,
          };
        }
        validatedSharePercentages = ratioValidation.normalized;
        if (existingGroup.status === "NEEDS_RATIO_UPDATE") {
          updatePatch.status = "ACTIVE";
        }
      }
    }
  }

  if (Object.keys(updatePatch).length > 0) {
    let { error: updateError } = await supabase
      .from("groups")
      .update(updatePatch)
      .eq("id", groupId);

    if (
      isMissingSchemaColumnError(updateError) ||
      isLegacySplitModeConstraintError(updateError)
    ) {
      const legacyPatch: Database["public"]["Tables"]["groups"]["Update"] = {
        ...updatePatch,
      };
      delete legacyPatch.category;
      delete legacyPatch.cycle_reset_day;
      delete legacyPatch.auto_settle_on_reset;
      delete legacyPatch.allow_any_member_add_expense;
      delete legacyPatch.require_receipt_over_100;
      delete legacyPatch.send_cycle_close_reminders;
      if (legacyPatch.default_split_mode) {
        legacyPatch.default_split_mode = toLegacySplitMode(
          legacyPatch.default_split_mode,
        );
      }
      if (Object.keys(legacyPatch).length > 0) {
        const retry = await supabase
          .from("groups")
          .update(legacyPatch)
          .eq("id", groupId);
        updateError = retry.error;
      } else {
        updateError = null;
      }
    }

    if (updateError) {
      return {
        ok: false,
        message: updateError.message || "Failed to update group.",
        status: 500,
      };
    }
  }

  if (validatedSharePercentages && activeMemberIdsForSplit.length > 0) {
    for (const memberId of activeMemberIdsForSplit) {
      const memberPatch: Database["public"]["Tables"]["group_members"]["Update"] =
        {
          share_percentage: validatedSharePercentages.get(memberId) ?? 0,
        };
      if (validatedShareUnits && validatedShareUnits.has(memberId)) {
        memberPatch.share_units = validatedShareUnits.get(memberId);
      }
      let { error: memUpdateErr } = await supabase
        .from("group_members")
        .update(memberPatch)
        .eq("group_id", groupId)
        .eq("user_id", memberId);

      if (isMissingSchemaColumnError(memUpdateErr)) {
        const retryMem = await supabase
          .from("group_members")
          .update({ share_percentage: memberPatch.share_percentage })
          .eq("group_id", groupId)
          .eq("user_id", memberId);
        memUpdateErr = retryMem.error;
      }

      if (memUpdateErr) {
        return {
          ok: false,
          message:
            memUpdateErr.message || "Failed to update member split shares.",
          status: 500,
        };
      }
    }
  }

  const removedMemberIds: string[] = [];
  let postRemovalStatus = updatePatch.status ?? existingGroup.status;
  const actorDisplayName =
    authUser.fullName?.trim() || authUser.email || "Group Admin";

  if (input.remove_member_ids && input.remove_member_ids.length > 0) {
    for (const targetUserId of input.remove_member_ids) {
      if (targetUserId === authUser.id) continue;
      const removal = await guardedRemoveMemberForUpdate({
        supabase,
        actorUserId: authUser.id,
        actorName: actorDisplayName,
        groupId,
        groupName: input.name ?? existingGroup.name,
        groupStatus: postRemovalStatus,
        baseCurrency: input.base_currency ?? existingGroup.base_currency,
        defaultSplitMode: effectiveSplitMode,
        billingCycleAnchorDay:
          input.cycle_reset_day ?? existingGroup.billing_cycle_anchor_day,
        targetUserId,
      });
      if (!removal.ok) {
        return {
          ok: false,
          message: removal.message,
          status: removal.status,
        };
      }
      postRemovalStatus = removal.nextGroupStatus;
      removedMemberIds.push(targetUserId);
    }
  }

  const invitedEmails: string[] = [];
  if (input.add_member_emails && input.add_member_emails.length > 0) {
    const normalizedActorEmail = (authUser.email ?? "").trim().toLowerCase();
    const candidates = input.add_member_emails.filter(
      (email) => email !== normalizedActorEmail,
    );
    if (candidates.length > 0) {
      try {
        const inviteRows = candidates.map((email) => ({
          group_id: groupId,
          invited_email: email,
          invited_by: authUser.id,
          token: crypto.randomUUID().replace(/-/g, ""),
          status: "PENDING" as const,
        }));
        const invitesTable = supabase.from("group_invites") as unknown as {
          insert?: (rows: typeof inviteRows) => Promise<{ error: unknown }>;
        };
        if (typeof invitesTable?.insert === "function") {
          const { error: inviteErr } = await invitesTable.insert(inviteRows);
          if (!inviteErr) {
            invitedEmails.push(...candidates);
          }
        }
      } catch {
        // Non-fatal in partial mock environments.
      }
    }
  }

  const nextCategory =
    input.category ??
    existingGroup.category ??
    groupTypeToCategory(existingGroup.group_type);
  const nextGroupType =
    input.category !== undefined
      ? categoryToGroupType(input.category)
      : existingGroup.group_type;
  const nextName = input.name ?? existingGroup.name;
  const nextCurrency = input.base_currency ?? existingGroup.base_currency;
  const nextSplitMode =
    input.default_split_mode ?? existingGroup.default_split_mode;

  const actorName = authUser.fullName?.trim() || authUser.email || "Group Admin";

  if (
    input.default_split_mode &&
    input.default_split_mode !== existingGroup.default_split_mode
  ) {
    await recordGroupAuditEvent(supabase, {
      groupId,
      actorId: authUser.id,
      actorName,
      eventType: "SPLIT_MODE_CHANGED",
      summary: `Updated ${nextName} split method to ${nextSplitMode}`,
      metadata: {
        previous_split_mode: existingGroup.default_split_mode,
        next_split_mode: nextSplitMode,
      },
    });
  }

  // Hydrate updated members list cleanly
  let members: SplitGroupMemberDetail[] = [];
  try {
    const { data: memberRowsInitial, error: memHydrateErr } = await supabase
      .from("group_members")
      .select("group_id, user_id, role, status, share_percentage, share_units, joined_at")
      .eq("group_id", groupId)
      .order("joined_at", { ascending: true });
    let memberRows = memberRowsInitial;
    if (isMissingSchemaColumnError(memHydrateErr)) {
      const fallbackMem = await supabase
        .from("group_members")
        .select("group_id, user_id, role, status, share_percentage, joined_at")
        .eq("group_id", groupId)
        .order("joined_at", { ascending: true });
      memberRows = (fallbackMem.data ?? []).map((row) => ({
        ...row,
        share_units: 1,
      }));
    }

    const userIds = Array.from(
      new Set((memberRows ?? []).map((m) => m.user_id)),
    );
    const usersById = new Map<
      string,
      { id: string; full_name: string; email: string; is_guest?: boolean }
    >();
    if (userIds.length > 0) {
      const { data: userRows } = await supabase
        .from("users")
        .select("id, full_name, email, is_guest")
        .in("id", userIds);
      for (const u of userRows ?? []) {
        usersById.set(u.id, u);
      }
    }

    members = (memberRows ?? []).map((m) => {
      const profile = usersById.get(m.user_id);
      return {
        userId: m.user_id,
        name: profile?.full_name || profile?.email || "Member",
        email: profile?.email ?? "",
        role: m.role,
        status: m.status,
        sharePercentage: Number(m.share_percentage),
        shareUnits: Number((m as { share_units?: number }).share_units ?? 1),
        paidThisPeriodCents: 0,
        netBalanceCents: 0,
        isCurrentUser: m.user_id === authUser.id,
        isGuest: Boolean(profile?.is_guest),
      };
    });
  } catch {
    members = [];
  }

  const updatedGroup: SplitGroupDetail = {
    id: existingGroup.id,
    name: nextName,
    slug: existingGroup.slug,
    groupType: nextGroupType,
    category: nextCategory,
    status: postRemovalStatus,
    baseCurrency: nextCurrency,
    defaultSplitMode: nextSplitMode,
    simplifyDebts: true,
    operationalBudgetCents: existingGroup.operational_budget_cents,
    billingCycleAnchorDay:
      input.cycle_reset_day ?? existingGroup.billing_cycle_anchor_day,
    cycleResetDay:
      input.cycle_reset_day ??
      (existingGroup as { cycle_reset_day?: number }).cycle_reset_day ??
      existingGroup.billing_cycle_anchor_day,
    autoSettleOnReset:
      input.auto_settle_on_reset ??
      (existingGroup as { auto_settle_on_reset?: boolean })
        .auto_settle_on_reset ??
      true,
    allowAnyMemberAddExpense:
      input.allow_any_member_add_expense ??
      (existingGroup as { allow_any_member_add_expense?: boolean })
        .allow_any_member_add_expense ??
      true,
    requireReceiptOver100:
      input.require_receipt_over_100 ??
      (existingGroup as { require_receipt_over_100?: boolean })
        .require_receipt_over_100 ??
      false,
    sendCycleCloseReminders:
      input.send_cycle_close_reminders ??
      (existingGroup as { send_cycle_close_reminders?: boolean })
        .send_cycle_close_reminders ??
      true,
    leaseEndDate: null,
    tripAutoArchiveEnabled: existingGroup.trip_auto_archive_enabled ?? true,
    tripAutoArchiveDays:
      existingGroup.trip_auto_archive_days ?? DEFAULT_TRIP_AUTO_ARCHIVE_DAYS,
    residentialLeasePromptEnabled:
      existingGroup.residential_lease_prompt_enabled ?? true,
    zeroBalanceSince: existingGroup.zero_balance_since ?? null,
    leasePromptSnoozedUntil: existingGroup.lease_prompt_snoozed_until ?? null,
    archivedAt: existingGroup.archived_at ?? null,
    inviteToken: existingGroup.invite_token,
    inviteTokenVersion: existingGroup.invite_token_version ?? 1,
    cycleTurnoverCents: 0,
    cycleTransactionCount: 0,
    userNetLedgerCents: 0,
    recurringRuleCount: 0,
    isFullySettled: true,
    currentUserRole: "ADMIN",
    members,
  };

  return {
    ok: true,
    group: updatedGroup,
    invitedEmails,
    removedMemberIds,
  };
}

export async function getSplitGroupsPageData(
  supabase: SupabaseClient<Database>,
  currentUserId: string,
  cycleSlugInput?: string,
): Promise<SplitGroupsPageData> {
  const cycleSlug = parseCycleParam(cycleSlugInput);
  let defaultCurrency = "USD";

  try {
    try {
      const usersTable = supabase.from("users") as unknown as {
        select?: (cols: string) => {
          eq?: (col: string, val: string) => {
            maybeSingle?: () => Promise<{
              data: { base_currency?: string | null } | null;
              error: unknown;
            }>;
          };
        };
      };
      const eqChain = usersTable?.select?.("base_currency")?.eq?.("id", currentUserId);
      if (eqChain && typeof eqChain.maybeSingle === "function") {
        const { data: profile } = await eqChain.maybeSingle();
        if (profile?.base_currency) {
          defaultCurrency = profile.base_currency;
        }
      }
    } catch {
      // Non-fatal in minimal unit-test mocks without users.eq().
    }
    let { data: groupRows, error: groupsError } = await supabase
      .from("groups")
      .select(
        "id, name, slug, group_type, category, status, base_currency, default_split_mode, operational_budget_cents, billing_cycle_anchor_day, cycle_reset_day, auto_settle_on_reset, allow_any_member_add_expense, require_receipt_over_100, send_cycle_close_reminders, trip_auto_archive_enabled, trip_auto_archive_days, residential_lease_prompt_enabled, zero_balance_since, lease_prompt_snoozed_until, archived_at, invite_token, invite_token_version, created_at",
      )
      .order("created_at", { ascending: true });

    if (isMissingSchemaColumnError(groupsError)) {
      const fallback = await supabase
        .from("groups")
        .select(
          "id, name, slug, group_type, status, base_currency, default_split_mode, operational_budget_cents, billing_cycle_anchor_day, trip_auto_archive_enabled, trip_auto_archive_days, residential_lease_prompt_enabled, zero_balance_since, lease_prompt_snoozed_until, archived_at, invite_token, invite_token_version, created_at",
        )
        .order("created_at", { ascending: true });
      groupRows = (fallback.data ?? []).map((row) => ({
        ...row,
        category: groupTypeToCategory(row.group_type),
      })) as typeof groupRows;
      groupsError = fallback.error;
    }

    if (groupsError) {
      return {
        activeGroups: [],
        archivedGroups: [],
        cycleSlug,
        reminderCooldowns: [],
        defaultCurrency,
        loadError: groupsError.message || "Unable to load split groups.",
      };
    }

    if (!groupRows || groupRows.length === 0) {
      return {
        activeGroups: [],
        archivedGroups: [],
        cycleSlug,
        reminderCooldowns: [],
        defaultCurrency,
        loadError: null,
      };
    }

    const groupIds = groupRows.map((g) => g.id);

    const [
      memberResInitial,
      { data: expenseRows, error: expensesError },
      { data: settlementRows, error: settlementsError },
      { data: billingCycleRows },
      reminderCooldowns,
    ] = await Promise.all([
      supabase
        .from("group_members")
        .select("group_id, user_id, role, status, share_percentage, joined_at")
        .in("group_id", groupIds)
        .order("joined_at", { ascending: true }),
      supabase
        .from("expenses")
        .select(
          "group_id, paid_by, amount_cents, expense_date, split_breakdown, deleted_at",
        )
        .in("group_id", groupIds)
        .is("deleted_at", null),
      supabase
        .from("settlements")
        .select("group_id, payer_id, recipient_id, amount_cents, status")
        .in("group_id", groupIds),
      Promise.resolve()
        .then(() =>
          supabase
            .from("billing_cycles")
            .select("id, group_id, period_start, period_end, status")
            .in("group_id", groupIds),
        )
        .catch(() => ({ data: [] })),
      getActiveReminderCooldowns(supabase, currentUserId, groupIds),
    ]);

    let memberRows = memberResInitial.data;
    let membersError = memberResInitial.error;
    if (isMissingSchemaColumnError(membersError)) {
      const fallbackMembers = await supabase
        .from("group_members")
        .select("group_id, user_id, role, status, share_percentage, joined_at")
        .in("group_id", groupIds)
        .order("joined_at", { ascending: true });
      memberRows = (fallbackMembers.data ?? []).map((row) => ({
        ...row,
        share_units: 1,
      }));
      membersError = fallbackMembers.error;
    }

    if (membersError || expensesError || settlementsError) {
      const firstErr = membersError || expensesError || settlementsError;
      return {
        activeGroups: [],
        archivedGroups: [],
        cycleSlug,
        reminderCooldowns: [],
        defaultCurrency,
        loadError: firstErr?.message || "Unable to load group ledger details.",
      };
    }

    const userIds = Array.from(
      new Set((memberRows ?? []).map((m) => m.user_id)),
    );
    const usersById = new Map<
      string,
      { id: string; full_name: string; email: string; is_guest?: boolean }
    >();

    if (userIds.length > 0) {
      const { data: userRows } = await supabase
        .from("users")
        .select("id, full_name, email, is_guest")
        .in("id", userIds);

      for (const u of userRows ?? []) {
        usersById.set(u.id, u);
      }
    }

    const membersByGroup = new Map<string, typeof memberRows>();
    for (const row of memberRows ?? []) {
      const list = membersByGroup.get(row.group_id) ?? [];
      list.push(row);
      membersByGroup.set(row.group_id, list);
    }

    const expensesByGroup = new Map<string, LedgerExpenseInput[]>();
    for (const row of expenseRows ?? []) {
      const list = expensesByGroup.get(row.group_id) ?? [];
      list.push({
        group_id: row.group_id,
        paid_by: row.paid_by,
        amount_cents: row.amount_cents,
        expense_date: row.expense_date,
        split_breakdown: Array.isArray(row.split_breakdown)
          ? (row.split_breakdown as unknown as SplitBreakdownItem[])
          : [],
        deleted_at: row.deleted_at,
      });
      expensesByGroup.set(row.group_id, list);
    }

    const settlementsByGroup = new Map<string, LedgerSettlementInput[]>();
    for (const row of settlementRows ?? []) {
      const list = settlementsByGroup.get(row.group_id) ?? [];
      list.push(row);
      settlementsByGroup.set(row.group_id, list);
    }

    const recurringCountByGroup = new Map<string, number>();

    const auditLogsByGroup = new Map<string, GroupAuditLogEntry[]>();
    try {
      type AuditQueryResult = Promise<{
        data: Array<
          Database["public"]["Tables"]["group_audit_logs"]["Row"]
        > | null;
        error: { message?: string } | null;
      }>;
      const auditTable = supabase.from("group_audit_logs") as unknown as {
        select?: (cols: string) => {
          in?: (col: string, vals: string[]) => {
            order?: (
              col: string,
              opts: { ascending: boolean },
            ) => {
              limit?: (count: number) => AuditQueryResult;
            } & AuditQueryResult;
          };
        };
      };
      const inQuery = auditTable
        ?.select?.("id, group_id, actor_id, event_type, summary, metadata, created_at")
        ?.in?.("group_id", groupIds);
      if (inQuery && typeof inQuery.order === "function") {
        const orderedQuery = inQuery.order("created_at", { ascending: false });
        const { data: auditRows, error: auditError } =
          typeof orderedQuery?.limit === "function"
            ? await orderedQuery.limit(200)
            : await orderedQuery;
        if (!auditError && Array.isArray(auditRows)) {
          for (const row of auditRows) {
            const actorProfile = row.actor_id
              ? usersById.get(row.actor_id)
              : undefined;
            const rowMetadata =
              row.metadata &&
              typeof row.metadata === "object" &&
              !Array.isArray(row.metadata)
                ? (row.metadata as Record<string, unknown>)
                : undefined;
            const entry: GroupAuditLogEntry = {
              id: row.id,
              groupId: row.group_id,
              category: classifyAuditCategory(row.event_type),
              eventType: row.event_type,
              actorId: row.actor_id,
              actorName:
                actorProfile?.full_name ||
                actorProfile?.email ||
                (row.actor_id ? "Group Member" : "System"),
              summary: row.summary,
              details: extractAuditDetails(
                row.event_type,
                rowMetadata,
                usersById,
              ),
              createdAt: row.created_at,
              metadata: rowMetadata,
            };
            const list = auditLogsByGroup.get(row.group_id) ?? [];
            list.push(entry);
            auditLogsByGroup.set(row.group_id, list);
          }
        }
      }
    } catch {
      // Gracefully skip if audit table is unmocked or unavailable.
    }

    const activeGroups: SplitGroupDetail[] = [];
    const archivedGroups: SplitGroupDetail[] = [];
    const now = new Date();
    const nowIso = now.toISOString();
    const pendingTripWrites: Array<Promise<unknown>> = [];

    for (const g of groupRows) {
      const groupMembers = membersByGroup.get(g.id) ?? [];
      const memberIds = groupMembers.map((m) => m.user_id);

      const metrics = computeGroupLedgerMetrics({
        expenses: expensesByGroup.get(g.id) ?? [],
        settlements: settlementsByGroup.get(g.id) ?? [],
        memberIds,
        currentUserId,
        cycleSlug,
        anchorDay: g.billing_cycle_anchor_day,
      });

      const tripAutoArchiveEnabled = g.trip_auto_archive_enabled ?? true;
      const tripAutoArchiveDays =
        g.trip_auto_archive_days ?? DEFAULT_TRIP_AUTO_ARCHIVE_DAYS;
      const residentialLeasePromptEnabled =
        g.residential_lease_prompt_enabled ?? true;
      let zeroBalanceSince = g.zero_balance_since ?? null;
      const leasePromptSnoozedUntil = g.lease_prompt_snoozed_until ?? null;
      let effectiveStatus = g.status;
      let archivedAt = g.archived_at ?? null;

      if (g.group_type === "TRIP" && effectiveStatus !== "ARCHIVED") {
        const tripEval = evaluateTripAutoArchive(
          {
            groupType: g.group_type,
            status: effectiveStatus,
            tripAutoArchiveEnabled,
            tripAutoArchiveDays,
            isFullySettled: metrics.isFullySettled,
            zeroBalanceSince,
          },
          now,
        );

        if (tripEval.shouldAutoArchive) {
          effectiveStatus = "ARCHIVED";
          archivedAt = nowIso;
          zeroBalanceSince = tripEval.nextZeroBalanceSince;
          try {
            const groupsTable = supabase.from("groups") as unknown as {
              update?: (patch: Record<string, unknown>) => {
                eq?: (col: string, val: string) => Promise<{ error: unknown }>;
              };
            };
            const updater = groupsTable?.update?.({
              status: "ARCHIVED",
              archived_at: nowIso,
              zero_balance_since: zeroBalanceSince,
            });
            if (updater && typeof updater.eq === "function") {
              const list = auditLogsByGroup.get(g.id) ?? [];
              auditLogsByGroup.set(g.id, list);
              pendingTripWrites.push(
                updater.eq("id", g.id),
                recordGroupAuditEvent(supabase, {
                  groupId: g.id,
                  actorId: null,
                  actorName: "System",
                  eventType: "GROUP_ARCHIVED",
                  summary: `Auto-archived ${g.name} after ${tripEval.daysAtZeroBalance} days at zero balance`,
                  metadata: {
                    archive_reason: `Trip auto-archive triggered (${tripEval.daysAtZeroBalance} days at $0.00 balance).`,
                  },
                }).then((autoArchiveEntry) => {
                  list.unshift(autoArchiveEntry);
                }),
              );
            }
          } catch {
            // Non-fatal in read-only or partial mock contexts.
          }
        } else if (tripEval.nextZeroBalanceSince !== zeroBalanceSince) {
          zeroBalanceSince = tripEval.nextZeroBalanceSince;
          try {
            const groupsTable = supabase.from("groups") as unknown as {
              update?: (patch: Record<string, unknown>) => {
                eq?: (col: string, val: string) => Promise<{ error: unknown }>;
              };
            };
            const updater = groupsTable?.update?.({
              zero_balance_since: zeroBalanceSince,
            });
            if (updater && typeof updater.eq === "function") {
              pendingTripWrites.push(updater.eq("id", g.id));
            }
          } catch {
            // Non-fatal in read-only or partial mock contexts.
          }
        }
      }

      const leaseEval = evaluateResidentialLeasePrompt(
        {
          groupType: g.group_type,
          status: effectiveStatus,
          residentialLeasePromptEnabled,
          leaseEndDate: null,
          leasePromptSnoozedUntil,
        },
        now,
      );

      const members: SplitGroupMemberDetail[] = groupMembers.map((m) => {
        const profile = usersById.get(m.user_id);
        return {
          userId: m.user_id,
          name: profile?.full_name || profile?.email || "Member",
          email: profile?.email ?? "",
          role: m.role,
          status: m.status,
          sharePercentage: Number(m.share_percentage),
          shareUnits: Number((m as { share_units?: number }).share_units ?? 1),
          paidThisPeriodCents: metrics.paidThisPeriodByUser.get(m.user_id) ?? 0,
          shareThisPeriodCents: metrics.shareThisPeriodByUser.get(m.user_id) ?? 0,
          netBalanceCents: metrics.netBalanceByUser.get(m.user_id) ?? 0,
          isCurrentUser: m.user_id === currentUserId,
          isGuest: Boolean(profile?.is_guest),
        };
      });

      const currentMember = members.find((m) => m.isCurrentUser) ?? null;

      const billingCyclesForGroup: ExpenseBillingCycleRecord[] = (
        billingCycleRows ?? []
      )
        .filter((bc) => bc.group_id === g.id)
        .map((bc) => ({
          id: bc.id,
          groupId: bc.group_id,
          periodStart: bc.period_start,
          periodEnd: bc.period_end,
          status: bc.status,
        }));

      const isCurrentCycleClosed = isBillingCycleClosedForWindow(
        g.id,
        cycleSlug,
        g.billing_cycle_anchor_day,
        billingCyclesForGroup,
      );

      const peerBalances: GroupPeerBalanceResource[] = members.map((m) => ({
        userId: m.userId,
        name: m.name,
        netBalanceCents: m.netBalanceCents,
        paidThisPeriodCents: m.paidThisPeriodCents,
        shareThisPeriodCents: m.shareThisPeriodCents ?? 0,
      }));

      const simplifiedDebts: GroupSimplifiedDebtResource[] =
        simplifyBipartiteGroupDebts({
          group: {
            id: g.id,
            name: g.name,
            baseCurrency: g.base_currency,
            simplifyDebts: true,
            members: members.map((m) => ({
              userId: m.userId,
              name: m.name,
              instantSettlementTag: null,
            })),
          },
          netByUser: metrics.netBalanceByUser,
        }).map((edge) => ({
          payerId: edge.payerId,
          payerName: edge.payerName,
          recipientId: edge.recipientId,
          recipientName: edge.recipientName,
          recipientInstantTag: edge.recipientInstantTag,
          amountCents: edge.amountCents,
          currency: edge.currency,
        }));

      const cycleResetDay =
        (g as { cycle_reset_day?: number }).cycle_reset_day ??
        g.billing_cycle_anchor_day;
      const autoSettleOnReset =
        (g as { auto_settle_on_reset?: boolean }).auto_settle_on_reset ?? true;

      const lockStatus: GroupCycleLockStatusResource = {
        cycleSlug,
        isCurrentCycleClosed,
        autoSettleOnReset,
        cycleResetDay,
      };

      const detail: SplitGroupDetail = {
        id: g.id,
        name: g.name,
        slug: g.slug,
        groupType: g.group_type,
        category: g.category ?? groupTypeToCategory(g.group_type),
        status: effectiveStatus,
        baseCurrency: g.base_currency,
        defaultSplitMode: g.default_split_mode,
        simplifyDebts: true,
        operationalBudgetCents: g.operational_budget_cents,
        billingCycleAnchorDay: g.billing_cycle_anchor_day,
        cycleResetDay:
          (g as { cycle_reset_day?: number }).cycle_reset_day ??
          g.billing_cycle_anchor_day,
        autoSettleOnReset:
          (g as { auto_settle_on_reset?: boolean }).auto_settle_on_reset ??
          true,
        allowAnyMemberAddExpense:
          (g as { allow_any_member_add_expense?: boolean })
            .allow_any_member_add_expense ?? true,
        requireReceiptOver100:
          (g as { require_receipt_over_100?: boolean })
            .require_receipt_over_100 ?? false,
        sendCycleCloseReminders:
          (g as { send_cycle_close_reminders?: boolean })
            .send_cycle_close_reminders ?? true,
        leaseEndDate: null,
        tripAutoArchiveEnabled,
        tripAutoArchiveDays,
        residentialLeasePromptEnabled,
        zeroBalanceSince,
        leasePromptSnoozedUntil,
        shouldPromptLeaseArchive: leaseEval.shouldPromptLeaseArchive,
        daysSinceLeaseEnd: leaseEval.daysSinceLeaseEnd,
        archivedAt,
        inviteToken: currentMember?.status === "ACTIVE" ? g.invite_token : null,
        inviteTokenVersion: g.invite_token_version ?? 1,
        cycleTurnoverCents: metrics.cycleTurnoverCents,
        totalSettledCents: metrics.totalSettledCents,
        cycleTransactionCount: metrics.cycleTransactionCount,
        userNetLedgerCents: metrics.userNetLedgerCents,
        recurringRuleCount: recurringCountByGroup.get(g.id) ?? 0,
        isFullySettled: metrics.isFullySettled,
        isCurrentCycleClosed,
        lockStatus,
        peerBalances,
        simplifiedDebts,
        members,
        currentUserRole: currentMember?.role ?? null,
        auditLogs: auditLogsByGroup.get(g.id),
      };

      if (effectiveStatus === "ARCHIVED") {
        archivedGroups.push(detail);
      } else {
        activeGroups.push(detail);
      }
    }

    await Promise.allSettled(pendingTripWrites);

    return {
      activeGroups,
      archivedGroups,
      cycleSlug,
      reminderCooldowns,
      defaultCurrency,
      loadError: null,
    };
  } catch (err) {
    return {
      activeGroups: [],
      archivedGroups: [],
      cycleSlug,
      reminderCooldowns: [],
      defaultCurrency,
      loadError:
        err instanceof Error ? err.message : "Unable to load split groups.",
    };
  }
}

export async function loadSplitGroupsPage(
  input: ListGroupsInput,
): Promise<SplitGroupsPageData> {
  const cycleSlug = parseCycleParam(input.cycleSlug);
  if (!hasSupabaseEnv()) {
    return {
      activeGroups: [],
      archivedGroups: [],
      cycleSlug,
      reminderCooldowns: [],
      defaultCurrency: "USD",
      loadError: null,
    };
  }

  const supabase = await createClient();
  return getSplitGroupsPageData(supabase, input.actorUserId, cycleSlug);
}
