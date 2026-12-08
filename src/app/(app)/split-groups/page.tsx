import { SplitGroupsClient } from "./components/SplitGroupsClient";
import { parseCycleParam } from "@/utils/url-state";
import { requireAuthenticatedUser } from "@/lib/auth/guards";
import { loadSplitGroupsPage } from "@/services/groups";

interface SplitGroupsPageProps {
  searchParams?: Promise<{
    cycle?: string;
    group?: string;
  }>;
}

export default async function SplitGroupsPage({
  searchParams,
}: SplitGroupsPageProps) {
  const user = await requireAuthenticatedUser("/split-groups");
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const cycleSlug = parseCycleParam(resolvedSearchParams.cycle);

  const pageData = await loadSplitGroupsPage({
    actorUserId: user.id,
    cycleSlug,
  });

  return (
    <SplitGroupsClient
      initialData={pageData}
      defaultCurrency={pageData.defaultCurrency ?? "USD"}
    />
  );
}
