import { cache } from "react";
import { billingCyclesController } from "@/controllers/billing-cycles.controller";
import { groupBalancesController } from "@/controllers/group-balances.controller";
import { groupCycleSummariesController } from "@/controllers/group-cycle-summaries.controller";
import { groupDebtsController } from "@/controllers/group-debts.controller";
import { groupsController } from "@/controllers/groups.controller";
import { notificationsController } from "@/controllers/notifications.controller";
import { remindersController } from "@/controllers/reminders.controller";
import { settlementsController } from "@/controllers/settlements.controller";
import { shellController } from "@/controllers/shell.controller";
import { userSettingsController } from "@/controllers/user-settings.controller";
import type { UserSettingResource } from "@/dto/user-settings";
import { loadOrEmptyList } from "@/lib/api/ssr-helpers";
import { RecordNotFoundError, UnauthenticatedError } from "@/lib/errors";

export const getCachedShellContext = cache(async () =>
  shellController.getContext({}),
);

export const getCachedGroupsList = cache(async (pageSize = 100) =>
  loadOrEmptyList(() => groupsController.list({ pageSize })),
);

export const getCachedUserSettings = cache(
  async (): Promise<UserSettingResource | null> => {
    try {
      return (await userSettingsController.get()).data;
    } catch (err) {
      if (
        err instanceof RecordNotFoundError ||
        err instanceof UnauthenticatedError
      ) {
        return null;
      }
      throw err;
    }
  },
);

export const getCachedNotificationsList = cache(async (limit = 25) => {
  try {
    return (await notificationsController.list({ limit })).data;
  } catch (err) {
    if (
      err instanceof RecordNotFoundError ||
      err instanceof UnauthenticatedError
    ) {
      return [];
    }
    throw err;
  }
});

export const getCachedRemindersList = cache(async (groupId?: string) =>
  loadOrEmptyList(() => remindersController.list(groupId ? { groupId } : {})),
);

export const getCachedBillingCyclesList = cache(async () =>
  loadOrEmptyList(() => billingCyclesController.list({})),
);

export const getCachedGroupBalancesList = cache(async () =>
  loadOrEmptyList(() => groupBalancesController.list()),
);

export const getCachedGroupDebtsList = cache(async () =>
  loadOrEmptyList(() => groupDebtsController.list()),
);

export const getCachedGroupCycleSummariesList = cache(
  async (cycleSlug: string) =>
    loadOrEmptyList(() => groupCycleSummariesController.list({ cycleSlug })),
);

export const getCachedSettlementsList = cache(
  async (page = 1, pageSize = 200) =>
    loadOrEmptyList(() => settlementsController.list({ page, pageSize })),
);
