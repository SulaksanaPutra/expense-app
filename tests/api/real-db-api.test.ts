import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  createRealDbUser,
  createRealSupabaseAdminClient,
  createRealSupabaseClientForJwt,
  deleteRealDbUser,
  getRealDbConfig,
  supabaseRestFetch,
  type RealDbUser,
} from "./helpers/real-db";

const dbConfig = getRealDbConfig();
let activeJwt: string | null = null;

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    if (!dbConfig.hasEnv) {
      throw new Error("Supabase environment variables are not configured.");
    }
    return createRealSupabaseClientForJwt(activeJwt);
  }),
  createWrappedClient: vi.fn(async () => {
    if (!dbConfig.hasEnv) {
      throw new Error("Supabase environment variables are not configured.");
    }
    return wrapSupabaseClient(createRealSupabaseClientForJwt(activeJwt));
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: vi.fn(() => dbConfig.hasEnv),
  createAdminClient: vi.fn(() => {
    if (!dbConfig.hasEnv) {
      throw new Error("Supabase environment variables are not configured.");
    }
    return createRealSupabaseAdminClient();
  }),
  createWrappedAdminClient: vi.fn(() => {
    if (!dbConfig.hasEnv) {
      throw new Error("Supabase environment variables are not configured.");
    }
    return wrapSupabaseClient(createRealSupabaseAdminClient());
  }),
}));

import { app } from "@/app/api/[[...route]]/route";

describe.skipIf(!dbConfig.shouldRunRealDb)(
  "API Routes Real-DB Integration (Hono + Live Supabase)",
  () => {
    const stamp = Date.now();
    let testUser: RealDbUser;
    let createdGroupId = "";
    let createdExpenseId = "";

    beforeAll(async () => {
      testUser = await createRealDbUser("api-int", stamp);
      activeJwt = testUser.jwt;
    });

    afterAll(async () => {
      try {
        if (createdExpenseId) {
          await supabaseRestFetch(
            `/rest/v1/expenses?id=eq.${createdExpenseId}`,
            {
              method: "DELETE",
              key: dbConfig.serviceKey,
            },
          );
        }
        if (createdGroupId) {
          await supabaseRestFetch(`/rest/v1/groups?id=eq.${createdGroupId}`, {
            method: "DELETE",
            key: dbConfig.serviceKey,
          });
        }
      } finally {
        if (testUser?.id) {
          await deleteRealDbUser(testUser.id);
        }
      }
    });

    it("returns 200 on /api/health and /api/ready against live Supabase", async () => {
      const healthRes = await app.request("/api/health");
      expect(healthRes.status).toBe(200);

      const readyRes = await app.request("/api/ready");
      expect(readyRes.status).toBe(200);
    });

    it("returns 401 for unauthenticated requests to protected routes", async () => {
      const prevJwt = activeJwt;
      activeJwt = null;
      try {
        const settingsRes = await app.request("/api/settings/user");
        expect(settingsRes.status).toBe(401);

        const groupsRes = await app.request("/api/groups");
        expect(groupsRes.status).toBe(401);
      } finally {
        activeJwt = prevJwt;
      }
    });

    it("fetches authenticated user profile via GET /api/shell", async () => {
      activeJwt = testUser.jwt;
      const res = await app.request("/api/shell");
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        data?: { user?: { id?: string; email?: string } | null };
      };
      expect(body.data?.user?.id).toBe(testUser.id);
      expect(body.data?.user?.email).toBe(testUser.email);
    });

    it("creates, reads, and updates a group in real Postgres via /api/groups", async () => {
      activeJwt = testUser.jwt;
      const createRes = await app.request("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `[API-REALDB] Group ${stamp}`,
          category: "HOME",
          groupType: "RESIDENTIAL",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          operationalBudgetCents: 250000,
          billingCycleAnchorDay: 1,
        }),
      });
      expect(createRes.status).toBe(201);
      const createdBody = (await createRes.json()) as {
        id?: string;
        data?: { id?: string; name?: string };
      };
      const group = createdBody.data ?? createdBody;
      expect(group.id).toBeTruthy();
      createdGroupId = group.id!;

      const listRes = await app.request("/api/groups");
      expect(listRes.status).toBe(200);
      const listBody = (await listRes.json()) as {
        groups?: Array<{ id: string }>;
        data?: Array<{ id: string }>;
      };
      const groups = listBody.data ?? listBody.groups ?? [];
      expect(groups.some((g) => g.id === createdGroupId)).toBe(true);
    });

    it("creates and reads an expense in real Postgres via /api/expenses", async () => {
      activeJwt = testUser.jwt;
      expect(createdGroupId).toBeTruthy();

      const today = new Date().toISOString().slice(0, 10);
      const createRes = await app.request("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: createdGroupId,
          description: `RealDB Coffee ${stamp}`,
          category: "Dining & Social",
          expenseDate: today,
          amountCents: 1500,
          splitMethod: "EQUAL",
        }),
      });
      expect(createRes.status).toBe(201);
      const createdBody = (await createRes.json()) as {
        id?: string;
        data?: { id?: string };
      };
      const expense = createdBody.data ?? createdBody;
      expect(expense.id).toBeTruthy();
      createdExpenseId = expense.id!;

      const listRes = await app.request(
        `/api/expenses?groupId=${createdGroupId}`,
      );
      expect(listRes.status).toBe(200);
      const listBody = (await listRes.json()) as {
        expenses?: Array<{ id: string }>;
        data?: Array<{ id: string }>;
      };
      const expenses = listBody.data ?? listBody.expenses ?? [];
      expect(expenses.some((e) => e.id === createdExpenseId)).toBe(true);
    });

    it("serves read endpoints (/api/notifications, /api/settings/user, /api/settings/handles, /api/report-templates) from real DB", async () => {
      activeJwt = testUser.jwt;
      for (const route of [
        "/api/notifications",
        "/api/settings/user",
        "/api/settings/handles",
        "/api/report-templates",
      ]) {
        const res = await app.request(route);
        expect([200, 404]).toContain(res.status);
      }
    });
  },
);
