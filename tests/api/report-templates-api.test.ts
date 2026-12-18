import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import type { ReportTemplate } from "@/types";

const getUserMock = vi.fn();

const USER_JORDAN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_ELENA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TPL_FOOD = "11111111-1111-4111-8111-111111111101";
const TPL_UTILITIES = "11111111-1111-4111-8111-111111111102";
const TPL_OTHER_USER = "11111111-1111-4111-8111-111111111103";

const BASE_SPEC: ReportTemplate["spec_json"] = {
  schemaVersion: 1,
  dataset: "EXPENSE_REPORTS",
  timeWindow: "SINGLE_CYCLE",
  groupBy: ["category", "paid_by"],
  metrics: ["SUM_AMOUNT", "COUNT"],
  filters: {
    categories: ["Groceries", "Dining & Social"],
    paidByIds: [USER_JORDAN],
    splitMethods: ["EQUAL"],
    isLocked: false,
    search: "market",
  },
  sort: {
    field: "SUM_AMOUNT",
    direction: "DESC",
  },
  kpis: ["TOTAL_SPEND", "TOP_SPENDER"],
};

interface InMemoryDb {
  report_templates: ReportTemplate[];
  quotaLimit: number;
}

let activeDb: InMemoryDb;
let idCounter = 10;

function createInMemorySupabase(db: InMemoryDb) {
  type Filter = {
    col: string;
    val: unknown;
    op: "eq" | "or";
  };
  type OrderClause = {
    col: string;
    ascending: boolean;
    nullsFirst: boolean;
  };

  function filterRows(
    rows: ReportTemplate[],
    filters: Filter[],
  ): ReportTemplate[] {
    return rows.filter((row) =>
      filters.every((f) => {
        if (f.op === "eq") {
          return (row as unknown as Record<string, unknown>)[f.col] === f.val;
        }
        const expression = String(f.val);
        const match = /\.ilike\.%([^%]+)%/.exec(expression);
        if (!match) return true;
        const needle = match[1].toLowerCase();
        const name = row.name.toLowerCase();
        const desc = (row.description ?? "").toLowerCase();
        return name.includes(needle) || desc.includes(needle);
      }),
    );
  }

  function sortRows(
    rows: ReportTemplate[],
    orders: OrderClause[],
  ): ReportTemplate[] {
    const copy = [...rows];
    copy.sort((a, b) => {
      for (const ord of orders) {
        const av = (a as unknown as Record<string, unknown>)[ord.col];
        const bv = (b as unknown as Record<string, unknown>)[ord.col];
        if (av === bv) continue;
        if (av === null || av === undefined) return ord.nullsFirst ? -1 : 1;
        if (bv === null || bv === undefined) return ord.nullsFirst ? 1 : -1;
        if (typeof av === "boolean" && typeof bv === "boolean") {
          return ord.ascending
            ? Number(av) - Number(bv)
            : Number(bv) - Number(av);
        }
        if (typeof av === "number" && typeof bv === "number") {
          return ord.ascending ? av - bv : bv - av;
        }
        const cmp = String(av).localeCompare(String(bv));
        if (cmp !== 0) return ord.ascending ? cmp : -cmp;
      }
      return 0;
    });
    return copy;
  }

  return {
    auth: {
      getUser: getUserMock,
    },
    from(table: "report_templates") {
      const rows = db[table];
      return {
        select(_columns?: string, options?: { count?: string }) {
          const filters: Filter[] = [];
          const orders: OrderClause[] = [];
          let rangeBounds: [number, number] | null = null;
          const builder = {
            eq(col: string, val: unknown) {
              filters.push({ col, val, op: "eq" });
              return builder;
            },
            or(expr: string) {
              filters.push({ col: "", val: expr, op: "or" });
              return builder;
            },
            order(
              col: string,
              opts?: { ascending?: boolean; nullsFirst?: boolean },
            ) {
              orders.push({
                col,
                ascending: opts?.ascending ?? true,
                nullsFirst: opts?.nullsFirst ?? true,
              });
              return builder;
            },
            range(from: number, to: number) {
              rangeBounds = [from, to];
              return builder;
            },
            async single() {
              const matched = filterRows(rows, filters);
              if (!matched[0]) {
                return {
                  data: null,
                  error: { code: "PGRST116", message: "No rows" },
                };
              }
              return { data: matched[0], error: null };
            },
            then<
              TResult1 = {
                data: ReportTemplate[];
                error: null;
                count?: number;
              },
            >(
              onfulfilled?:
                | ((value: {
                    data: ReportTemplate[];
                    error: null;
                    count?: number;
                  }) => TResult1 | PromiseLike<TResult1>)
                | null,
            ) {
              const filtered = sortRows(filterRows(rows, filters), orders);
              const sliced = rangeBounds
                ? filtered.slice(rangeBounds[0], rangeBounds[1] + 1)
                : filtered;
              const payload = options?.count
                ? { data: sliced, error: null, count: filtered.length }
                : { data: sliced, error: null };
              return Promise.resolve(payload).then(onfulfilled);
            },
          };
          return builder;
        },
        insert(
          payload: Omit<ReportTemplate, "id" | "created_at" | "updated_at">,
        ) {
          const userCount = rows.filter(
            (r) => r.user_id === payload.user_id,
          ).length;
          if (userCount >= db.quotaLimit) {
            return {
              select() {
                return {
                  async single() {
                    return {
                      data: null,
                      error: {
                        code: "P0001",
                        message:
                          "Report template quota exceeded (maximum 50 templates per user)",
                      },
                    };
                  },
                };
              },
            };
          }

          idCounter += 1;
          const now = new Date(
            Date.UTC(2026, 11, 11, 10, 0, idCounter),
          ).toISOString();
          const created: ReportTemplate = {
            id: `11111111-1111-4111-8111-1111111111${String(idCounter).padStart(2, "0")}`,
            user_id: payload.user_id,
            name: payload.name,
            description: payload.description ?? null,
            dataset: payload.dataset,
            schema_version: payload.schema_version ?? 1,
            spec_json: payload.spec_json,
            is_pinned: Boolean(payload.is_pinned),
            last_run_at: payload.last_run_at ?? null,
            last_run_row_count: payload.last_run_row_count ?? null,
            created_at: now,
            updated_at: now,
          };
          rows.push(created);
          return {
            select() {
              return {
                async single() {
                  return { data: created, error: null };
                },
              };
            },
          };
        },
        update(patch: Partial<ReportTemplate>) {
          const filters: Filter[] = [];
          const applyUpdate = () => {
            const matched = filterRows(rows, filters);
            for (const row of matched) {
              Object.assign(row, patch);
            }
            return matched;
          };
          const builder = {
            eq(col: string, val: unknown) {
              filters.push({ col, val, op: "eq" });
              return builder;
            },
            select() {
              return {
                async single() {
                  const matched = applyUpdate();
                  if (!matched[0]) {
                    return {
                      data: null,
                      error: { code: "PGRST116", message: "No rows" },
                    };
                  }
                  return { data: matched[0], error: null };
                },
              };
            },
          };
          return builder;
        },
        delete() {
          const filters: Filter[] = [];
          const applyDelete = () => {
            const matched = filterRows(rows, filters);
            const matchedSet = new Set(matched);
            const remaining = rows.filter((r) => !matchedSet.has(r));
            rows.splice(0, rows.length, ...remaining);
            return matched;
          };
          const builder = {
            eq(col: string, val: unknown) {
              filters.push({ col, val, op: "eq" });
              return builder;
            },
            select() {
              return {
                async single() {
                  const matched = applyDelete();
                  if (!matched[0]) {
                    return {
                      data: null,
                      error: { code: "PGRST116", message: "No rows" },
                    };
                  }
                  return { data: matched[0], error: null };
                },
              };
            },
          };
          return builder;
        },
      };
    },
  };
}

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createInMemorySupabase(activeDb),
  createWrappedClient: async () =>
    wrapSupabaseClient(createInMemorySupabase(activeDb) as never),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Personal Report Templates CRUD & Duplicate API (/api/report-templates)", () => {
  beforeEach(() => {
    idCounter = 10;
    activeDb = {
      quotaLimit: 50,
      report_templates: [
        {
          id: TPL_FOOD,
          user_id: USER_JORDAN,
          name: "Monthly Food Spend",
          description: "Groceries and dining breakdown",
          dataset: "EXPENSE_REPORTS",
          schema_version: 1,
          spec_json: BASE_SPEC,
          is_pinned: true,
          last_run_at: "2026-12-10T10:00:00.000Z",
          last_run_row_count: 14,
          created_at: "2026-12-01T10:00:00.000Z",
          updated_at: "2026-12-10T10:00:00.000Z",
        },
        {
          id: TPL_UTILITIES,
          user_id: USER_JORDAN,
          name: "Alpha Utilities Tracker",
          description: "Electric and water bills",
          dataset: "EXPENSE_REPORTS",
          schema_version: 1,
          spec_json: {
            ...BASE_SPEC,
            timeWindow: "TRAILING_3_CYCLES",
            groupBy: ["cycle_slug"],
            filters: { categories: ["Housing & Utilities"] },
          },
          is_pinned: false,
          last_run_at: "2026-12-09T10:00:00.000Z",
          last_run_row_count: 42,
          created_at: "2026-12-02T10:00:00.000Z",
          updated_at: "2026-12-09T10:00:00.000Z",
        },
        {
          id: TPL_OTHER_USER,
          user_id: USER_ELENA,
          name: "Elena Private Audit",
          description: "Owned by another user",
          dataset: "EXPENSE_REPORTS",
          schema_version: 1,
          spec_json: BASE_SPEC,
          is_pinned: true,
          last_run_at: null,
          last_run_row_count: null,
          created_at: "2026-12-03T10:00:00.000Z",
          updated_at: "2026-12-03T10:00:00.000Z",
        },
      ],
    };

    getUserMock.mockResolvedValue({
      data: { user: { id: USER_JORDAN, email: "jordan@ledgersplit.test" } },
      error: null,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests with 401 across endpoints", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });

    const listRes = await app.request(
      "http://localhost:3000/api/report-templates",
    );
    expect(listRes.status).toBe(401);

    const getRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_FOOD}`,
    );
    expect(getRes.status).toBe(401);

    const createRes = await app.request(
      "http://localhost:3000/api/report-templates",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Unauth", spec: BASE_SPEC }),
      },
    );
    expect(createRes.status).toBe(401);

    const deleteRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_FOOD}`,
      { method: "DELETE" },
    );
    expect(deleteRes.status).toBe(401);
  });

  it("lists owned templates with pagination, search, pinned filter, sorting, and empty-list handling", async () => {
    const res = await app.request(
      "http://localhost:3000/api/report-templates?page=1&pageSize=10&sort=recent",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Array<{
        id: string;
        isPinned: boolean;
        spec: { filterCategories: string[] };
      }>;
      meta: {
        totalCount: number;
        pagination: { page: number; totalItems: number };
      };
    };
    expect(body.data).toHaveLength(2);
    expect(body.data.map((t) => t.id)).toEqual([TPL_FOOD, TPL_UTILITIES]);
    expect(body.meta.totalCount).toBe(2);
    expect(body.meta.pagination.totalItems).toBe(2);

    const pinnedRes = await app.request(
      "http://localhost:3000/api/report-templates?pinned=true",
    );
    expect(pinnedRes.status).toBe(200);
    const pinnedBody = (await pinnedRes.json()) as {
      data: Array<{ id: string }>;
    };
    expect(pinnedBody.data.map((t) => t.id)).toEqual([TPL_FOOD]);

    const searchRes = await app.request(
      "http://localhost:3000/api/report-templates?search=electric",
    );
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as {
      data: Array<{ id: string }>;
    };
    expect(searchBody.data.map((t) => t.id)).toEqual([TPL_UTILITIES]);

    const sortRowsRes = await app.request(
      "http://localhost:3000/api/report-templates?pinned=false&sort=rows",
    );
    expect(sortRowsRes.status).toBe(200);
    const sortRowsBody = (await sortRowsRes.json()) as {
      data: Array<{ id: string }>;
    };
    expect(sortRowsBody.data.map((t) => t.id)).toEqual([TPL_UTILITIES]);

    const emptyRes = await app.request(
      "http://localhost:3000/api/report-templates?search=nonexistent-query-xyz",
    );
    expect(emptyRes.status).toBe(200);
    const emptyBody = (await emptyRes.json()) as {
      data: unknown[];
      meta: { totalCount: number; pagination: { totalItems: number } };
    };
    expect(emptyBody.data).toEqual([]);
    expect(emptyBody.meta.totalCount).toBe(0);
    expect(emptyBody.meta.pagination.totalItems).toBe(0);
  });

  it("gets a single owned template with complete flat DTO transformation and returns 404 for another user's template", async () => {
    const ownedRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_FOOD}`,
    );
    expect(ownedRes.status).toBe(200);
    const ownedBody = (await ownedRes.json()) as {
      data: Record<string, unknown>;
    };
    expect(ownedBody.data).toEqual({
      id: TPL_FOOD,
      userId: USER_JORDAN,
      name: "Monthly Food Spend",
      description: "Groceries and dining breakdown",
      dataset: "EXPENSE_REPORTS",
      schemaVersion: 1,
      spec: {
        schemaVersion: 1,
        dataset: "EXPENSE_REPORTS",
        timeWindow: "SINGLE_CYCLE",
        groupBy: ["category", "paid_by"],
        metrics: ["SUM_AMOUNT", "COUNT"],
        filterCategories: ["Groceries", "Dining & Social"],
        filterPaidByIds: [USER_JORDAN],
        filterSplitMethods: ["EQUAL"],
        filterIsLocked: false,
        filterSearch: "market",
        sortField: "SUM_AMOUNT",
        sortDirection: "DESC",
        kpis: ["TOTAL_SPEND", "TOP_SPENDER"],
      },
      isPinned: true,
      lastRunAt: "2026-12-10T10:00:00.000Z",
      lastRunRowCount: 14,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-10T10:00:00.000Z",
    });

    const foreignRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_OTHER_USER}`,
    );
    expect(foreignRes.status).toBe(404);
  });

  it("creates a template via POST and surfaces Postgres P0001 quota violation as 409 DOMAIN_CONFLICT", async () => {
    const createRes = await app.request(
      "http://localhost:3000/api/report-templates",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "  YTD Category Audit  ",
          description: "  Annual rollup  ",
          isPinned: true,
          spec: {
            ...BASE_SPEC,
            timeWindow: "YEAR_TO_DATE",
          },
        }),
      },
    );
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      data: {
        name: string;
        description: string | null;
        isPinned: boolean;
        lastRunAt: string | null;
      };
    };
    expect(createdBody.data.name).toBe("YTD Category Audit");
    expect(createdBody.data.description).toBe("Annual rollup");
    expect(createdBody.data.isPinned).toBe(true);
    expect(createdBody.data.lastRunAt).toBeNull();

    activeDb.quotaLimit = activeDb.report_templates.filter(
      (r) => r.user_id === USER_JORDAN,
    ).length;

    const quotaRes = await app.request(
      "http://localhost:3000/api/report-templates",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Over Quota Report",
          spec: BASE_SPEC,
        }),
      },
    );
    expect(quotaRes.status).toBe(409);
    const quotaBody = (await quotaRes.json()) as { code: string };
    expect(quotaBody.code).toBe("DOMAIN_CONFLICT");
  });

  it("rejects invalid ReportSpec payloads with 400 VALIDATION_ERROR and accepts itemized metrics: [] and 200-char search", async () => {
    const invalidCases: Array<{
      label: string;
      spec: Record<string, unknown>;
    }> = [
      {
        label: "groupBy.length > 3",
        spec: {
          ...BASE_SPEC,
          groupBy: ["group_id", "paid_by", "category", "cycle_slug"],
        },
      },
      {
        label: "duplicate groupBy",
        spec: {
          ...BASE_SPEC,
          groupBy: ["category", "category"],
        },
      },
      {
        label: "duplicate metrics",
        spec: {
          ...BASE_SPEC,
          metrics: ["SUM_AMOUNT", "SUM_AMOUNT"],
        },
      },
      {
        label: "metrics.length > 4",
        spec: {
          ...BASE_SPEC,
          metrics: [
            "SUM_AMOUNT",
            "COUNT",
            "AVG_AMOUNT",
            "MAX_EXPENSE_DATE",
            "COUNT",
          ],
        },
      },
      {
        label: "grouped metrics empty",
        spec: {
          ...BASE_SPEC,
          groupBy: ["category"],
          metrics: [],
        },
      },
      {
        label: "kpis.length > 3",
        spec: {
          ...BASE_SPEC,
          kpis: ["TOTAL_SPEND", "TOP_SPENDER", "LOCK_COVERAGE", "TOTAL_SPEND"],
        },
      },
      {
        label: "duplicate kpis",
        spec: {
          ...BASE_SPEC,
          kpis: ["TOTAL_SPEND", "TOTAL_SPEND"],
        },
      },
      {
        label: "filters.search > 200 chars",
        spec: {
          ...BASE_SPEC,
          filters: { search: "x".repeat(201) },
        },
      },
      {
        label: "week dimension",
        spec: {
          ...BASE_SPEC,
          groupBy: ["week"],
        },
      },
      {
        label: "non-UUID paidByIds",
        spec: {
          ...BASE_SPEC,
          filters: { paidByIds: ["not-a-uuid"] },
        },
      },
      {
        label: "unknown dataset",
        spec: {
          ...BASE_SPEC,
          dataset: "UNKNOWN_TABLE",
        },
      },
      {
        label: "unknown metric",
        spec: {
          ...BASE_SPEC,
          metrics: ["MEDIAN_AMOUNT"],
        },
      },
      {
        label: "unknown timeWindow",
        spec: {
          ...BASE_SPEC,
          timeWindow: "LAST_12_MONTHS",
        },
      },
    ];

    for (const testCase of invalidCases) {
      const res = await app.request(
        "http://localhost:3000/api/report-templates",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: `Invalid ${testCase.label}`,
            spec: testCase.spec,
          }),
        },
      );
      expect(res.status, testCase.label).toBe(400);
      const body = (await res.json()) as { code: string };
      expect(body.code, testCase.label).toBe("VALIDATION_ERROR");
    }

    const itemizedRes = await app.request(
      "http://localhost:3000/api/report-templates",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Itemized Empty Metrics",
          spec: {
            ...BASE_SPEC,
            groupBy: [],
            metrics: [],
            filters: { search: "s".repeat(200) },
          },
        }),
      },
    );
    expect(itemizedRes.status).toBe(201);
  });

  it("updates owned template via PATCH, rejects invalid duplicate spec arrays, and rejects foreign template with 404", async () => {
    const patchRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_UTILITIES}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Utilities 6-Month",
          isPinned: true,
          spec: { ...BASE_SPEC, timeWindow: "TRAILING_6_CYCLES" },
        }),
      },
    );
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as {
      data: {
        id: string;
        name: string;
        isPinned: boolean;
        spec: { timeWindow: string };
      };
    };
    expect(patchBody.data.id).toBe(TPL_UTILITIES);
    expect(patchBody.data.name).toBe("Utilities 6-Month");
    expect(patchBody.data.isPinned).toBe(true);
    expect(patchBody.data.spec.timeWindow).toBe("TRAILING_6_CYCLES");

    const invalidPatch = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_UTILITIES}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spec: { ...BASE_SPEC, groupBy: ["category", "category"] },
        }),
      },
    );
    expect(invalidPatch.status).toBe(400);

    const foreignPatch = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_OTHER_USER}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Hijacked" }),
      },
    );
    expect(foreignPatch.status).toBe(404);
  });

  it("duplicates an owned template with reset pin/run metadata, preserves (Copy) suffix at 120 chars, and enforces 409 quota conflict", async () => {
    const dupRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_FOOD}/duplicate`,
      { method: "POST" },
    );
    expect(dupRes.status).toBe(201);
    const dupBody = (await dupRes.json()) as {
      data: {
        id: string;
        name: string;
        isPinned: boolean;
        lastRunAt: string | null;
        lastRunRowCount: number | null;
      };
    };
    expect(dupBody.data.id).not.toBe(TPL_FOOD);
    expect(dupBody.data.name).toBe("Monthly Food Spend (Copy)");
    expect(dupBody.data.isPinned).toBe(false);
    expect(dupBody.data.lastRunAt).toBeNull();
    expect(dupBody.data.lastRunRowCount).toBeNull();

    const longName = `${"A".repeat(112)} ${"B".repeat(7)}`;
    expect(longName.length).toBe(120);
    activeDb.report_templates[0].name = longName;

    const longDupRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_FOOD}/duplicate`,
      { method: "POST" },
    );
    expect(longDupRes.status).toBe(201);
    const longDupBody = (await longDupRes.json()) as { data: { name: string } };
    expect(longDupBody.data.name.length).toBeLessThanOrEqual(120);
    expect(longDupBody.data.name.endsWith(" (Copy)")).toBe(true);
    expect(longDupBody.data.name).toBe(`${"A".repeat(112)} (Copy)`);

    activeDb.quotaLimit = activeDb.report_templates.filter(
      (r) => r.user_id === USER_JORDAN,
    ).length;

    const quotaDupRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_FOOD}/duplicate`,
      { method: "POST" },
    );
    expect(quotaDupRes.status).toBe(409);
    const quotaDupBody = (await quotaDupRes.json()) as { code: string };
    expect(quotaDupBody.code).toBe("DOMAIN_CONFLICT");

    const foreignDupRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_OTHER_USER}/duplicate`,
      { method: "POST" },
    );
    expect(foreignDupRes.status).toBe(404);
  });

  it("hard-deletes an owned template via DELETE and returns 404 for foreign or already-deleted template", async () => {
    const delRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_UTILITIES}`,
      { method: "DELETE" },
    );
    expect(delRes.status).toBe(200);
    const delBody = (await delRes.json()) as {
      data: { deletedTemplateId: string };
    };
    expect(delBody.data.deletedTemplateId).toBe(TPL_UTILITIES);
    expect(activeDb.report_templates.some((t) => t.id === TPL_UTILITIES)).toBe(
      false,
    );

    const repeatDelRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_UTILITIES}`,
      { method: "DELETE" },
    );
    expect(repeatDelRes.status).toBe(404);

    const foreignDelRes = await app.request(
      `http://localhost:3000/api/report-templates/${TPL_OTHER_USER}`,
      { method: "DELETE" },
    );
    expect(foreignDelRes.status).toBe(404);
  });
});
