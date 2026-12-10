import type { SplitGroupsClientProps } from "./components/split-groups-client";
import { redirect } from "next/navigation";
import { groupBalancesController } from "@/controllers/group-balances.controller";
import { groupCycleSummariesController } from "@/controllers/group-cycle-summaries.controller";
import { groupDebtsController } from "@/controllers/group-debts.controller";
import { groupMembersController } from "@/controllers/group-members.controller";
import { groupSettingsController } from "@/controllers/group-settings.controller";
import { groupsController } from "@/controllers/groups.controller";
import { remindersController } from "@/controllers/reminders.controller";
import { shellController } from "@/controllers/shell.controller";
import { RecordNotFoundError } from "@/lib/errors";
import { handleSsrError } from "@/lib/errors/ssr";
import { GROUP_STATUS } from "@/types";
import { parseCycleParam } from "@/utils/url-state";
import { SplitGroupsClient } from "./components/split-groups-client";
import { composeSplitGroupViewModel } from "./utils/types";

interface SplitGroupsPageProps {
  searchParams?: Promise<{
    cycle?: string;
    group?: string;
  }>;
}

async function loadOptional<T>(
  loader: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await loader();
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return fallback;
    }
    throw err;
  }
}

async function loadOrEmptyList<T, M = undefined>(
  loader: () => Promise<{ data: T[]; meta?: M }>,
): Promise<{ data: T[]; meta?: M }> {
  try {
    return await loader();
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return { data: [] };
    }
    throw err;
  }
}

async function loadSplitGroupsSsrData(
  cycleSlug: string,
): Promise<SplitGroupsClientProps["initialData"]> {
  const [shellRes, groupsRes, remindersRes] = await Promise.all([
    shellController.getContext({ includeNotifications: false }),
    loadOrEmptyList(() => groupsController.list({})),
    loadOrEmptyList(() => remindersController.list({})),
  ]);

  const user = shellRes.data.user;
  if (!user) {
    redirect("/login?next=%2Fsplit-groups");
  }

  const hydratedGroups = await Promise.all(
    groupsRes.data.map(async (group) => {
      const [membersRes, balancesRes, debtsRes, summariesRes, settingsRes] =
        await Promise.all([
          loadOrEmptyList(() =>
            groupMembersController.list({ groupId: group.id }),
          ),
          loadOrEmptyList(() =>
            groupBalancesController.list({ groupId: group.id }),
          ),
          loadOrEmptyList(() =>
            groupDebtsController.list({ groupId: group.id }),
          ),
          loadOrEmptyList(() =>
            groupCycleSummariesController.list({
              groupId: group.id,
              cycleSlug,
            }),
          ),
          loadOptional(
            () => groupSettingsController.get({ groupId: group.id }),
            null,
          ),
        ]);

      return composeSplitGroupViewModel({
        group,
        members: membersRes.data,
        balances: balancesRes.data,
        debts: debtsRes.data,
        cycleSummaries: summariesRes.data,
        settings: settingsRes?.data ?? null,
        currentUserId: user.id,
      });
    }),
  );

  const activeGroups = hydratedGroups.filter(
    (g) => g.status !== GROUP_STATUS.ARCHIVED,
  );
  const archivedGroups = hydratedGroups.filter(
    (g) => g.status === GROUP_STATUS.ARCHIVED,
  );

  const defaultCurrency =
    activeGroups[0]?.baseCurrency ??
    archivedGroups[0]?.baseCurrency ??
    user.displayCurrency ??
    user.baseCurrency ??
    "USD";

  return {
    activeGroups,
    archivedGroups,
    cycleSlug,
    reminderCooldowns: remindersRes.data,
    defaultCurrency,
    loadError: null,
  };
}

export default async function SplitGroupsPage({
  searchParams,
}: SplitGroupsPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const cycleSlug = parseCycleParam(resolvedSearchParams.cycle);

  let pageData: SplitGroupsClientProps["initialData"];
  try {
    pageData = await loadSplitGroupsSsrData(cycleSlug);
  } catch (err) {
    handleSsrError(err);
  }

  return (
    <SplitGroupsClient
      initialData={pageData}
      defaultCurrency={pageData.defaultCurrency ?? "USD"}
    />
  );
}
