import type { HelperRedirectProposalResource } from "@/dto/ai-helper";
import {
  HELPER_ACTION_TYPE,
  HELPER_PAGE_ID,
  HELPER_PAGE_PATH,
  type HelperActionType,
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

export interface HelperRedirectContext {
  activeGroupId?: string | null;
  cycleSlug?: string | null;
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
