import { z } from "zod";
import { ExpenseResource } from "@/dto/expenses";
import {
  type CreateSettlementHandleResponse,
  DeletePasskeyResource,
  type DeletePasskeyResponse,
  type DeleteSettlementHandleResponse,
  EnrolledPasskeyResource,
  type GetSecuritySessionsResponse,
  type GetSettingsResponse,
  type ListPasskeysResponse,
  type ListSettlementHandlesResponse,
  RevokeSessionsResource,
  type RevokeSessionsResponse,
  SecuritySessionsResource,
  SettingsReportResource,
  type SettingsReportResponse,
  SettingsResource,
  SettlementHandleResource,
  type UpdateSettingsResponse,
  type UpdateSettlementHandleResponse,
  UserProfileResource,
} from "@/dto/settings";
import { parseInput } from "@/lib/validation";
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

export type { RequestDeviceMeta };

export async function getSettingsController(
  rawInput: unknown = {},
): Promise<GetSettingsResponse> {
  const request = parseInput(
    z
      .object({
        includeHandles: z
          .union([
            z.boolean(),
            z.enum(["true", "false"]).transform((v) => v !== "false"),
          ])
          .optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  const result = await getSettings(request);

  return {
    data: SettingsResource.from(result),
  };
}

export async function updateSettingsController(
  rawInput: unknown,
): Promise<UpdateSettingsResponse> {
  const request = parseInput(
    z.object({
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
    }),
    rawInput,
  );
  const result = await updateSettings(request);

  return {
    data: UserProfileResource.from(result.user),
  };
}

export async function listSettlementHandlesController(): Promise<ListSettlementHandlesResponse> {
  const result = await listSettlementHandles();

  return {
    data: SettlementHandleResource.fromMany(result.handles),
  };
}

export async function createSettlementHandleController(
  rawInput: unknown,
): Promise<CreateSettlementHandleResponse> {
  const request = parseInput(
    z.object({
      provider: z.enum([
        "VENMO",
        "ZELLE",
        "CASH_APP",
        "PAYPAL",
        "WISE",
        "REVOLUT",
        "BANK_TRANSFER",
        "CUSTOM",
      ]),
      handle: z.string().min(1).max(120),
      displayNote: z.string().max(120).nullable().optional(),
      isDefault: z.boolean().optional(),
    }),
    rawInput,
  );
  const result = await createSettlementHandle(request);

  return {
    data: SettlementHandleResource.from(result.handle),
    meta: {
      handles: SettlementHandleResource.fromMany(result.handles),
    },
  };
}

export async function updateSettlementHandleController(
  rawInput: unknown,
): Promise<UpdateSettlementHandleResponse> {
  const request = parseInput(
    z.object({
      handleId: z.string().uuid(),
      provider: z
        .enum([
          "VENMO",
          "ZELLE",
          "CASH_APP",
          "PAYPAL",
          "WISE",
          "REVOLUT",
          "BANK_TRANSFER",
          "CUSTOM",
        ])
        .optional(),
      handle: z.string().min(1).max(120).optional(),
      displayNote: z.string().max(120).nullable().optional(),
      isDefault: z.boolean().optional(),
    }),
    rawInput,
  );
  const result = await updateSettlementHandle(request);

  return {
    data: SettlementHandleResource.from(result.handle),
    meta: {
      handles: SettlementHandleResource.fromMany(result.handles),
    },
  };
}

export async function deleteSettlementHandleController(
  rawInput: unknown,
): Promise<DeleteSettlementHandleResponse> {
  const request = parseInput(
    z.object({
      handleId: z.string().uuid(),
    }),
    rawInput,
  );
  const result = await deleteSettlementHandle(request);

  return {
    data: {
      deletedHandleId: result.deletedHandleId,
      handles: SettlementHandleResource.fromMany(result.handles),
    },
  };
}

export async function getSecuritySessionsController(
  rawInput: unknown = {},
): Promise<GetSecuritySessionsResponse> {
  const meta = parseInput(
    z
      .object({
        userAgent: z.string().nullable().optional(),
        ipAddress: z.string().nullable().optional(),
        location: z.string().nullable().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  const result = await getSecuritySessions(meta);

  return {
    data: SecuritySessionsResource.from(result),
  };
}

export async function revokeSessionsController(
  rawInput: unknown,
): Promise<RevokeSessionsResponse> {
  const input = parseInput(
    z.object({
      scope: z.enum(["others", "local"]).optional(),
      sessionId: z.string().optional(),
      userAgent: z.string().nullable().optional(),
      ipAddress: z.string().nullable().optional(),
      location: z.string().nullable().optional(),
    }),
    rawInput,
  );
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
    data: RevokeSessionsResource.from(result),
  };
}

export async function listPasskeysController(): Promise<ListPasskeysResponse> {
  const result = await listPasskeys();

  return {
    data: EnrolledPasskeyResource.fromMany(result.passkeys),
    meta: {
      managedBy: result.managedBy,
    },
  };
}

export async function deletePasskeyController(
  rawInput: unknown,
): Promise<DeletePasskeyResponse> {
  const request = parseInput(
    z.object({
      passkeyId: z.string().min(1),
    }),
    rawInput,
  );
  const result = await deletePasskey(request);

  return {
    data: DeletePasskeyResource.from(result),
  };
}

export async function getSettingsReportController(
  rawInput: unknown = {},
): Promise<SettingsReportResponse> {
  const request = parseInput(
    z
      .object({
        groupId: z.string().uuid().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  const result = await getSettingsReport(request);

  const expenses = ExpenseResource.fromMany(
    result.expenses.map((expense) => ({
      ...expense,
      groupName: "Split Group",
      groupBaseCurrency: expense.currency,
      groupBillingAnchorDay: 1,
      payerName: "Member",
      isCycleClosed: false,
      isSettledByWatermark: false,
      isSettledForUser: false,
    })),
  );

  return {
    data: SettingsReportResource.from({ expenses }),
    meta: {
      truncated: result.truncated,
      totalCount: result.totalCount,
      limit: SETTINGS_REPORT_MAX_ROWS,
    },
  };
}
