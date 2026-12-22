import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    groupBalancesList: vi.fn(),
    groupBalancesListByUser: vi.fn(),
    groupDebtsList: vi.fn(),
    groupCycleSummariesList: vi.fn(),
    groupMembersList: vi.fn(),
    groupMembersAdd: vi.fn(),
    groupMembersUpdateRole: vi.fn(),
    groupMembersRemove: vi.fn(),
  },
}));

vi.mock("@/controllers/group-balances.controller", () => ({
  groupBalancesController: {
    list: ctrl.groupBalancesList,
    listByUser: ctrl.groupBalancesListByUser,
  },
}));
vi.mock("@/controllers/group-debts.controller", () => ({
  groupDebtsController: { list: ctrl.groupDebtsList },
}));
vi.mock("@/controllers/group-cycle-summaries.controller", () => ({
  groupCycleSummariesController: { list: ctrl.groupCycleSummariesList },
}));
vi.mock("@/controllers/group-members.controller", () => ({
  groupMembersController: {
    list: ctrl.groupMembersList,
    add: ctrl.groupMembersAdd,
    updateRole: ctrl.groupMembersUpdateRole,
    remove: ctrl.groupMembersRemove,
  },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-groups-balances", () => {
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
        path: "/api/groups/g1/balances",
        status: 200,
        mock: ctrl.groupBalancesList,
      },
      {
        method: "GET",
        path: "/api/groups/g1/debts",
        status: 200,
        mock: ctrl.groupDebtsList,
      },
      {
        method: "GET",
        path: "/api/groups/g1/cycle-summaries",
        status: 200,
        mock: ctrl.groupCycleSummariesList,
      },
      {
        method: "GET",
        path: "/api/group-balances",
        status: 200,
        mock: ctrl.groupBalancesListByUser,
      },
      {
        method: "GET",
        path: "/api/group-members",
        status: 200,
        mock: ctrl.groupMembersList,
      },
      {
        method: "POST",
        path: "/api/group-members",
        status: 201,
        mock: ctrl.groupMembersAdd,
      },
      {
        method: "PATCH",
        path: "/api/group-members/u1",
        status: 200,
        mock: ctrl.groupMembersUpdateRole,
      },
      {
        method: "DELETE",
        path: "/api/group-members/u1",
        status: 200,
        mock: ctrl.groupMembersRemove,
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
