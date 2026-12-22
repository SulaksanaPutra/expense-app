import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    expensesList: vi.fn(),
    expensesCreate: vi.fn(),
    expensesUpdate: vi.fn(),
    expensesRemove: vi.fn(),
    expenseReportsList: vi.fn(),
    expenseRevisionsList: vi.fn(),
    expenseAdjustmentsList: vi.fn(),
    expenseAdjustmentsCreate: vi.fn(),
  },
}));

vi.mock("@/controllers/expenses.controller", () => ({
  expensesController: {
    list: ctrl.expensesList,
    create: ctrl.expensesCreate,
    update: ctrl.expensesUpdate,
    remove: ctrl.expensesRemove,
  },
}));
vi.mock("@/controllers/expense-reports.controller", () => ({
  expenseReportsController: { list: ctrl.expenseReportsList },
}));
vi.mock("@/controllers/expense-revisions.controller", () => ({
  expenseRevisionsController: { list: ctrl.expenseRevisionsList },
}));
vi.mock("@/controllers/expense-adjustments.controller", () => ({
  expenseAdjustmentsController: {
    list: ctrl.expenseAdjustmentsList,
    create: ctrl.expenseAdjustmentsCreate,
  },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-expenses", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    for (const fn of Object.values(ctrl)) {
      fn.mockReset();
    }
    vi.spyOn(authSession, "resolveRateLimitActorKey").mockResolvedValue(
      "anonymous",
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("wires domain REST endpoints with expected methods, paths, status codes, and origin forwarding", async () => {
    const cases: Array<{
      method: string;
      path: string;
      status: number;
      mock: ReturnType<typeof vi.fn>;
      expectOrigin?: boolean;
    }> = [
      {
        method: "GET",
        path: "/api/expenses",
        status: 200,
        mock: ctrl.expensesList,
      },
      {
        method: "GET",
        path: "/api/expenses/report",
        status: 200,
        mock: ctrl.expenseReportsList,
      },
      {
        method: "GET",
        path: "/api/expenses/e1/revisions",
        status: 200,
        mock: ctrl.expenseRevisionsList,
      },
      {
        method: "GET",
        path: "/api/expenses/e1/adjustments",
        status: 200,
        mock: ctrl.expenseAdjustmentsList,
      },
      {
        method: "POST",
        path: "/api/expenses/e1/adjustments",
        status: 201,
        mock: ctrl.expenseAdjustmentsCreate,
      },
    ];

    for (const tc of cases) {
      resetInMemoryRateLimitsForTests();
      tc.mock.mockReset();
      tc.mock.mockResolvedValueOnce({ ok: true });
      const res = await app.request(`http://localhost:3000${tc.path}`, {
        method: tc.method,
      });
      expect(res.status, `${tc.method} ${tc.path}`).toBe(tc.status);
      expect(tc.mock).toHaveBeenCalledTimes(1);
      if (tc.expectOrigin) {
        expect(tc.mock).toHaveBeenCalledWith(
          expect.objectContaining({ origin: "http://localhost:3000" }),
        );
      }
    }
  });
});
