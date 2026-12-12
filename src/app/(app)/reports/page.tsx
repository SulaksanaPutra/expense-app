import { reportTemplatesController } from "@/controllers/report-templates.controller";
import { handleSsrError } from "@/lib/errors/ssr";
import { isValidCycleSlug } from "@/utils/url-state";
import { ReportsGalleryClient } from "./components/reports-gallery-client";

const INITIAL_PAGE_SIZE = 12;

export default async function ReportsPage({
  searchParams,
}: {
  searchParams?: Promise<{ group?: string; cycle?: string }>;
}) {
  const resolvedParams = searchParams ? await searchParams : {};
  const rawGroup =
    typeof resolvedParams.group === "string" ? resolvedParams.group.trim() : "";
  const initialGroupId =
    rawGroup.length > 0 && rawGroup !== "all" ? rawGroup : undefined;
  const initialCycleSlug =
    typeof resolvedParams.cycle === "string" &&
    isValidCycleSlug(resolvedParams.cycle.trim())
      ? resolvedParams.cycle.trim()
      : null;

  let templatesRes;
  try {
    templatesRes = await reportTemplatesController.list({
      page: 1,
      pageSize: INITIAL_PAGE_SIZE,
      sort: "recent",
    });
  } catch (err) {
    handleSsrError(err);
  }

  const initialTemplates = templatesRes.data;
  const initialTotalCount =
    templatesRes.meta?.totalCount ??
    templatesRes.meta?.pagination?.totalItems ??
    initialTemplates.length;
  const fallbackTotalPages = Math.max(
    1,
    Math.ceil(initialTotalCount / INITIAL_PAGE_SIZE),
  );
  const initialPagination = templatesRes.meta?.pagination ?? {
    page: 1,
    pageSize: INITIAL_PAGE_SIZE,
    totalItems: initialTotalCount,
    totalPages: fallbackTotalPages,
    hasNextPage: fallbackTotalPages > 1,
    hasPreviousPage: false,
  };

  return (
    <ReportsGalleryClient
      initialTemplates={initialTemplates}
      initialPagination={initialPagination}
      initialTotalCount={initialTotalCount}
      initialGroupId={initialGroupId}
      initialCycleSlug={initialCycleSlug}
    />
  );
}
