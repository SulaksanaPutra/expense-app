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
import { loadOrEmptyList } from "@/lib/api/ssr-helpers";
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
  const [
    shellRes,
    groupsRes,
    remindersRes,
    activeBalancesRes,
    activeDebtsRes,
    activeSummariesRes,
  ] = await Promise.all([
    shellController.getContext({}),
    loadOrEmptyList(() => groupsController.list({ pageSize: 100 })),
    loadOrEmptyList(() => remindersController.list({})),
    loadOrEmptyList(() => groupBalancesController.list()),
    loadOrEmptyList(() => groupDebtsController.list()),
    loadOrEmptyList(() => groupCycleSummariesController.list({ cycleSlug })),
  ]);

  const user = shellRes.data.user;
  if (!user) {
    redirect("/login?next=%2Fsplit-groups");
  }

  const allGroupIds = groupsRes.data.map((g) => g.id);
  const archivedGroupIds = groupsRes.data
    .filter((g) => g.status === GROUP_STATUS.ARCHIVED)
    .map((g) => g.id);

  const [
    allMembersRes,
    allSettingsRes,
    archivedBalancesResults,
    archivedDebtsResults,
    archivedSummariesResults,
  ] = await Promise.all([
    allGroupIds.length > 0
      ? loadOrEmptyList(() =>
          groupMembersController.list({
            groupIds: allGroupIds,
          }),
        )
      : Promise.resolve({ data: [] }),
    allGroupIds.length > 0
      ? loadOrEmptyList(() =>
          groupSettingsController.list({
            groupIds: allGroupIds,
          }),
        )
      : Promise.resolve({ data: [] }),
    Promise.all(
      archivedGroupIds.map((groupId) =>
        loadOrEmptyList(() => groupBalancesController.list({ groupId })),
      ),
    ),
    Promise.all(
      archivedGroupIds.map((groupId) =>
        loadOrEmptyList(() => groupDebtsController.list({ groupId })),
      ),
    ),
    Promise.all(
      archivedGroupIds.map((groupId) =>
        loadOrEmptyList(() =>
          groupCycleSummariesController.list({ groupId, cycleSlug }),
        ),
      ),
    ),
  ]);

  const membersByGroup = new Map<
    string,
    Array<(typeof allMembersRes.data)[number]>
  >();
  for (const m of allMembersRes.data) {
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
  for (const res of archivedBalancesResults) {
    for (const b of res.data) {
      const list = balancesByGroup.get(b.groupId);
      if (list) list.push(b);
      else balancesByGroup.set(b.groupId, [b]);
    }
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
  for (const res of archivedDebtsResults) {
    for (const d of res.data) {
      const list = debtsByGroup.get(d.groupId);
      if (list) list.push(d);
      else debtsByGroup.set(d.groupId, [d]);
    }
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
  for (const res of archivedSummariesResults) {
    for (const s of res.data) {
      const list = summariesByGroup.get(s.groupId);
      if (list) list.push(s);
      else summariesByGroup.set(s.groupId, [s]);
    }
  }
  const settingsByGroup = new Map(
    allSettingsRes.data.map((s) => [s.groupId, s]),
  );

  const hydratedGroups = groupsRes.data.map((group) =>
    composeSplitGroupViewModel({
      group,
      members: membersByGroup.get(group.id) ?? [],
      balances: balancesByGroup.get(group.id) ?? [],
      debts: debtsByGroup.get(group.id) ?? [],
      cycleSummaries: summariesByGroup.get(group.id) ?? [],
      settings: settingsByGroup.get(group.id) ?? null,
      currentUserId: user.id,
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
