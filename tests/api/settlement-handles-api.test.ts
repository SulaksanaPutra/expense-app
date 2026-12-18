import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettlementHandleProvider } from "@/types";

const getUserMock = vi.fn();

const SH_VENMO = "11111111-1111-4111-8111-111111111101";
const SH_ZELLE = "11111111-1111-4111-8111-111111111102";
const SH_OTHER_USER = "11111111-1111-4111-8111-111111111103";

interface InMemoryHandleRow {
  id: string;
  user_id: string;
  provider: SettlementHandleProvider;
  handle: string;
  display_note: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

interface InMemoryDb {
  settlement_handles: InMemoryHandleRow[];
}

let activeDb: InMemoryDb;
let idCounter = 10;

function createInMemorySupabase(db: InMemoryDb) {
  type Filter = {
    col: string;
    val: unknown;
    op: "eq" | "neq";
  };

  function filterRows<T extends object>(rows: T[], filters: Filter[]): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const value = (row as Record<string, unknown>)[f.col];
        if (f.op === "neq") return value !== f.val;
        return value === f.val;
      }),
    );
  }

  return {
    auth: {
      getUser: getUserMock,
    },
    async rpc(
      fn: string,
      args: {
        p_user_id?: string;
        p_handle_id?: string;
        p_provider?: SettlementHandleProvider | null;
        p_handle?: string | null;
        p_display_note?: string | null;
        p_clear_display_note?: boolean;
        p_is_default?: boolean | null;
      },
    ) {
      if (fn === "set_default_settlement_handle") {
        const target = db.settlement_handles.find(
          (r) => r.id === args.p_handle_id && r.user_id === args.p_user_id,
        );
        if (!target)
          return {
            data: null,
            error: { code: "PGRST116", message: "No rows" },
          };
        for (const r of db.settlement_handles) {
          if (r.user_id === args.p_user_id) {
            r.is_default = r.id === target.id;
          }
        }
        return { data: { handle_id: target.id }, error: null };
      }

      if (fn === "create_settlement_handle_atomic") {
        if (args.p_is_default) {
          for (const r of db.settlement_handles) {
            if (r.user_id === args.p_user_id) {
              r.is_default = false;
            }
          }
        }
        idCounter += 1;
        const now = new Date(
          Date.UTC(2026, 10, 28, 12, 0, idCounter),
        ).toISOString();
        const created: InMemoryHandleRow = {
          id: `11111111-1111-4111-8111-1111111111${String(idCounter).padStart(2, "0")}`,
          user_id: args.p_user_id ?? "",
          provider: args.p_provider ?? "CUSTOM",
          handle: args.p_handle ?? "",
          display_note: args.p_display_note ?? null,
          is_default: Boolean(args.p_is_default),
          created_at: now,
          updated_at: now,
        };
        db.settlement_handles.push(created);
        return { data: { ...created }, error: null };
      }

      if (fn === "update_settlement_handle_atomic") {
        const target = db.settlement_handles.find(
          (r) => r.id === args.p_handle_id && r.user_id === args.p_user_id,
        );
        if (!target) {
          return {
            data: null,
            error: { code: "PGRST116", message: "No rows" },
          };
        }
        if (args.p_provider != null) {
          target.provider = args.p_provider;
        }
        if (args.p_handle != null) {
          target.handle = args.p_handle;
        }
        if (args.p_clear_display_note) {
          target.display_note = null;
        } else if (args.p_display_note != null) {
          target.display_note = args.p_display_note;
        }
        if (args.p_is_default === true) {
          for (const r of db.settlement_handles) {
            if (r.user_id === args.p_user_id) {
              r.is_default = r.id === target.id;
            }
          }
        } else if (args.p_is_default === false) {
          target.is_default = false;
        }
        target.updated_at = new Date().toISOString();
        return { data: { ...target }, error: null };
      }

      return {
        data: null,
        error: { code: "PGRST202", message: `Unknown rpc ${fn}` },
      };
    },
    from(table: keyof InMemoryDb) {
      const rows = db[table];
      return {
        select() {
          const filters: Filter[] = [];
          const builder = {
            eq(col: string, val: unknown) {
              filters.push({ col, val, op: "eq" });
              return builder;
            },
            neq(col: string, val: unknown) {
              filters.push({ col, val, op: "neq" });
              return builder;
            },
            order() {
              return builder;
            },
            async maybeSingle() {
              const matched = filterRows(rows, filters);
              return { data: matched[0] ?? null, error: null };
            },
            async single() {
              const matched = filterRows(rows, filters);
              if (!matched[0])
                return {
                  data: null,
                  error: { code: "PGRST116", message: "No rows" },
                };
              return { data: matched[0], error: null };
            },
            then<TResult1 = { data: InMemoryHandleRow[]; error: null }>(
              onfulfilled?:
                | ((value: {
                    data: InMemoryHandleRow[];
                    error: null;
                  }) => TResult1 | PromiseLike<TResult1>)
                | null,
            ) {
              const matched = filterRows(rows, filters);
              return Promise.resolve({ data: matched, error: null }).then(
                onfulfilled,
              );
            },
          };
          return builder;
        },
        insert(payload: {
          user_id: string;
          provider: SettlementHandleProvider;
          handle: string;
          display_note: string | null;
          is_default: boolean;
        }) {
          idCounter += 1;
          const now = new Date(
            Date.UTC(2026, 10, 28, 12, 0, idCounter),
          ).toISOString();
          const created: InMemoryHandleRow = {
            id: `11111111-1111-4111-8111-1111111111${String(idCounter).padStart(2, "0")}`,
            user_id: payload.user_id,
            provider: payload.provider,
            handle: payload.handle,
            display_note: payload.display_note,
            is_default: payload.is_default,
            created_at: now,
            updated_at: now,
          };
          rows.push(created);
          return {
            select() {
              return {
                async maybeSingle() {
                  return { data: created, error: null };
                },
                async single() {
                  return { data: created, error: null };
                },
              };
            },
          };
        },
        update(patch: Partial<InMemoryHandleRow>) {
          const filters: Filter[] = [];
          const applyUpdate = () => {
            const matched = filterRows(rows, filters);
            for (const row of matched) {
              Object.assign(row, patch, {
                updated_at: new Date().toISOString(),
              });
            }
            return matched;
          };
          const builder = {
            eq(col: string, val: unknown) {
              filters.push({ col, val, op: "eq" });
              return builder;
            },
            neq(col: string, val: unknown) {
              filters.push({ col, val, op: "neq" });
              return builder;
            },
            select() {
              return {
                async maybeSingle() {
                  const matched = applyUpdate();
                  return { data: matched[0] ?? null, error: null };
                },
                async single() {
                  const matched = applyUpdate();
                  if (!matched[0])
                    return {
                      data: null,
                      error: { code: "PGRST116", message: "No rows" },
                    };
                  return { data: matched[0], error: null };
                },
              };
            },
            then<TResult1 = { data: InMemoryHandleRow[]; error: null }>(
              onfulfilled?:
                | ((value: {
                    data: InMemoryHandleRow[];
                    error: null;
                  }) => TResult1 | PromiseLike<TResult1>)
                | null,
            ) {
              const matched = applyUpdate();
              return Promise.resolve({ data: matched, error: null }).then(
                onfulfilled,
              );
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
                  if (!matched[0])
                    return {
                      data: null,
                      error: { code: "PGRST116", message: "No rows" },
                    };
                  return { data: matched[0], error: null };
                },
                async maybeSingle() {
                  const matched = applyDelete();
                  return { data: matched[0] ?? null, error: null };
                },
              };
            },
            then<TResult1 = { data: InMemoryHandleRow[]; error: null }>(
              onfulfilled?:
                | ((value: {
                    data: InMemoryHandleRow[];
                    error: null;
                  }) => TResult1 | PromiseLike<TResult1>)
                | null,
            ) {
              const matched = applyDelete();
              return Promise.resolve({ data: matched, error: null }).then(
                onfulfilled,
              );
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

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: () => false,
  createAdminClient: () => createInMemorySupabase(activeDb),
  createWrappedAdminClient: () =>
    wrapSupabaseClient(createInMemorySupabase(activeDb) as never),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Settlement Handles CRUD API & Single-Default Invariant", () => {
  beforeEach(() => {
    idCounter = 10;
    activeDb = {
      settlement_handles: [
        {
          id: SH_VENMO,
          user_id: "u-jordan",
          provider: "VENMO",
          handle: "@jordan-davis",
          display_note: "Personal Venmo",
          is_default: true,
          created_at: "2026-11-01T10:00:00.000Z",
          updated_at: "2026-11-01T10:00:00.000Z",
        },
        {
          id: SH_ZELLE,
          user_id: "u-jordan",
          provider: "ZELLE",
          handle: "+1 (415) 890-3412",
          display_note: null,
          is_default: false,
          created_at: "2026-11-02T10:00:00.000Z",
          updated_at: "2026-11-02T10:00:00.000Z",
        },
        {
          id: SH_OTHER_USER,
          user_id: "u-elena",
          provider: "VENMO",
          handle: "@elena-r",
          display_note: "Elena Venmo",
          is_default: true,
          created_at: "2026-11-01T10:00:00.000Z",
          updated_at: "2026-11-01T10:00:00.000Z",
        },
      ],
    };

    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "u-jordan",
          email: "jordan.davis@fastmail.com",
        },
      },
      error: null,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests with 401", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    const res = await app.request("http://localhost:3000/api/settings/handles");
    expect(res.status).toBe(401);
  });

  it("lists only the authenticated user's handles with the default handle first", async () => {
    const res = await app.request("http://localhost:3000/api/settings/handles");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Array<{ id: string; provider: string; isDefault: boolean }>;
    };
    expect(body.data).toHaveLength(2);
    expect(body.data[0]).toMatchObject({
      id: SH_VENMO,
      provider: "VENMO",
      isDefault: true,
    });
    expect(body.data[1]).toMatchObject({
      id: SH_ZELLE,
      provider: "ZELLE",
      isDefault: false,
    });
  });

  it("creates a Cash App handle with isDefault=true and atomically clears prior default for that user only", async () => {
    const res = await app.request(
      "http://localhost:3000/api/settings/handles",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "CASH_APP",
          handle: "  $jordandavis  ",
          displayNote: "  Main Cash App  ",
          isDefault: true,
        }),
      },
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      data: {
        id: string;
        provider: string;
        handle: string;
        displayNote: string | null;
        isDefault: boolean;
      };
      meta: {
        handles: Array<{ id: string; isDefault: boolean }>;
      };
    };

    expect(body.data).toMatchObject({
      provider: "CASH_APP",
      handle: "$jordandavis",
      displayNote: "Main Cash App",
      isDefault: true,
    });

    const jordanDefaults = activeDb.settlement_handles.filter(
      (h) => h.user_id === "u-jordan" && h.is_default,
    );
    expect(jordanDefaults).toHaveLength(1);
    expect(jordanDefaults[0]?.id).toBe(body.data.id);

    const elenaHandle = activeDb.settlement_handles.find(
      (h) => h.id === SH_OTHER_USER,
    );
    expect(elenaHandle?.is_default).toBe(true);
  });

  it("validates provider, handle, and isDefault on POST", async () => {
    const badProvider = await app.request(
      "http://localhost:3000/api/settings/handles",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "UNKNOWN_RAIL", handle: "@jordan" }),
      },
    );
    expect(badProvider.status).toBe(400);

    const emptyHandle = await app.request(
      "http://localhost:3000/api/settings/handles",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "VENMO", handle: "   " }),
      },
    );
    expect(emptyHandle.status).toBe(400);

    const badDefaultFlag = await app.request(
      "http://localhost:3000/api/settings/handles",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "ZELLE",
          handle: "+1 (415) 555-0199",
          isDefault: "yes",
        }),
      },
    );
    expect(badDefaultFlag.status).toBe(400);
  });

  it("updates a handle and atomically switches default via PATCH", async () => {
    const res = await app.request(
      `http://localhost:3000/api/settings/handles/${SH_ZELLE}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle: "jordan@fastmail.com",
          displayNote: "Chase Zelle",
          isDefault: true,
        }),
      },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        id: string;
        handle: string;
        displayNote: string | null;
        isDefault: boolean;
      };
      meta: {
        handles: Array<{ id: string; isDefault: boolean }>;
      };
    };

    expect(body.data).toMatchObject({
      id: SH_ZELLE,
      handle: "jordan@fastmail.com",
      displayNote: "Chase Zelle",
      isDefault: true,
    });

    const venmoRow = activeDb.settlement_handles.find((h) => h.id === SH_VENMO);
    const zelleRow = activeDb.settlement_handles.find((h) => h.id === SH_ZELLE);
    expect(venmoRow?.is_default).toBe(false);
    expect(zelleRow?.is_default).toBe(true);
    expect(body.data.id).toBe(SH_ZELLE);
    expect(body.data.isDefault).toBe(true);
  });

  it("returns 404 when patching or deleting another user's handle", async () => {
    const patchRes = await app.request(
      `http://localhost:3000/api/settings/handles/${SH_OTHER_USER}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDefault: true }),
      },
    );
    expect(patchRes.status).toBe(404);

    const deleteRes = await app.request(
      `http://localhost:3000/api/settings/handles/${SH_OTHER_USER}`,
      { method: "DELETE" },
    );
    expect(deleteRes.status).toBe(404);
  });

  it("deletes an owned handle via DELETE and returns remaining handles", async () => {
    const res = await app.request(
      `http://localhost:3000/api/settings/handles/${SH_ZELLE}`,
      { method: "DELETE" },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        deletedHandleId: string;
        handles: Array<{ id: string }>;
      };
    };
    expect(body.data.deletedHandleId).toBe(SH_ZELLE);
    expect(
      activeDb.settlement_handles
        .filter((h) => h.user_id === "u-jordan")
        .map((h) => h.id),
    ).toEqual([SH_VENMO]);
  });
});
