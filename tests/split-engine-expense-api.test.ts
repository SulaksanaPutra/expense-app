import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeEqualSplit,
  computeExactSplit,
  computePercentageSplit,
  computeSharesSplit,
  convertForeignAmountToBaseMinorUnits,
  validateSplitBreakdown,
} from "@/services/engines/split-engine";

const getUserMock = vi.fn();

const GRP_APT4B = "11111111-1111-4111-8111-111111111101";

interface InMemoryDb {
  users: Array<{
    id: string;
    email: string;
    full_name: string;
  }>;
  groups: Array<{
    id: string;
    name: string;
    slug: string;
    group_type: "RESIDENTIAL" | "TRIP" | "RECURRING";
    status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
    base_currency: string;
    default_split_mode: "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM" | "CUSTOM_RATIOS";
    allow_any_member_add_expense: boolean;
    require_receipt_over_100: boolean;
  }>;
  group_members: Array<{
    group_id: string;
    user_id: string;
    role: "ADMIN" | "MEMBER";
    status: "ACTIVE" | "FORMER_MEMBER";
    share_percentage: number;
    share_units: number;
    joined_at: string;
  }>;
  expenses: Array<Record<string, unknown>>;
}

function createInMemorySupabase(db: InMemoryDb) {
  type Filter = { col: string; val: unknown; op: "eq" | "neq" | "in" | "is" };

  function filterRows<T extends object>(rows: T[], filters: Filter[]): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const value = (row as Record<string, unknown>)[f.col];
        if (f.op === "neq") return value !== f.val;
        if (f.op === "in" && Array.isArray(f.val)) {
          return f.val.includes(value);
        }
        return value === f.val;
      }),
    );
  }

  function makeTable<T extends object>(rows: T[], prefix: string) {
    return {
      select: () => {
        const filters: Filter[] = [];
        let orderCol: string | null = null;
        let orderAsc = true;

        const run = async () => {
          let result = filterRows(rows, filters).map((r) => ({ ...r }));
          if (orderCol) {
            const col = orderCol;
            result = result.sort((a, b) => {
              const av = String((a as Record<string, unknown>)[col] ?? "");
              const bv = String((b as Record<string, unknown>)[col] ?? "");
              return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
            });
          }
          return { data: result, error: null };
        };

        const builder = {
          eq: (col: string, val: unknown) => {
            filters.push({ col, val, op: "eq" });
            return builder;
          },
          neq: (col: string, val: unknown) => {
            filters.push({ col, val, op: "neq" });
            return builder;
          },
          in: (col: string, val: unknown[]) => {
            filters.push({ col, val, op: "in" });
            return builder;
          },
          is: (col: string, val: unknown) => {
            filters.push({ col, val, op: "is" });
            return builder;
          },
          order: (col: string, opts?: { ascending?: boolean }) => {
            orderCol = col;
            orderAsc = opts?.ascending ?? true;
            return builder;
          },
          limit: () => builder,
          maybeSingle: async () => {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          single: async () => {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
            run().then(onFulfilled),
        };
        return builder;
      },
      insert: (row: Partial<T>) => {
        const stored = {
          id: `${prefix}-${rows.length + 1}`,
          ...row,
        } as T;
        rows.push(stored);
        return {
          select: () => ({
            maybeSingle: async () => ({ data: { ...stored }, error: null }),
            single: async () => ({ data: { ...stored }, error: null }),
          }),
          then: (onFulfilled: (val: { error: null }) => unknown) =>
            Promise.resolve({ error: null }).then(onFulfilled),
        };
      },
      update: (patch: Partial<T>) => {
        const filters: Filter[] = [];
        const apply = async () => {
          const matched = filterRows(rows, filters);
          for (const item of matched) {
            Object.assign(item, patch);
          }
          return { data: matched[0] ? { ...matched[0] } : null, error: null };
        };
        const builder = {
          eq: (col: string, val: unknown) => {
            filters.push({ col, val, op: "eq" });
            return builder;
          },
          is: (col: string, val: unknown) => {
            filters.push({ col, val, op: "is" });
            return builder;
          },
          select: () => ({
            maybeSingle: () => apply(),
            single: () => apply(),
          }),
          then: (onFulfilled: (val: { error: null }) => unknown) =>
            apply().then(() => onFulfilled({ error: null })),
        };
        return builder;
      },
    };
  }

  return {
    auth: { getUser: getUserMock },
    storage: {
      from: () => ({
        upload: async () => ({ data: { path: "mock/receipt.png" }, error: null }),
        remove: async () => ({ data: [], error: null }),
        createSignedUrl: async (storagePath: string) => ({
          data: { signedUrl: `https://storage.example.test/${storagePath}?token=signed` },
          error: null,
        }),
      }),
    },
    from: (table: keyof InMemoryDb) => {
      switch (table) {
        case "users":
          return makeTable(db.users, "usr");
        case "groups":
          return makeTable(db.groups, "grp");
        case "group_members":
          return makeTable(db.group_members, "gm");
        case "expenses":
          return makeTable(db.expenses, "exp");
        default:
          return makeTable([], "other");
      }
    },
  };
}

let activeDb: InMemoryDb;

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => createInMemorySupabase(activeDb)),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("BIGINT Minor-Unit Split Engine", () => {
  it("splits $100.00 (10000 cents) 3 ways assigning 3334 to payer and 3333 to non-payers", () => {
    const breakdown = computeEqualSplit({
      amountCents: 10000,
      paidBy: "u-elena",
      participantIds: ["u-alex", "u-elena", "u-marcus"],
    });

    expect(breakdown).toEqual([
      { user_id: "u-alex", share_cents: 3333, percentage: 33.33 },
      { user_id: "u-elena", share_cents: 3334, percentage: 33.34 },
      { user_id: "u-marcus", share_cents: 3333, percentage: 33.33 },
    ]);
    expect(breakdown.reduce((s, b) => s + b.share_cents, 0)).toBe(10000);
  });

  it("computes percentage, shares, exact, and FX conversion deterministically", () => {
    const pctRes = computePercentageSplit({
      amountCents: 101,
      paidBy: "u-elena",
      participants: [
        { userId: "u-alex", percentage: 50 },
        { userId: "u-elena", percentage: 50 },
      ],
    });
    expect(pctRes.ok).toBe(true);

    const sharesRes = computeSharesSplit({
      amountCents: 1000,
      paidBy: "u-alex",
      participants: [
        { userId: "u-alex", shares: 1 },
        { userId: "u-elena", shares: 2 },
      ],
    });
    expect(sharesRes.ok).toBe(true);

    const exactRes = computeExactSplit({
      amountCents: 500,
      participants: [
        { userId: "u-alex", shareCents: 300 },
        { userId: "u-elena", shareCents: 200 },
      ],
    });
    expect(exactRes.ok).toBe(true);

    const fxConverted = convertForeignAmountToBaseMinorUnits({
      originalAmountCents: 1000,
      originalCurrency: "EUR",
      exchangeRate: 1.1,
      baseCurrency: "USD",
    });
    expect(fxConverted).toBe(1100);

    const validated = validateSplitBreakdown({
      amountCents: 1000,
      splitMethod: "EQUAL",
      activeMemberIds: ["u-alex", "u-elena"],
      splitBreakdown: [
        { user_id: "u-alex", share_cents: 500 },
        { user_id: "u-elena", share_cents: 500 },
      ],
    });
    expect(validated.ok).toBe(true);
  });
});

