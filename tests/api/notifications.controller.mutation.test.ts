import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecordNotFoundError, ValidationError } from "@/lib/errors";
import { BOOLEAN_STRING, NOTIFICATION_TYPE, type Notification } from "@/types";

const { getUserIdMock, listMock, markReadMock } = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  listMock: vi.fn(),
  markReadMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getUserId: getUserIdMock },
}));

vi.mock("@/services/notifications.service", () => ({
  notificationsService: {
    list: listMock,
    markRead: markReadMock,
  },
}));

import { notificationsController } from "@/controllers/notifications.controller";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const NOTIF_ID = "22222222-2222-4222-8222-222222222222";
const TS = "2026-12-01T00:00:00.000Z";

const MOCK_NOTIFICATION: Notification = {
  id: NOTIF_ID,
  user_id: USER_ID,
  group_id: null,
  actor_id: null,
  expense_id: null,
  revision_id: null,
  type: NOTIFICATION_TYPE.NEW_EXPENSE,
  title: "New expense",
  description: "Lunch split",
  delta_cents: 1500,
  currency: "USD",
  href: "/groups/1",
  is_read: false,
  dedupe_key: null,
  created_at: TS,
};

describe("notificationsController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_ID);
  });

  it("lists notifications with default limit=30 in meta when omitted", async () => {
    listMock.mockResolvedValueOnce({
      notifications: [MOCK_NOTIFICATION],
      totalCount: 5,
      unreadCount: 2,
    });

    const res = await notificationsController.list();
    expect(listMock).toHaveBeenCalledWith(USER_ID, {});
    expect(res.data).toHaveLength(1);
    expect(res.data[0]?.id).toBe(NOTIF_ID);
    expect(res.meta).toEqual({
      totalCount: 5,
      limit: 30,
      unreadCount: 2,
    });
  });

  it("coerces numeric limit/page boundaries and transforms unreadOnly boolean strings", async () => {
    listMock.mockResolvedValue({
      notifications: [],
      totalCount: 0,
      unreadCount: 0,
    });

    const minRes = await notificationsController.list({
      limit: "1",
      page: "1",
      unreadOnly: BOOLEAN_STRING.TRUE,
    });
    expect(listMock).toHaveBeenLastCalledWith(USER_ID, {
      limit: 1,
      page: 1,
      unreadOnly: true,
    });
    expect(minRes.meta?.limit).toBe(1);

    const maxRes = await notificationsController.list({
      limit: 100,
      page: 2,
      unreadOnly: BOOLEAN_STRING.FALSE,
    });
    expect(listMock).toHaveBeenLastCalledWith(USER_ID, {
      limit: 100,
      page: 2,
      unreadOnly: false,
    });
    expect(maxRes.meta?.limit).toBe(100);

    await notificationsController.list({ unreadOnly: true });
    expect(listMock).toHaveBeenLastCalledWith(USER_ID, { unreadOnly: true });
  });

  it("rejects out-of-range limit, non-positive page, and invalid unreadOnly", async () => {
    for (const bad of [
      { limit: 0 },
      { limit: 101 },
      { limit: 1.5 },
      { page: 0 },
      { page: -1 },
      { page: 1.2 },
      { unreadOnly: "yes" },
    ]) {
      await expect(notificationsController.list(bad)).rejects.toThrow(
        ValidationError,
      );
    }
    expect(listMock).not.toHaveBeenCalled();
  });

  it("marks notifications read with default input and with explicit UUID array", async () => {
    markReadMock.mockResolvedValueOnce({ updatedCount: 3 });
    const allRes = await notificationsController.markRead();
    expect(markReadMock).toHaveBeenCalledWith(USER_ID, {});
    expect(allRes.data.updatedCount).toBe(3);

    markReadMock.mockResolvedValueOnce({ updatedCount: 1 });
    const idsRes = await notificationsController.markRead({ ids: [NOTIF_ID] });
    expect(markReadMock).toHaveBeenLastCalledWith(USER_ID, {
      ids: [NOTIF_ID],
    });
    expect(idsRes.data.updatedCount).toBe(1);
  });

  it("returns updatedCount 0 when markRead throws RecordNotFoundError and rethrows other errors", async () => {
    markReadMock.mockRejectedValueOnce(new RecordNotFoundError());
    const notFoundRes = await notificationsController.markRead({
      ids: [NOTIF_ID],
    });
    expect(notFoundRes).toEqual({ data: { updatedCount: 0 } });

    const boom = new Error("unexpected db failure");
    markReadMock.mockRejectedValueOnce(boom);
    await expect(
      notificationsController.markRead({ ids: [NOTIF_ID] }),
    ).rejects.toThrow("unexpected db failure");
  });

  it("rejects invalid UUIDs in markRead", async () => {
    await expect(
      notificationsController.markRead({ ids: ["not-a-uuid"] }),
    ).rejects.toThrow(ValidationError);
  });
});
