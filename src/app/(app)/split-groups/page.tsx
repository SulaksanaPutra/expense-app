import { notFound, redirect } from "next/navigation";
import { listGroupsController } from "@/controllers/groups.controller";
import { isAppError } from "@/lib/errors";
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

  let pageData: SplitGroupsPageData;
  try {
    const response = await listGroupsController({
      cycleSlug,
      includeArchived: true,
    });
    pageData = {
      activeGroups: response.data,
      archivedGroups: response.meta?.archivedGroups ?? [],
      cycleSlug: response.meta?.cycleSlug ?? cycleSlug,
      reminderCooldowns: response.meta?.reminderCooldowns ?? [],
      defaultCurrency:
        response.data[0]?.baseCurrency ??
        response.meta?.archivedGroups?.[0]?.baseCurrency ??
        "USD",
      loadError: null,
    };
  } catch (err) {
    if (isAppError(err) && err.status === 401) {
      redirect("/login?next=%2Fsplit-groups");
    }
    if (isAppError(err) && err.status === 404) {
      notFound();
    }
    pageData = {
      activeGroups: [],
      archivedGroups: [],
      cycleSlug,
      reminderCooldowns: [],
      defaultCurrency: "USD",
      loadError: isAppError(err)
        ? err.message
        : "Unable to load split groups.",
    };
  }

  return (
    <SplitGroupsClient
      initialData={pageData}
      defaultCurrency={pageData.defaultCurrency ?? "USD"}
    />
  );
}
