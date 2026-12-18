import { describe, expect, it } from "vitest";
import type { ReportExecutionDataResource } from "@/dto/reports";
import {
  getDynamicReportCellValue,
  serializeDynamicReportCsv,
} from "@/utils/export";

const COLUMNS: ReportExecutionDataResource["columns"] = [
  {
    key: "paidById",
    label: "Paid By",
    type: "STRING",
    sortable: true,
    entityType: "USER",
  },
  {
    key: "groupId",
    label: "Group",
    type: "STRING",
    sortable: false,
    entityType: "GROUP",
  },
  {
    key: "description",
    label: "Description",
    type: "STRING",
    sortable: true,
  },
  {
    key: "count",
    label: "Count",
    type: "NUMBER",
    sortable: true,
  },
  {
    key: "sumAmountCents",
    label: "Total Amount",
    type: "MONEY",
    currencyKey: "currency",
    sortable: true,
  },
  {
    key: "maxExpenseDate",
    label: "Last Expense",
    type: "DATE",
    sortable: true,
  },
  {
    key: "isLocked",
    label: "Locked Flag",
    type: "BOOLEAN",
    sortable: false,
  },
  {
    key: "lockState",
    label: "Lock State",
    type: "BADGE",
    sortable: true,
  },
];

const ENTITIES: ReportExecutionDataResource["entities"] = [
  {
    entityType: "USER",
    id: "user-budi",
    label: "Budi Santoso",
    secondaryLabel: "budi@example.com",
    avatarUrl: null,
  },
  {
    entityType: "GROUP",
    id: "grp-apt-4b",
    label: "Apartment 4B",
    secondaryLabel: null,
    avatarUrl: null,
  },
];

describe("serializeDynamicReportCsv (#244)", () => {
  it("formats all 6 column types, native multi-currency minor units, entity hydration, fallbacks, and canonical lock badges", () => {
    const rows: ReportExecutionDataResource["rows"] = [
      {
        rowKey: "r-1",
        paidById: "user-budi",
        groupId: "grp-apt-4b",
        description: "Weekly groceries, Costco",
        count: 14,
        sumAmountCents: 64280,
        currency: "USD",
        maxExpenseDate: "2026-11-26T00:00:00.000Z",
        isLocked: true,
        lockState: "ALL_LOCKED",
      },
      {
        rowKey: "r-2",
        paidById: "user-missing",
        groupId: "grp-missing",
        description: 'Dinner at "Bistro"',
        count: 3,
        sumAmountCents: 29850,
        currency: "EUR",
        maxExpenseDate: "2026-11-24T12:30:00.000Z",
        isLocked: false,
        lockState: "PARTIAL",
      },
      {
        rowKey: "r-3",
        paidById: "user-budi",
        groupId: "grp-apt-4b",
        description: "Tokyo train pass",
        count: 1,
        sumAmountCents: 4500,
        currency: "JPY",
        maxExpenseDate: "2026-11-20T00:00:00.000Z",
        isLocked: false,
        lockState: "OPEN",
      },
    ];

    const csv = serializeDynamicReportCsv({
      columns: COLUMNS,
      rows,
      entities: ENTITIES,
    });
    const lines = csv.trimEnd().split("\n");

    expect(lines[0]).toBe(
      "Paid By,Group,Description,Count,Total Amount,Last Expense,Locked Flag,Lock State",
    );
    expect(lines[1]).toBe(
      'Budi Santoso,Apartment 4B,"Weekly groceries, Costco",14,642.80 USD,2026-11-26,Yes,Locked',
    );
    expect(lines[2]).toBe(
      'Unknown Member,Unknown Group,"Dinner at ""Bistro""",3,298.50 EUR,2026-11-24,No,Partial',
    );
    expect(lines[3]).toBe(
      "Budi Santoso,Apartment 4B,Tokyo train pass,1,4500 JPY,2026-11-20,No,Open",
    );
  });

  it("neutralizes spreadsheet formula-injection prefixes (=, +, -, @, tab, CR)", () => {
    const formulaColumns: ReportExecutionDataResource["columns"] = [
      {
        key: "description",
        label: "Description",
        type: "STRING",
        sortable: false,
      },
    ];
    const formulaRows: ReportExecutionDataResource["rows"] = [
      { rowKey: "f-1", description: "=SUM(A1:A2)" },
      { rowKey: "f-2", description: "+cmd|'/C calc'!A0" },
      { rowKey: "f-3", description: "-1+1" },
      { rowKey: "f-4", description: "@SUM(1,2)" },
      { rowKey: "f-5", description: "\tleading tab" },
      { rowKey: "f-6", description: "\rleading cr" },
    ];

    const csv = serializeDynamicReportCsv({
      columns: formulaColumns,
      rows: formulaRows,
      entities: [],
    });
    const lines = csv.trimEnd().split("\n");

    expect(lines[1]).toBe("'=SUM(A1:A2)");
    expect(lines[2]).toBe("'+cmd|'/C calc'!A0");
    expect(lines[3]).toBe("'-1+1");
    expect(lines[4]).toBe('"\'@SUM(1,2)"');
    expect(lines[5]).toBe("'\tleading tab");
    expect(csv).toContain("\"'\\r".replace("\\r", "\r"));
  });

  it("resolves both camelCase and snake_case canonical report row keys", () => {
    const row: ReportExecutionDataResource["rows"][number] = {
      rowKey: "rk-1",
      paidById: "u-1",
      sumAmountCents: 1250,
      lockState: "PARTIAL",
    };

    expect(getDynamicReportCellValue(row, "paid_by")).toBe("u-1");
    expect(getDynamicReportCellValue(row, "SUM_AMOUNT")).toBe(1250);
    expect(getDynamicReportCellValue(row, "lock_state")).toBe("PARTIAL");
    expect(getDynamicReportCellValue(row, "nonexistent")).toBeUndefined();
  });
});
