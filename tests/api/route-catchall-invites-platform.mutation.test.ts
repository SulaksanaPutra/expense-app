import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    groupInvitesList: vi.fn(),
    groupInvitesPreview: vi.fn(),
    groupInvitesCreate: vi.fn(),
    groupInvitesRevoke: vi.fn(),
    groupInvitesAccept: vi.fn(),
    auditLogsList: vi.fn(),
    remindersList: vi.fn(),
    remindersCreate: vi.fn(),
    remindersSendBatch: vi.fn(),
    remindersUpdate: vi.fn(),
    remindersRemove: vi.fn(),
    notificationsList: vi.fn(),
    notificationsMarkRead: vi.fn(),
  },
}));

vi.mock("@/controllers/group-invites.controller", () => ({
  groupInvitesController: {
    list: ctrl.groupInvitesList,
    preview: ctrl.groupInvitesPreview,
    create: ctrl.groupInvitesCreate,
    revoke: ctrl.groupInvitesRevoke,
    accept: ctrl.groupInvitesAccept,
  },
}));
vi.mock("@/controllers/audit-logs.controller", () => ({
  auditLogsController: { list: ctrl.auditLogsList },
}));
vi.mock("@/controllers/reminders.controller", () => ({
  remindersController: {
    list: ctrl.remindersList,
    create: ctrl.remindersCreate,
    sendBatch: ctrl.remindersSendBatch,
    update: ctrl.remindersUpdate,
    remove: ctrl.remindersRemove,
  },
}));
vi.mock("@/controllers/notifications.controller", () => ({
  notificationsController: {
    list: ctrl.notificationsList,
    markRead: ctrl.notificationsMarkRead,
  },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-invites-platform", () => {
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
        path: "/api/group-invites",
        status: 200,
        mock: ctrl.groupInvitesList,
      },
      {
        method: "GET",
        path: "/api/group-invites/preview",
        status: 200,
        mock: ctrl.groupInvitesPreview,
      },
      {
        method: "POST",
        path: "/api/group-invites",
        status: 201,
        mock: ctrl.groupInvitesCreate,
      },
      {
        method: "DELETE",
        path: "/api/group-invites/inv1",
        status: 200,
        mock: ctrl.groupInvitesRevoke,
      },
      {
        method: "POST",
        path: "/api/group-invites/accept",
        status: 200,
        mock: ctrl.groupInvitesAccept,
      },
      {
        method: "GET",
        path: "/api/audit-logs",
        status: 200,
        mock: ctrl.auditLogsList,
      },
      {
        method: "GET",
        path: "/api/reminders",
        status: 200,
        mock: ctrl.remindersList,
      },
      {
        method: "POST",
        path: "/api/reminders",
        status: 201,
        mock: ctrl.remindersCreate,
      },
      {
        method: "POST",
        path: "/api/reminders/batch",
        status: 200,
        mock: ctrl.remindersSendBatch,
      },
      {
        method: "PATCH",
        path: "/api/reminders/rem1",
        status: 200,
        mock: ctrl.remindersUpdate,
      },
      {
        method: "DELETE",
        path: "/api/reminders/rem1",
        status: 200,
        mock: ctrl.remindersRemove,
      },
      {
        method: "GET",
        path: "/api/notifications",
        status: 200,
        mock: ctrl.notificationsList,
      },
      {
        method: "PATCH",
        path: "/api/notifications",
        status: 200,
        mock: ctrl.notificationsMarkRead,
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
