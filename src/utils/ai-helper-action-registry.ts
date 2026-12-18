import {
  HELPER_ACTION_TYPE,
  HELPER_HTTP_METHOD,
  HELPER_PAGE_ID,
  type HelperActionType,
  type HelperHttpMethod,
  type HelperOperationalPageId,
} from "@/types";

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

function omitKeys(
  payload: Record<string, unknown>,
  keysToOmit: readonly string[],
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!keysToOmit.includes(key) && value !== undefined) {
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
    extractBody: (
      payload: Record<string, unknown>,
    ): Record<string, unknown> => ({
      groupId: payload.groupId,
    }),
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

const DANGER_ZONE_EXCLUDED_PATTERNS: readonly RegExp[] = Object.freeze([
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
