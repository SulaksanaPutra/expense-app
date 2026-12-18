import { z } from "zod";
import {
  UserSettingResource,
  type GetUserSettingsResponse,
  type NotificationPrefsResource,
  type UpdateUserSettingsResponse,
} from "@/dto/user-settings";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { authSession } from "@/lib/auth/session";
import { userSettingsService } from "@/services/user-settings.service";
import { SPLIT_METHOD, type UserSetting } from "@/types";

function withDefaultSplitMethod(setting: UserSetting): UserSetting {
  return {
    ...setting,
    auto_include_in_expenses: setting.auto_include_in_expenses ?? true,
    notification_prefs: {
      ...setting.notification_prefs,
      default_split_method:
        setting.notification_prefs?.default_split_method ?? SPLIT_METHOD.EQUAL,
    },
  };
}

async function get(): Promise<GetUserSettingsResponse> {
  const userId = await authSession.getUserId();
  const setting = await userSettingsService.getByUserId(userId);

  const data: GetUserSettingsResponse["data"] & {
    notificationPrefs: NotificationPrefsResource;
  } = UserSettingResource.from(withDefaultSplitMethod(setting));
  return { data };
}

async function update(rawInput: unknown): Promise<UpdateUserSettingsResponse> {
  const request = parseInput(
    z.object({
      autoIncludeInExpenses: z.boolean().optional(),
      notificationPrefs: z
        .object({
          newExpenseAdded: z.boolean().optional(),
          settlementRecorded: z.boolean().optional(),
          cycleCloseReminder: z.boolean().optional(),
          monthlySummaryDigest: z.boolean().optional(),
          smsNudgesOptIn: z.boolean().optional(),
          autoSettlementReminders: z.boolean().optional(),
          defaultSplitMethod: z
            .enum([
              SPLIT_METHOD.EQUAL,
              SPLIT_METHOD.PERCENTAGE,
              SPLIT_METHOD.EXACT,
              SPLIT_METHOD.SHARES,
            ])
            .optional(),
        })
        .optional(),
    }),
    rawInput,
  );

  const userId = await authSession.getUserId();

  let existingPrefs: Parameters<typeof userSettingsService.upsert>[2];
  if (request.notificationPrefs !== undefined) {
    try {
      const existing = await userSettingsService.getByUserId(userId);
      existingPrefs = existing.notification_prefs;
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        existingPrefs = undefined;
      } else {
        throw err;
      }
    }
  }

  const setting = await userSettingsService.upsert(
    userId,
    request,
    existingPrefs,
  );

  return {
    data: UserSettingResource.from(withDefaultSplitMethod(setting)),
  };
}

export const userSettingsController = {
  get,
  update,
};
