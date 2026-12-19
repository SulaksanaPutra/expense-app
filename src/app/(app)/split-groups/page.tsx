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
import { handleSsrError } from "@/lib/errors/ssr";
import { loadOrEmptyList, loadOrFallback } from "@/lib/api/ssr-helpers";
import { GROUP_STATUS } from "@/types";
import { parseCycleParam } from "@/utils/url-state";
import { SplitGroupsClient } from "./components/split-groups-client";
import { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";

interface SplitGroupsPageProps {
  searchParams?: Promise<{
    cycle?: string;
    group?: string;
  }>;
}

async function loadSplitGroupsSsrData(
  cycleSlug: string,
): Promise<SplitGroupsClientProps["initialData"]> {
  const [shellRes, groupsRes, remindersRes] = await Promise.all([
    shellController.getContext({}),
    loadOrEmptyList(() => groupsController.list({ pageSize: 100 })),
    loadOrEmptyList(() => remindersController.list({})),
  ]);

  const user = shellRes.data.user;
  if (!user) {
    redirect("/login?next=%2Fsplit-groups");
  }

  const activeGroupIds = groupsRes.data
    .filter((g) => g.status !== GROUP_STATUS.ARCHIVED)
    .map((g) => g.id);

  const [
    activeMembersRes,
    activeBalancesRes,
    activeDebtsRes,
    activeSummariesRes,
    activeSettingsRes,
  ] = await Promise.all([
    activeGroupIds.length > 0
      ? loadOrEmptyList(() =>
          groupMembersController.list({
            groupIds: activeGroupIds,
          }),
        )
      : Promise.resolve({ data: [] }),
    activeGroupIds.length > 0
      ? loadOrEmptyList(() => groupBalancesController.list())
      : Promise.resolve({ data: [] }),
    activeGroupIds.length > 0
      ? loadOrEmptyList(() => groupDebtsController.list())
      : Promise.resolve({ data: [] }),
    activeGroupIds.length > 0
      ? loadOrEmptyList(() =>
          groupCycleSummariesController.list({ cycleSlug }),
        )
      : Promise.resolve({ data: [] }),
    activeGroupIds.length > 0
      ? loadOrEmptyList(() =>
          groupSettingsController.list({
            groupIds: activeGroupIds,
          }),
        )
      : Promise.resolve({ data: [] }),
  ]);

  const membersByGroup = new Map<
    string,
    Array<(typeof activeMembersRes.data)[number]>
  >();
  for (const m of activeMembersRes.data) {
    const list = membersByGroup.get(m.groupId);
    if (list) list.push(m);
    else membersByGroup.set(m.groupId, [m]);
  }
  const balancesByGroup = new Map<
    string,
    Array<(typeof activeBalancesRes.data)[number]>
  >();
  for (const b of activeBalancesRes.data) {
    const list = balancesByGroup.get(b.groupId);
    if (list) list.push(b);
    else balancesByGroup.set(b.groupId, [b]);
  }
  const debtsByGroup = new Map<
    string,
    Array<(typeof activeDebtsRes.data)[number]>
  >();
  for (const d of activeDebtsRes.data) {
    const list = debtsByGroup.get(d.groupId);
    if (list) list.push(d);
    else debtsByGroup.set(d.groupId, [d]);
  }
  const summariesByGroup = new Map<
    string,
    Array<(typeof activeSummariesRes.data)[number]>
  >();
  for (const s of activeSummariesRes.data) {
    const list = summariesByGroup.get(s.groupId);
    if (list) list.push(s);
    else summariesByGroup.set(s.groupId, [s]);
  }
  const settingsByGroup = new Map(
    activeSettingsRes.data.map((s) => [s.groupId, s]),
  );

  const hydratedGroups = await Promise.all(
    groupsRes.data.map(async (group) => {
      if (group.status !== GROUP_STATUS.ARCHIVED) {
        return composeSplitGroupViewModel({
          group,
          members: membersByGroup.get(group.id) ?? [],
          balances: balancesByGroup.get(group.id) ?? [],
          debts: debtsByGroup.get(group.id) ?? [],
          cycleSummaries: summariesByGroup.get(group.id) ?? [],
          settings: settingsByGroup.get(group.id) ?? null,
          currentUserId: user.id,
        });
      }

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
          loadOrFallback(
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
