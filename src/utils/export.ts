import type { ExpenseReportResource } from "@/dto/expense-reports";
import type { ReportExecutionDataResource } from "@/dto/reports";
import { formatMinorUnitsDecimal } from "./money";

export interface ReportExportRowInput {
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

export function mapReportToExportRow(
  report: ExpenseReportResource,
  groupNameById?: ReadonlyMap<string, string>,
): ReportExportRowInput {
  return {
    id: report.expenseId,
    groupName: groupNameById?.get(report.groupId) ?? "Group",
    expenseDate: report.expenseDate,
    description: report.description,
    category: report.category,
    payer: report.payer,
    amountCents: report.amountCents,
    currency: report.currency,
    splitMethod: report.splitMethod,
    isLocked: report.isLocked,
  };
}

const FORMULA_INJECTION_RE = /^[\t\r\n]|^\s*[=+\-@|]/;

function escapeCsvCell(value: unknown): string {
  const str =
    value === null || value === undefined
      ? ""
      : String(value).replaceAll("\0", "");
  const neutralized = FORMULA_INJECTION_RE.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replaceAll('"', '""')}"`;
  }
  return neutralized;
}

function triggerBlobDownload(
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
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function serializeExpensesReportCsv(
  expenses: readonly ReportExportRowInput[],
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
  const lines: string[] = [
    headers.map((header) => escapeCsvCell(header)).join(","),
  ];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(","));
  }
  return `${lines.join("\n")}\n`;
}

function sanitizeExportFilenameSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");
  return cleaned || "report";
}

export function downloadExpensesReport(params: {
  scopeLabel: string;
  cycleSlug: string;
  expenses: readonly ReportExportRowInput[];
  format?: "csv" | "json";
  filename?: string;
}): void {
  const format = params.format ?? "csv";
  const safeScope = sanitizeExportFilenameSegment(params.scopeLabel);
  const safeCycle = sanitizeExportFilenameSegment(params.cycleSlug);
  const filename =
    params.filename ?? `ledgersplit-${safeScope}-${safeCycle}.${format}`;

  if (format === "json") {
    const json = JSON.stringify(
      {
        scopeLabel: params.scopeLabel,
        cycleSlug: params.cycleSlug,
        expenses: params.expenses,
      },
      null,
      2,
    );
    triggerBlobDownload(json, filename, "application/json;charset=utf-8");
    return;
  }

  const csv = serializeExpensesReportCsv(params.expenses);
  triggerBlobDownload(csv, filename, "text/csv;charset=utf-8");
}

export function getDynamicReportCellValue(
  row: ReportExecutionDataResource["rows"][number],
  key: string,
): string | number | boolean | undefined {
  switch (key) {
    case "rowKey":
      return row.rowKey;
    case "expenseId":
    case "expense_id":
      return row.expenseId;
    case "groupId":
    case "group_id":
      return row.groupId;
    case "paidById":
    case "paid_by":
      return row.paidById;
    case "category":
      return row.category;
    case "cycleSlug":
    case "cycle_slug":
      return row.cycleSlug;
    case "expenseDate":
    case "expense_date":
      return row.expenseDate;
    case "description":
      return row.description;
    case "splitMethod":
    case "split_method":
      return row.splitMethod;
    case "isLocked":
    case "is_locked":
      return row.isLocked;
    case "lockState":
    case "lock_state":
      return row.lockState;
    case "currency":
      return row.currency;
    case "amountCents":
    case "amount_cents":
      return row.amountCents;
    case "sumAmountCents":
    case "SUM_AMOUNT":
    case "sum_amount":
      return row.sumAmountCents;
    case "count":
    case "COUNT":
      return row.count;
    case "avgAmountCents":
    case "AVG_AMOUNT":
    case "avg_amount":
      return row.avgAmountCents;
    case "maxExpenseDate":
    case "MAX_EXPENSE_DATE":
    case "max_expense_date":
      return row.maxExpenseDate;
    default:
      return undefined;
  }
}

export function serializeDynamicReportCsv(params: {
  columns: readonly ReportExecutionDataResource["columns"][number][];
  rows: readonly ReportExecutionDataResource["rows"][number][];
  entities: readonly ReportExecutionDataResource["entities"][number][];
}): string {
  const entityMap = new Map<string, string>();
  for (const entity of params.entities) {
    entityMap.set(`${entity.entityType}:${entity.id}`, entity.label);
    if (!entityMap.has(entity.id)) {
      entityMap.set(entity.id, entity.label);
    }
  }

  const headerLine = params.columns
    .map((col) => escapeCsvCell(col.label))
    .join(",");
  const dataLines = params.rows.map((row) =>
    params.columns
      .map((col) => {
        const val = getDynamicReportCellValue(row, col.key);
        let formatted = "";

        if (col.type === "MONEY") {
          if (typeof val === "number" && Number.isFinite(val)) {
            const curVal = col.currencyKey
              ? getDynamicReportCellValue(row, col.currencyKey)
              : row.currency;
            const currency =
              typeof curVal === "string" && curVal.trim()
                ? curVal.trim().toUpperCase()
                : "USD";
            formatted = `${formatMinorUnitsDecimal(val, currency)} ${currency}`;
          }
        } else if (col.type === "NUMBER") {
          formatted =
            typeof val === "number" && Number.isFinite(val) ? String(val) : "";
        } else if (col.type === "DATE") {
          if (typeof val === "string" && val.trim()) {
            formatted = /^\d{4}-\d{2}-\d{2}/.test(val) ? val.slice(0, 10) : val;
          }
        } else if (col.type === "BOOLEAN") {
          formatted = typeof val === "boolean" ? (val ? "Yes" : "No") : "";
        } else if (col.type === "BADGE") {
          if (val !== null && val !== undefined && val !== "") {
            const str = String(val);
            formatted =
              str === "ALL_LOCKED"
                ? "Locked"
                : str === "PARTIAL"
                  ? "Partial"
                  : str === "OPEN"
                    ? "Open"
                    : str;
          }
        } else if (col.entityType) {
          const id = typeof val === "string" ? val : "";
          const fallback =
            col.entityType === "GROUP" ? "Unknown Group" : "Unknown Member";
          formatted = id
            ? (entityMap.get(`${col.entityType}:${id}`) ??
              entityMap.get(id) ??
              fallback)
            : fallback;
        } else {
          formatted = val === null || val === undefined ? "" : String(val);
        }

        return escapeCsvCell(formatted);
      })
      .join(","),
  );
  return `${[headerLine, ...dataLines].join("\n")}\n`;
}

export function downloadDynamicReportCsv(params: {
  templateName: string;
  cycleSlug?: string;
  columns: readonly ReportExecutionDataResource["columns"][number][];
  rows: readonly ReportExecutionDataResource["rows"][number][];
  entities: readonly ReportExecutionDataResource["entities"][number][];
}): string {
  const csv = serializeDynamicReportCsv({
    columns: params.columns,
    rows: params.rows,
    entities: params.entities,
  });
  const safeName = sanitizeExportFilenameSegment(params.templateName);
  const safeCycle = params.cycleSlug
    ? sanitizeExportFilenameSegment(params.cycleSlug)
    : "";
  const filename = safeCycle
    ? `ledgersplit-${safeName}-${safeCycle}.csv`
    : `ledgersplit-${safeName}.csv`;
  triggerBlobDownload(csv, filename, "text/csv;charset=utf-8");
  return csv;
}
