import type { ActionResult } from "@/dto/common";
import type { ExpenseResource } from "@/dto/expenses";
import type {
  CreateSettlementHandleRequest,
  CreateSettlementHandleResponse,
  DeletePasskeyRequest,
  DeletePasskeyResponse,
  DeleteSettlementHandleRequest,
  DeleteSettlementHandleResponse,
  GetSecuritySessionsResponse,
  GetSettingsRequest,
  GetSettingsResponse,
  ListPasskeysResponse,
  ListSettlementHandlesResponse,
  RevokeSessionsRequest,
  RevokeSessionsResponse,
  SettingsNotificationPrefsResource,
  SettingsReportRequest,
  SettingsReportResponse,
  SettlementHandleResource,
  UpdateSettingsRequest,
  UpdateSettingsResponse,
  UpdateSettlementHandleRequest,
  UpdateSettlementHandleResponse,
  UserProfileResource,
} from "@/dto/settings";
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
  request: GetSettingsRequest = {},
): Promise<ActionResult<GetSettingsResponse>> {
  const result = await getSettings(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        profile: mapUserToProfileResource(result.data.user),
        groupCount: result.data.groupCount,
        settlementHandles: result.data.handles.map(
          mapSettlementHandleToResource,
        ),
      },
    },
  };
}

export async function updateSettingsController(
  request: UpdateSettingsRequest,
): Promise<ActionResult<UpdateSettingsResponse>> {
  const result = await updateSettings(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: mapUserToProfileResource(result.data.user),
    },
  };
}

export async function listSettlementHandlesController(): Promise<
  ActionResult<ListSettlementHandlesResponse>
> {
  const result = await listSettlementHandles();
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: result.data.handles.map(mapSettlementHandleToResource),
    },
  };
}

export async function createSettlementHandleController(
  request: CreateSettlementHandleRequest,
): Promise<ActionResult<CreateSettlementHandleResponse>> {
  const result = await createSettlementHandle(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: mapSettlementHandleToResource(result.data.handle),
      meta: {
        handles: result.data.handles.map(mapSettlementHandleToResource),
      },
    },
  };
}

export async function updateSettlementHandleController(
  request: UpdateSettlementHandleRequest,
): Promise<ActionResult<UpdateSettlementHandleResponse>> {
  const result = await updateSettlementHandle(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: mapSettlementHandleToResource(result.data.handle),
      meta: {
        handles: result.data.handles.map(mapSettlementHandleToResource),
      },
    },
  };
}

export async function deleteSettlementHandleController(
  request: DeleteSettlementHandleRequest,
): Promise<ActionResult<DeleteSettlementHandleResponse>> {
  const result = await deleteSettlementHandle(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        deletedHandleId: result.data.deletedHandleId,
        handles: result.data.handles.map(mapSettlementHandleToResource),
      },
    },
  };
}

export async function getSecuritySessionsController(
  meta: RequestDeviceMeta = {},
): Promise<ActionResult<GetSecuritySessionsResponse>> {
  const result = await getSecuritySessions(meta);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        sso: result.data.sso,
        passkeys: result.data.passkeys,
        sessions: result.data.sessions,
      },
    },
  };
}

export async function revokeSessionsController(
  request: RevokeSessionsRequest,
  meta: RequestDeviceMeta = {},
): Promise<ActionResult<RevokeSessionsResponse>> {
  const result = await revokeSessions(request, meta);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        scope: result.data.scope,
        signedOutLocal: result.data.signedOutLocal,
        sessions: result.data.sessions,
      },
    },
  };
}

export async function listPasskeysController(): Promise<
  ActionResult<ListPasskeysResponse>
> {
  const result = await listPasskeys();
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: result.data.passkeys,
      meta: {
        managedBy: result.data.managedBy,
      },
    },
  };
}

export async function deletePasskeyController(
  request: DeletePasskeyRequest,
): Promise<ActionResult<DeletePasskeyResponse>> {
  const result = await deletePasskey(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        removedPasskeyId: result.data.removedPasskeyId,
        passkeys: result.data.passkeys,
        managedBy: result.data.managedBy,
      },
    },
  };
}

export async function getSettingsReportController(
  request: SettingsReportRequest = {},
): Promise<ActionResult<SettingsReportResponse>> {
  const result = await getSettingsReport(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        expenses: result.data.expenses.map(mapReportExpenseToResource),
      },
      meta: {
        truncated: result.data.truncated,
        totalCount: result.data.totalCount,
        limit: SETTINGS_REPORT_MAX_ROWS,
      },
    },
  };
}
