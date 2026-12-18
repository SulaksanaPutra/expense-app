import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { remindersService } from "@/services/reminders.service";

const U_ALEX = "11111111-1111-4111-8111-111111111101";
const U_ELENA = "11111111-1111-4111-8111-111111111102";

const GRP_APT4B = "22222222-2222-4222-8222-222222222201";

interface InMemoryReminderRow {
  id: string;
  creditor_id: string;
  debtor_id: string;
  group_id: string;
  channel: "PUSH" | "EMAIL" | "SMS";
  sent_at: string;
}

interface MockDbState {
  currentUserId: string | null;
  reminderLogs: InMemoryReminderRow[];
}

let mockState: MockDbState;

function createMockSupabase(state: MockDbState) {
  return wrapSupabaseClient({
    auth: {
      getUser: async () => {
        if (!state.currentUserId) {
          return { data: { user: null }, error: null };
        }
        return {
          data: {
            user: {
              id: state.currentUserId,
              email: "alex@example.com",
            },
          },
          error: null,
        };
      },
    },
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let orderCol: string | null = null;
      let orderAsc = true;
      let rangeBounds: [number, number] | null = null;

      const getSourceRows = (): Array<Record<string, unknown>> => {
        if (table === "reminder_logs") {
          return state.reminderLogs as unknown as Array<
            Record<string, unknown>
          >;
        }
        return [];
      };

      const executeQuery = () => {
        let rows = getSourceRows().filter((row) =>
          filters.every((fn) => fn(row)),
        );
        if (orderCol) {
          const col = orderCol;
          rows = [...rows].sort((a, b) => {
            const av = String(a[col] ?? "");
            const bv = String(b[col] ?? "");
            return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        const count = rows.length;
        if (rangeBounds) {
          rows = rows.slice(rangeBounds[0], rangeBounds[1] + 1);
        }
        return { rows, count };
      };

      const builder = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((row) => row[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          filters.push((row) => vals.includes(row[col]));
          return builder;
        },
        is(col: string, val: unknown) {
          filters.push((row) => row[col] === val);
          return builder;
        },
        gte(col: string, val: string) {
          filters.push((row) => String(row[col] ?? "") >= val);
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderCol = col;
          orderAsc = opts?.ascending ?? true;
          return builder;
        },
        range(from: number, to: number) {
          rangeBounds = [from, to];
          return builder;
        },
        limit(n: number) {
          rangeBounds = [0, n - 1];
          return builder;
        },
        async maybeSingle() {
          const { rows } = executeQuery();
          return { data: rows[0] ?? null, error: null };
        },
        async single() {
          const { rows } = executeQuery();
          return { data: rows[0] ?? null, error: null };
        },
        then(
          resolve: (val: {
            data: unknown[];
            count: number;
            error: null;
          }) => unknown,
          reject?: (err: unknown) => unknown,
        ) {
          const { rows, count } = executeQuery();
          return Promise.resolve({ data: rows, count, error: null }).then(
            resolve,
            reject,
          );
        },
        insert(
          payload: Record<string, unknown> | Array<Record<string, unknown>>,
        ) {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted: Record<string, unknown>[] = [];
          for (const item of items) {
            const row = {
              id: item.id ?? crypto.randomUUID(),
              ...item,
            };
            if (table === "reminder_logs") {
              state.reminderLogs.push(row as unknown as InMemoryReminderRow);
            }
            inserted.push(row);
          }

          return {
            select() {
              return {
                single: async () => ({
                  data: inserted[0] ?? null,
                  error: null,
                }),
                maybeSingle: async () => ({
                  data: inserted[0] ?? null,
                  error: null,
                }),
                then(
                  resolve: (val: { data: unknown[]; error: null }) => unknown,
                  reject?: (err: unknown) => unknown,
                ) {
                  return Promise.resolve({ data: inserted, error: null }).then(
                    resolve,
                    reject,
                  );
                },
              };
            },
            then(
              resolve: (val: { data: null; error: null }) => unknown,
              reject?: (err: unknown) => unknown,
            ) {
              return Promise.resolve({ data: null, error: null }).then(
                resolve,
                reject,
              );
            },
          };
        },
        delete() {
          return {
            eq() {
              return this;
            },
            select() {
              return {
                single: async () => ({
                  data: state.reminderLogs.shift() ?? null,
                  error: null,
                }),
              };
            },
          };
        },
      };

      return builder;
    },
    rpc: () => ({
      then: (resolve: (v: { data: null; error: null }) => unknown) =>
        Promise.resolve({ data: null, error: null }).then(resolve),
    }),
  });
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createMockSupabase(mockState),
  createWrappedClient: async () => createMockSupabase(mockState),
}));

beforeEach(() => {
  mockState = {
    currentUserId: U_ALEX,
    reminderLogs: [],
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("remindersService (ADR-0011)", () => {
  it("supports remindersService.list and remindersService.create directly", async () => {
    const created = await remindersService.create({
      creditor_id: U_ALEX,
      debtor_id: U_ELENA,
      group_id: GRP_APT4B,
      channel: "PUSH",
    });
    expect(created.group_id).toBe(GRP_APT4B);

    const listRes = await remindersService.list({ groupId: GRP_APT4B });
    expect(listRes.logs).toHaveLength(1);
    expect(listRes.totalCount).toBe(1);
  });
});
