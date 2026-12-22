import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    settlementsList: vi.fn(),
    settlementsCreate: vi.fn(),
    settlementsConfirm: vi.fn(),
    settlementsRemove: vi.fn(),
    billingCyclesList: vi.fn(),
    billingCyclesClose: vi.fn(),
    groupsList: vi.fn(),
    groupsCreate: vi.fn(),
    groupsGetById: vi.fn(),
    groupsUpdate: vi.fn(),
    groupsRemove: vi.fn(),
    groupsArchive: vi.fn(),
    groupsRestore: vi.fn(),
    groupSettingsGet: vi.fn(),
    groupSettingsUpdate: vi.fn(),
  },
}));

vi.mock("@/controllers/settlements.controller", () => ({
  settlementsController: {
    list: ctrl.settlementsList,
    create: ctrl.settlementsCreate,
    confirm: ctrl.settlementsConfirm,
    remove: ctrl.settlementsRemove,
  },
}));
vi.mock("@/controllers/billing-cycles.controller", () => ({
  billingCyclesController: {
    list: ctrl.billingCyclesList,
    close: ctrl.billingCyclesClose,
  },
}));
vi.mock("@/controllers/groups.controller", () => ({
  groupsController: {
    list: ctrl.groupsList,
    create: ctrl.groupsCreate,
    getById: ctrl.groupsGetById,
    update: ctrl.groupsUpdate,
    remove: ctrl.groupsRemove,
    archive: ctrl.groupsArchive,
    restore: ctrl.groupsRestore,
  },
}));
vi.mock("@/controllers/group-settings.controller", () => ({
  groupSettingsController: {
    get: ctrl.groupSettingsGet,
    update: ctrl.groupSettingsUpdate,
  },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-settlements-groups", () => {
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
        path: "/api/settlements",
        status: 200,
        mock: ctrl.settlementsList,
      },
      {
        method: "POST",
        path: "/api/settlements",
        status: 201,
        mock: ctrl.settlementsCreate,
      },
      {
        method: "POST",
        path: "/api/settlements/s1/confirm",
        status: 200,
        mock: ctrl.settlementsConfirm,
      },
      {
        method: "DELETE",
        path: "/api/settlements/s1",
        status: 200,
        mock: ctrl.settlementsRemove,
      },
      {
        method: "GET",
        path: "/api/billing-cycles",
        status: 200,
        mock: ctrl.billingCyclesList,
      },
      {
        method: "POST",
        path: "/api/billing-cycles/close",
        status: 200,
        mock: ctrl.billingCyclesClose,
      },
      {
        method: "GET",
        path: "/api/groups",
        status: 200,
        mock: ctrl.groupsList,
      },
      {
        method: "POST",
        path: "/api/groups",
        status: 201,
        mock: ctrl.groupsCreate,
      },
      {
        method: "GET",
        path: "/api/groups/g1",
        status: 200,
        mock: ctrl.groupsGetById,
      },
      {
        method: "PATCH",
        path: "/api/groups/g1",
        status: 200,
        mock: ctrl.groupsUpdate,
      },
      {
        method: "DELETE",
        path: "/api/groups/g1",
        status: 200,
        mock: ctrl.groupsRemove,
      },
      {
        method: "POST",
        path: "/api/groups/g1/archive",
        status: 200,
        mock: ctrl.groupsArchive,
      },
      {
        method: "POST",
        path: "/api/groups/g1/restore",
        status: 200,
        mock: ctrl.groupsRestore,
      },
      {
        method: "GET",
        path: "/api/groups/g1/settings",
        status: 200,
        mock: ctrl.groupSettingsGet,
      },
      {
        method: "PATCH",
        path: "/api/groups/g1/settings",
        status: 200,
        mock: ctrl.groupSettingsUpdate,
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
