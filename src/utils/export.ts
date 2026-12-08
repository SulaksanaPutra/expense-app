import { formatMinorUnitsDecimal } from "./money";

export type ExportFormat = "csv" | "json";

const FORMULA_INJECTION_RE = /^[=+\-@\t\r]/;

export function neutralizeCsvFormula(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  return FORMULA_INJECTION_RE.test(str) ? `'${str}` : str;
}

export function escapeCsvCell(value: unknown): string {
  const neutralized = neutralizeCsvFormula(value);
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replaceAll('"', '""')}"`;
  }
  return neutralized;
}

export function serializeCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
): string {
  const lines: string[] = [
    headers.map((header) => escapeCsvCell(header)).join(","),
  ];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(","));
  }
  return `${lines.join("\n")}\n`;
}

export function serializeJson(data: unknown, pretty = true): string {
  return JSON.stringify(data, null, pretty ? 2 : undefined);
}

export function triggerBlobDownload(
  content: string | Blob,
  filename: string,
  mimeType: string,
): void {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return;
  }
  const blob =
    content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.setAttribute("href", objectUrl);
  anchor.setAttribute("download", filename);
  anchor.style.display = "none";
  document.body?.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

export interface ExpensesReportExportRow {
  id: string;
  groupName: string;
  expenseDate: string;
  description: string;
  category: string;
  payer?: { fullName: string };
  payerFullName?: string;
  amountCents: number;
  currency: string;
  splitMethod: string;
  isLocked: boolean;
}

export function serializeExpensesReportCsv(
  expenses: readonly ExpensesReportExportRow[],
): string {
  const headers = [
    "ID",
    "Group",
    "Date",
    "Description",
    "Category",
    "Paid By",
    "Amount",
    "Currency",
    "Split Method",
    "Locked",
  ];
  const rows = expenses.map((expense) => [
    expense.id,
    expense.groupName,
    expense.expenseDate.slice(0, 10),
    expense.description,
    expense.category,
    expense.payer?.fullName ?? expense.payerFullName ?? "",
    formatMinorUnitsDecimal(expense.amountCents, expense.currency),
    expense.currency,
    expense.splitMethod,
    expense.isLocked ? "Yes" : "No",
  ]);
  return serializeCsv(headers, rows);
}

export function sanitizeExportFilenameSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "report";
}

export function downloadExpensesReport(params: {
  scopeLabel: string;
  cycleSlug: string;
  expenses: readonly ExpensesReportExportRow[];
  format?: ExportFormat;
  filename?: string;
}): void {
  const format = params.format ?? "csv";
  const safeScope = sanitizeExportFilenameSegment(params.scopeLabel);
  const safeCycle = sanitizeExportFilenameSegment(params.cycleSlug);
  const filename =
    params.filename ?? `ledgersplit-${safeScope}-${safeCycle}.${format}`;

  if (format === "json") {
    const json = serializeJson({
      scopeLabel: params.scopeLabel,
      cycleSlug: params.cycleSlug,
      expenses: params.expenses,
    });
    triggerBlobDownload(json, filename, "application/json;charset=utf-8");
    return;
  }

  const csv = serializeExpensesReportCsv(params.expenses);
  triggerBlobDownload(csv, filename, "text/csv;charset=utf-8");
}
