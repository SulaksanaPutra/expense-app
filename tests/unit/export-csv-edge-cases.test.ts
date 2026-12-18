import { describe, expect, it } from "vitest";
import type { ExpenseReportResource } from "@/dto/expense-reports";
import type { ReportExecutionDataResource } from "@/dto/reports";
import {
  getDynamicReportCellValue,
  mapReportToExportRow,
  serializeDynamicReportCsv,
  serializeExpensesReportCsv,
  type ReportExportRowInput,
} from "@/utils/export";

function makeExpenseRow(
  overrides: Partial<ReportExportRowInput> = {},
): ReportExportRowInput {
  return {
    id: "exp-1",
    groupName: "Apartment 4B",
    expenseDate: "2026-12-15T08:30:00.000Z",
    description: "Groceries",
    category: "GROCERIES",
    payer: { fullName: "Alex Rivera" },
    amountCents: 1250,
    currency: "USD",
    splitMethod: "EQUAL",
    isLocked: false,
    ...overrides,
  };
}

describe("export.ts CSV serialization edge cases (wave27)", () => {
  it("emits only the header row with trailing newline for empty expense lists", () => {
    const csv = serializeExpensesReportCsv([]);
    expect(csv).toBe(
      "ID,Group,Date,Description,Category,Paid By,Amount,Currency,Split Method,Locked\n",
    );
  });

  it("strips NUL bytes before formula-injection neutralization so NUL prefixes cannot bypass escaping", () => {
    const csv = serializeExpensesReportCsv([
      makeExpenseRow({
        id: "exp-nul-1",
        description: "\0=SUM(A1:A2)",
        groupName: "\0\0+cmd|'/C calc'!A0",
        payer: { fullName: '\0  @HYPERLINK("https://evil.test")' },
      }),
      makeExpenseRow({
        id: "exp-nul-2",
        description: "Coffee\0Shop",
        groupName: "\0-1+1",
        payer: undefined,
        payerFullName: "\0|calc",
      }),
    ]);

    expect(csv).not.toContain("\0");
    const lines = csv.trimEnd().split("\n");
    expect(lines[1]).toBe(
      'exp-nul-1,\'+cmd|\'/C calc\'!A0,2026-12-15,\'=SUM(A1:A2),GROCERIES,"\'  @HYPERLINK(""https://evil.test"")",12.50,USD,EQUAL,No',
    );
    expect(lines[2]).toBe(
      "exp-nul-2,'-1+1,2026-12-15,CoffeeShop,GROCERIES,'|calc,12.50,USD,EQUAL,No",
    );
  });

  it("quotes and escapes embedded quotes, commas, LF, CRLF, and combined formula+CRLF payloads", () => {
    const csv = serializeExpensesReportCsv([
      makeExpenseRow({
        id: "exp-crlf",
        description: 'Line 1, "quoted"\r\nLine 2',
        groupName: "\r\n=1+1",
        payer: { fullName: '  =HYPERLINK("http://a","b,c")' },
        amountCents: 4500,
        currency: "JPY",
        isLocked: true,
      }),
    ]);

    const expectedRow = [
      "exp-crlf",
      '"\'\r\n=1+1"',
      "2026-12-15",
      '"Line 1, ""quoted""\r\nLine 2"',
      "GROCERIES",
      '"\'  =HYPERLINK(""http://a"",""b,c"")"',
      "4500",
      "JPY",
      "EQUAL",
      "Yes",
    ].join(",");

    expect(csv).toBe(
      `ID,Group,Date,Description,Category,Paid By,Amount,Currency,Split Method,Locked\n${expectedRow}\n`,
    );
  });

  it("handles missing payer fallback, payerFullName fallback, and negative amounts", () => {
    const csv = serializeExpensesReportCsv([
      makeExpenseRow({
        id: "exp-neg",
        payer: undefined,
        payerFullName: undefined,
        amountCents: -2599,
        currency: "USD",
      }),
    ]);
    const lines = csv.trimEnd().split("\n");
    expect(lines[1]).toBe(
      "exp-neg,Apartment 4B,2026-12-15,Groceries,GROCERIES,,'-25.99,USD,EQUAL,No",
    );
  });

  it("neutralizes formula injection and NUL bytes in dynamic report headers and hydrated entity labels", () => {
    const columns: ReportExecutionDataResource["columns"] = [
      {
        key: "paidById",
        label: "\0=HEADER()",
        type: "STRING",
        sortable: false,
        entityType: "USER",
      },
      {
        key: "groupId",
        label: "Group, Name",
        type: "STRING",
        sortable: false,
        entityType: "GROUP",
      },
      {
        key: "sumAmountCents",
        label: "Total",
        type: "MONEY",
        sortable: false,
      },
      {
        key: "count",
        label: "Count",
        type: "NUMBER",
        sortable: false,
      },
      {
        key: "maxExpenseDate",
        label: "Date",
        type: "DATE",
        sortable: false,
      },
      {
        key: "isLocked",
        label: "Locked",
        type: "BOOLEAN",
        sortable: false,
      },
    ];

    const entities: ReportExecutionDataResource["entities"] = [
      {
        entityType: "USER",
        id: "shared-id",
        label: "\0=USER_FORMULA()",
        secondaryLabel: null,
        avatarUrl: null,
      },
      {
        entityType: "GROUP",
        id: "shared-id",
        label: 'Group "A"\r\nB',
        secondaryLabel: null,
        avatarUrl: null,
      },
    ];

    const rows: ReportExecutionDataResource["rows"] = [
      {
        rowKey: "r-1",
        paidById: "shared-id",
        groupId: "shared-id",
        sumAmountCents: Number.NaN,
        count: Number.POSITIVE_INFINITY,
        maxExpenseDate: "   ",
        isLocked: undefined,
      },
      {
        rowKey: "r-2",
        paidById: undefined,
        groupId: undefined,
        sumAmountCents: 1999,
        currency: "  eur ",
        count: 0,
        maxExpenseDate: "Q4 2026",
        isLocked: false,
      },
    ];

    const csv = serializeDynamicReportCsv({ columns, rows, entities });
    expect(csv).not.toContain("\0");

    const expected = [
      '\'=HEADER(),"Group, Name",Total,Count,Date,Locked',
      '\'=USER_FORMULA(),"Group ""A""\r\nB",,,,',
      "Unknown Member,Unknown Group,19.99 EUR,0,Q4 2026,No",
    ].join("\n");
    expect(csv).toBe(`${expected}\n`);
  });

  it("maps ExpenseReportResource cleanly via mapReportToExportRow and resolves dynamic row aliases", () => {
    const resource: ExpenseReportResource = {
      expenseId: "exp-42",
      groupId: "grp-1",
      cycleSlug: "2026-12",
      expenseDate: "2026-12-15",
      description: "Villa deposit",
      category: "TRAVEL",
      paidBy: "u-1",
      payer: {
        id: "u-1",
        fullName: "Nadia Putri",
        email: "nadia@example.com",
        avatarUrl: null,
      },
      amountCents: 500000,
      currency: "IDR",
      splitMethod: "EQUAL",
      isLocked: true,
      syncedAt: "2026-12-15T00:00:00.000Z",
    };

    const mapped = mapReportToExportRow(
      resource,
      new Map([["grp-1", "Bali Trip"]]),
    );
    expect(mapped).toEqual({
      id: "exp-42",
      groupName: "Bali Trip",
      expenseDate: "2026-12-15",
      description: "Villa deposit",
      category: "TRAVEL",
      payer: resource.payer,
      amountCents: 500000,
      currency: "IDR",
      splitMethod: "EQUAL",
      isLocked: true,
    });

    const dynamicRow: ReportExecutionDataResource["rows"][number] = {
      rowKey: "rk-99",
      expenseId: "exp-42",
      groupId: "grp-1",
      cycleSlug: "2026-12",
      expenseDate: "2026-12-15",
      splitMethod: "EXACT",
      isLocked: true,
      amountCents: 500000,
      avgAmountCents: 250000,
      count: 2,
      maxExpenseDate: "2026-12-15",
    };

    expect(getDynamicReportCellValue(dynamicRow, "rowKey")).toBe("rk-99");
    expect(getDynamicReportCellValue(dynamicRow, "expense_id")).toBe("exp-42");
    expect(getDynamicReportCellValue(dynamicRow, "group_id")).toBe("grp-1");
    expect(getDynamicReportCellValue(dynamicRow, "cycle_slug")).toBe("2026-12");
    expect(getDynamicReportCellValue(dynamicRow, "expense_date")).toBe(
      "2026-12-15",
    );
    expect(getDynamicReportCellValue(dynamicRow, "split_method")).toBe("EXACT");
    expect(getDynamicReportCellValue(dynamicRow, "is_locked")).toBe(true);
    expect(getDynamicReportCellValue(dynamicRow, "amount_cents")).toBe(500000);
    expect(getDynamicReportCellValue(dynamicRow, "AVG_AMOUNT")).toBe(250000);
    expect(getDynamicReportCellValue(dynamicRow, "COUNT")).toBe(2);
    expect(getDynamicReportCellValue(dynamicRow, "MAX_EXPENSE_DATE")).toBe(
      "2026-12-15",
    );
  });
});
