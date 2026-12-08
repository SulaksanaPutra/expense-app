import { redirect } from "next/navigation";
import { listGroupsController } from "@/controllers/groups.controller";
import { parseCycleParam } from "@/utils/url-state";
import {
  SplitGroupsClient,
  type SplitGroupsPageData,
} from "./components/SplitGroupsClient";

interface SplitGroupsPageProps {
  searchParams?: Promise<{
    cycle?: string;
    group?: string;
  }>;
}

export default async function SplitGroupsPage({
  searchParams,
}: SplitGroupsPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const cycleSlug = parseCycleParam(resolvedSearchParams.cycle);

  const result = await listGroupsController({
    cycleSlug,
    includeArchived: true,
  });

  if (!result.ok && result.status === 401) {
    redirect("/login?next=%2Fsplit-groups");
  }

  const pageData: SplitGroupsPageData = result.ok
    ? {
        activeGroups: result.data.data,
        archivedGroups: result.data.meta?.archivedGroups ?? [],
        cycleSlug: result.data.meta?.cycleSlug ?? cycleSlug,
        reminderCooldowns: result.data.meta?.reminderCooldowns ?? [],
        defaultCurrency:
          result.data.data[0]?.baseCurrency ??
          result.data.meta?.archivedGroups?.[0]?.baseCurrency ??
          "USD",
        loadError: null,
      }
    : {
        activeGroups: [],
        archivedGroups: [],
        cycleSlug,
        reminderCooldowns: [],
        defaultCurrency: "USD",
        loadError: result.error,
      };

  return (
    <SplitGroupsClient
      initialData={pageData}
      defaultCurrency={pageData.defaultCurrency ?? "USD"}
    />
  );
}