describe("Expense Policy Enforcement, FX & Receipt APIs", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    getUserMock.mockReset();

    activeDb = {
      users: [
        { id: "u-alex", email: "alex@example.com", full_name: "Alex Rivera" },
        { id: "u-elena", email: "elena@example.com", full_name: "Elena Rostova" },
        { id: "u-marcus", email: "marcus@example.com", full_name: "Marcus Vance" },
      ],
      groups: [
        {
          id: GRP_APT4B,
          name: "Apt 4B",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          allow_any_member_add_expense: false,
          require_receipt_over_100: false,
        },
      ],
      group_members: [
        { group_id: GRP_APT4B, user_id: "u-alex", role: "ADMIN", status: "ACTIVE", share_percentage: 33.34, share_units: 1, joined_at: "2026-10-01T00:00:00Z" },
        { group_id: GRP_APT4B, user_id: "u-elena", role: "MEMBER", status: "ACTIVE", share_percentage: 33.33, share_units: 1, joined_at: "2026-10-02T00:00:00Z" },
        { group_id: GRP_APT4B, user_id: "u-marcus", role: "MEMBER", status: "ACTIVE", share_percentage: 33.33, share_units: 1, joined_at: "2026-10-03T00:00:00Z" },
      ],
      expenses: [],
    };
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnonKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnonKey;
  });

  it("enforces allow_any_member_add_expense: 403 for MEMBER when false, 201 for ADMIN", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u-elena", email: "elena@example.com" } },
      error: null,
    });
    const memberRes = await app.request("http://localhost:3000/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GRP_APT4B,
        paidBy: "u-elena",
        description: "Member Expense",
        category: "Groceries",
        amountCents: 3000,
        splitMethod: "EQUAL",
      }),
    });
    expect(memberRes.status).toBe(403);

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });
    const adminRes = await app.request("http://localhost:3000/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GRP_APT4B,
        paidBy: "u-alex",
        description: "Admin Expense",
        category: "Groceries",
        amountCents: 3000,
        splitMethod: "EQUAL",
      }),
    });
    expect(adminRes.status).toBe(201);
  });

  it("enforces Group.require_receipt_over_100: 400 when > 10000 cents without receipt, 201 at <= 10000 or with receipt", async () => {
    activeDb.groups[0].require_receipt_over_100 = true;

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });

    const atThresholdRes = await app.request(
      "http://localhost:3000/api/expenses",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          paidBy: "u-alex",
          description: "Exactly 100",
          category: "Groceries",
          amountCents: 10000,
          splitMethod: "EQUAL",
        }),
      },
    );
    expect(atThresholdRes.status).toBe(201);

    const missingReceiptRes = await app.request(
      "http://localhost:3000/api/expenses",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          paidBy: "u-alex",
          description: "Over 100 No Receipt",
          category: "Groceries",
          amountCents: 10001,
          splitMethod: "EQUAL",
        }),
      },
    );
    expect(missingReceiptRes.status).toBe(400);
    expect(((await missingReceiptRes.json()) as { code: string }).code).toBe(
      "RECEIPT_REQUIRED",
    );

    const withReceiptRes = await app.request(
      "http://localhost:3000/api/expenses",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          paidBy: "u-alex",
          description: "Over 100 With Receipt",
          category: "Groceries",
          amountCents: 15000,
          splitMethod: "EQUAL",
          receiptUrl: "receipts://u-alex/grp-apt4b/1700000000-receipt.png",
        }),
      },
    );
    expect(withReceiptRes.status).toBe(201);
    expect(
      ((await withReceiptRes.json()) as { data: { receiptUrl: string } }).data
        .receiptUrl,
    ).toBe("receipts://u-alex/grp-apt4b/1700000000-receipt.png");
  });

  it("rejects SUM(splitBreakdown) != amountCents and invalid description", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });

    const mismatchRes = await app.request(
      "http://localhost:3000/api/expenses",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          paidBy: "u-alex",
          description: "Bad Split",
          category: "General",
          amountCents: 10000,
          splitMethod: "EXACT",
          splitBreakdown: [
            { userId: "u-alex", shareCents: 3333 },
            { userId: "u-elena", shareCents: 3333 },
            { userId: "u-marcus", shareCents: 3333 },
          ],
        }),
      },
    );
    expect(mismatchRes.status).toBe(400);
    expect(((await mismatchRes.json()) as { code: string }).code).toBe(
      "SPLIT_SUM_MISMATCH",
    );

    const emptyDescRes = await app.request(
      "http://localhost:3000/api/expenses",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: GRP_APT4B,
          paidBy: "u-alex",
          description: "   ",
          category: "General",
          amountCents: 3000,
          splitMethod: "EQUAL",
        }),
      },
    );
    expect(emptyDescRes.status).toBe(400);
  });

  it("returns FX spot rate for currency pairs and rejects invalid currency codes", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });

    const sameRes = await app.request(
      "http://localhost:3000/api/fx?from=USD&to=USD",
    );
    expect(sameRes.status).toBe(200);
    const sameJson = (await sameRes.json()) as {
      data: { rate: number; source: string };
    };
    expect(sameJson.data.rate).toBe(1);
    expect(sameJson.data.source).toBe("API");

    const badRes = await app.request(
      "http://localhost:3000/api/fx?from=US&to=USD",
    );
    expect(badRes.status).toBe(400);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ amount: 1, base: "EUR", rates: { USD: 1.0925 } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    const liveRes = await app.request(
      "http://localhost:3000/api/fx?from=EUR&to=USD",
    );
    expect(liveRes.status).toBe(200);
    const liveJson = (await liveRes.json()) as {
      data: { rate: number; source: string };
    };
    expect(liveJson.data.rate).toBe(1.0925);
    expect(liveJson.data.source).toBe("API");
    fetchSpy.mockRestore();
  });

  it("uploads receipts and authorizes signed downloads by group membership", async () => {
    const sharedGroupUuid = "11111111-1111-4111-8111-111111111112";
    const privateGroupUuid = "22222222-2222-4222-8222-222222222222";
    activeDb.groups.push(
      {
        id: sharedGroupUuid,
        name: "Shared Apt",
        slug: "shared-apt",
        group_type: "RESIDENTIAL",
        status: "ACTIVE",
        base_currency: "USD",
        default_split_mode: "EQUAL",
        allow_any_member_add_expense: true,
        require_receipt_over_100: false,
      },
      {
        id: privateGroupUuid,
        name: "Tokyo Trip",
        slug: "tokyo-trip",
        group_type: "TRIP",
        status: "ACTIVE",
        base_currency: "USD",
        default_split_mode: "EQUAL",
        allow_any_member_add_expense: true,
        require_receipt_over_100: false,
      },
    );
    activeDb.group_members.push(
      { group_id: sharedGroupUuid, user_id: "u-alex", role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 1, joined_at: "2026-10-04T00:00:00.000Z" },
      { group_id: sharedGroupUuid, user_id: "u-elena", role: "MEMBER", status: "ACTIVE", share_percentage: 50, share_units: 1, joined_at: "2026-10-04T00:00:00.000Z" },
      { group_id: privateGroupUuid, user_id: "u-alex", role: "ADMIN", status: "ACTIVE", share_percentage: 100, share_units: 1, joined_at: "2026-10-04T00:00:00.000Z" },
    );

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });
    const pngBytes = new Uint8Array(1200);
    pngBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const fd1 = new FormData();
    fd1.append("file", new File([pngBytes], "groceries.png", { type: "image/png" }));
    fd1.append("groupId", sharedGroupUuid);
    const res1 = await app.request("http://localhost:3000/api/receipts", {
      method: "POST",
      body: fd1,
    });
    expect(res1.status).toBe(201);
    const json1 = (await res1.json()) as {
      data: { sizeBytes: number; receiptUrl: string };
    };
    expect(json1.data.sizeBytes).toBe(1200);
    expect(json1.data.receiptUrl).toMatch(
      new RegExp(`^receipts://u-alex/${sharedGroupUuid}/`),
    );

    const pdfBytes = new Uint8Array(800);
    pdfBytes.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    const fd2 = new FormData();
    fd2.append("file", new File([pdfBytes], "train.pdf", { type: "application/pdf" }));
    fd2.append("groupId", privateGroupUuid);
    const res2 = await app.request("http://localhost:3000/api/receipts", {
      method: "POST",
      body: fd2,
    });
    expect(res2.status).toBe(201);
    const json2 = (await res2.json()) as { data: { receiptUrl: string } };

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-elena", email: "elena@example.com" } },
      error: null,
    });
    const allowedGet = await app.request(
      `http://localhost:3000/api/receipts?format=json&path=${encodeURIComponent(json1.data.receiptUrl)}`,
    );
    expect(allowedGet.status).toBe(200);
    expect(
      ((await allowedGet.json()) as { data: { signedUrl: string } }).data.signedUrl,
    ).toContain("token=signed");

    const forbiddenGet = await app.request(
      `http://localhost:3000/api/receipts?format=json&path=${encodeURIComponent(json2.data.receiptUrl)}`,
    );
    expect(forbiddenGet.status).toBe(403);

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });
    const fdSpoof = new FormData();
    fdSpoof.append("file", new File(["<html>evil</html>"], "evil.png", { type: "image/png" }));
    fdSpoof.append("groupId", sharedGroupUuid);
    const spoofRes = await app.request("http://localhost:3000/api/receipts", {
      method: "POST",
      body: fdSpoof,
    });
    expect(spoofRes.status).toBe(400);
  });
});
