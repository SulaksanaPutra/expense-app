export interface ReportTemplatesQueryKeyParams {
  page: number;
  pageSize: number;
  sort: string;
  search: string;
  pinnedOnly: boolean;
}

export const reportKeys = {
  templatesAll: ["report-templates"] as const,
  templatesList: (params: ReportTemplatesQueryKeyParams) =>
    [...reportKeys.templatesAll, params] as const,
  execution: (specKey: string, resetVersion: number) =>
    ["report-execution", specKey, resetVersion] as const,
};
