import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecordNotFoundError, ValidationError } from "@/lib/errors";
import { SPLIT_METHOD, type UserSetting } from "@/types";

const { getUserIdMock, getByUserIdMock, upsertMock } = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getByUserIdMock: vi.fn(),
  upsertMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getUserId: getUserIdMock },
}));

vi.mock("@/services/user-settings.service", () => ({
  userSettingsService: {
    getByUserId: getByUserIdMock,
    upsert: upsertMock,
  },
}));

import { userSettingsController } from "@/controllers/user-settings.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const TS = "2026-12-01T00:00:00.000Z";

function makeSetting(overrides: Partial<UserSetting> = {}): UserSetting {
  return {
    user_id: USER_ID,
    auto_include_in_expenses: true,
    notification_prefs: {
      new_expense_added: true,
      settlement_recorded: true,
      cycle_close_reminder: false,
      monthly_summary_digest: false,
      sms_nudges_opt_in: false,
      auto_settlement_reminders: true,
      default_split_method: SPLIT_METHOD.EQUAL,
    },
    updated_at: TS,
    ...overrides,
  };
}

describe("userSettingsController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
  });

  it("get() applies defaults when auto_include_in_expenses or notification_prefs are missing, and preserves explicit values", async () => {
    getByUserIdMock.mockResolvedValueOnce({
      user_id: USER_ID,
      auto_include_in_expenses: undefined as unknown as boolean,
      notification_prefs:
        undefined as unknown as UserSetting["notification_prefs"],
      updated_at: TS,
    });
    const nullPrefs = await userSettingsController.get();
    expect(nullPrefs.data.autoIncludeInExpenses).toBe(true);
    expect(nullPrefs.data.notificationPrefs.defaultSplitMethod).toBe(
      SPLIT_METHOD.EQUAL,
    );

    getByUserIdMock.mockResolvedValueOnce({
      user_id: USER_ID,
      auto_include_in_expenses: undefined as unknown as boolean,
      notification_prefs: {} as UserSetting["notification_prefs"],
      updated_at: TS,
    });
    const defaulted = await userSettingsController.get();
    expect(defaulted.data.autoIncludeInExpenses).toBe(true);
    expect(defaulted.data.notificationPrefs.defaultSplitMethod).toBe(
      SPLIT_METHOD.EQUAL,
    );

    getByUserIdMock.mockResolvedValueOnce(
      makeSetting({
        auto_include_in_expenses: false,
        notification_prefs: {
          ...makeSetting().notification_prefs,
          default_split_method: SPLIT_METHOD.PERCENTAGE,
        },
      }),
    );
    const explicit = await userSettingsController.get();
    expect(explicit.data.autoIncludeInExpenses).toBe(false);
    expect(explicit.data.notificationPrefs.defaultSplitMethod).toBe(
      SPLIT_METHOD.PERCENTAGE,
    );
  });

  it("update() skips getByUserId when notificationPrefs is omitted", async () => {
    upsertMock.mockResolvedValueOnce(
      makeSetting({ auto_include_in_expenses: false }),
    );

    const res = await userSettingsController.update({
      autoIncludeInExpenses: false,
    });
    expect(getByUserIdMock).not.toHaveBeenCalled();
    expect(upsertMock).toHaveBeenCalledWith(
      USER_ID,
      { autoIncludeInExpenses: false },
      undefined,
    );
    expect(res.data.autoIncludeInExpenses).toBe(false);
  });

  it("update() merges existing notification_prefs when notificationPrefs is provided", async () => {
    const existing = makeSetting({
      notification_prefs: {
        ...makeSetting().notification_prefs,
        sms_nudges_opt_in: true,
      },
    });
    getByUserIdMock.mockResolvedValueOnce(existing);
    upsertMock.mockResolvedValueOnce(
      makeSetting({
        notification_prefs: {
          ...existing.notification_prefs,
          default_split_method: SPLIT_METHOD.SHARES,
        },
      }),
    );

    const res = await userSettingsController.update({
      notificationPrefs: {
        newExpenseAdded: false,
        settlementRecorded: false,
        cycleCloseReminder: true,
        monthlySummaryDigest: true,
        smsNudgesOptIn: true,
        autoSettlementReminders: false,
        defaultSplitMethod: SPLIT_METHOD.SHARES,
      },
    });

    expect(getByUserIdMock).toHaveBeenCalledWith(USER_ID);
    expect(upsertMock).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        notificationPrefs: expect.objectContaining({
          defaultSplitMethod: SPLIT_METHOD.SHARES,
        }),
      }),
      existing.notification_prefs,
    );
    expect(res.data.notificationPrefs.defaultSplitMethod).toBe(
      SPLIT_METHOD.SHARES,
    );
  });

  it("update() falls back to undefined existingPrefs on RecordNotFoundError and rethrows other errors", async () => {
    getByUserIdMock.mockRejectedValueOnce(new RecordNotFoundError());
    upsertMock.mockResolvedValueOnce(
      makeSetting({
        notification_prefs: {
          ...makeSetting().notification_prefs,
          default_split_method: SPLIT_METHOD.EXACT,
        },
      }),
    );

    const res = await userSettingsController.update({
      notificationPrefs: { defaultSplitMethod: SPLIT_METHOD.EXACT },
    });
    expect(upsertMock).toHaveBeenCalledWith(
      USER_ID,
      { notificationPrefs: { defaultSplitMethod: SPLIT_METHOD.EXACT } },
      undefined,
    );
    expect(res.data.notificationPrefs.defaultSplitMethod).toBe(
      SPLIT_METHOD.EXACT,
    );

    getByUserIdMock.mockRejectedValueOnce(new Error("db connection lost"));
    await expect(
      userSettingsController.update({
        notificationPrefs: { newExpenseAdded: true },
      }),
    ).rejects.toThrow("db connection lost");
    expect(upsertMock).toHaveBeenCalledTimes(1);
  });

  it("update() rejects invalid defaultSplitMethod and non-boolean flags", async () => {
    await expect(
      userSettingsController.update({
        notificationPrefs: { defaultSplitMethod: "INVALID" },
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      userSettingsController.update({ autoIncludeInExpenses: "yes" }),
    ).rejects.toThrow(ValidationError);
  });
});
