import { notFound } from "next/navigation";
import { ReportViewerClient } from "@/app/(app)/reports/components/report-viewer-client";
import { toReportSpecRequest } from "@/app/(app)/reports/utils/ai-report-builder-helpers";
import { reportTemplatesController } from "@/controllers/report-templates.controller";
import { reportsController } from "@/controllers/reports.controller";
import type { ReportExecutionResponse } from "@/dto/reports";
import {
  UnauthenticatedError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import { handleSsrError } from "@/lib/errors/ssr";
import { ALL_GROUPS_VALUE, isValidCycleSlug } from "@/utils/url-state";

function firstSearchParam(value: string | string[] | undefined): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

export default async function SavedReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams ??
      Promise.resolve<Record<string, string | string[] | undefined>>({}),
  ]);

  const urlParams = new URLSearchParams();
  for (const [key, value] of Object.entries(resolvedSearchParams)) {
    if (typeof value === "string") {
      urlParams.set(key, value);
    } else if (Array.isArray(value) && typeof value[0] === "string") {
      urlParams.set(key, value[0]);
    }
  }
  const initialSearch = urlParams.toString();

  const rawGroup = firstSearchParam(resolvedSearchParams.group).trim();
  const normalizedGroup =
    rawGroup.length > 0 && rawGroup !== ALL_GROUPS_VALUE ? rawGroup : undefined;
  const rawCycle = firstSearchParam(resolvedSearchParams.cycle).trim();
  const normalizedCycle = isValidCycleSlug(rawCycle) ? rawCycle : undefined;

  let template: Awaited<
    ReturnType<typeof reportTemplatesController.get>
  >["data"];
  try {
    const templateRes = await reportTemplatesController.get({
      templateId: id,
    });
    template = templateRes.data;
  } catch (err) {
    if (err instanceof ValidationError) {
      notFound();
    }
    handleSsrError(err);
  }

  let initialExecution: ReportExecutionResponse | null = null;
  try {
    initialExecution = await reportsController.executeUnsaved({
      spec: toReportSpecRequest(template.spec),
      groupId: normalizedGroup,
      cycleSlug: normalizedCycle,
      page: 1,
      pageSize: 25,
    });
  } catch (err) {
    if (
      err instanceof UnauthenticatedError ||
      err instanceof UnauthorizedError
    ) {
      handleSsrError(err);
    }
    initialExecution = null;
  }

  return (
    <ReportViewerClient
      template={template}
      initialExecution={initialExecution}
      initialSearch={initialSearch}
    />
  );
}
