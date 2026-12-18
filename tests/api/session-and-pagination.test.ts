import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdminServiceNotConfiguredError,
  ServiceNotConfiguredError,
  UnauthenticatedError,
} from "@/lib/errors";
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  buildPaginationMeta,
  getPaginationRange,
} from "@/lib/api/pagination";

const { createWrappedClientMock, createWrappedAdminClientMock } = vi.hoisted(
  () => ({
    createWrappedClientMock: vi.fn(),
    createWrappedAdminClientMock: vi.fn(),
  }),
);

vi.mock("@/lib/supabase/server", () => ({
  createWrappedClient: createWrappedClientMock,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createWrappedAdminClient: createWrappedAdminClientMock,
}));

import { authSession } from "@/lib/auth/session";

describe("authSession (src/lib/auth/session.ts)", () => {
  beforeEach(() => {
    createWrappedClientMock.mockReset();
    createWrappedAdminClientMock.mockReset();
  });

  it("caches getClient() within runWithRequestSessionCache and isolates separate requests", async () => {
    const clientA = { auth: { getUser: vi.fn() } };
    const clientB = { auth: { getUser: vi.fn() } };
    createWrappedClientMock
      .mockResolvedValueOnce(clientA)
      .mockResolvedValueOnce(clientB);

    const firstResult = await authSession.runWithRequestSessionCache(
      async () => {
        const first = await authSession.getClient();
        const second = await authSession.getClient();
        return { first, second };
      },
    );

    expect(firstResult.first).toBe(clientA);
    expect(firstResult.second).toBe(clientA);
    expect(createWrappedClientMock).toHaveBeenCalledTimes(1);

    const secondResult = await authSession.runWithRequestSessionCache(
      async () => authSession.getClient(),
    );

    expect(secondResult).toBe(clientB);
    expect(createWrappedClientMock).toHaveBeenCalledTimes(2);
  });

  it("fails fast with ServiceNotConfiguredError when getClient() is unconfigured", async () => {
    createWrappedClientMock.mockRejectedValueOnce(
      new ServiceNotConfiguredError(),
    );

    await expect(
      authSession.runWithRequestSessionCache(() => authSession.getClient()),
    ).rejects.toThrow(ServiceNotConfiguredError);
  });

  it("caches getAdminClient() within runWithRequestSessionCache and fails fast with AdminServiceNotConfiguredError", async () => {
    const adminClient = { from: vi.fn() };
    createWrappedAdminClientMock.mockReturnValueOnce(adminClient);

    const resolved = await authSession.runWithRequestSessionCache(
      async () => {
        const first = await authSession.getAdminClient();
        const second = await authSession.getAdminClient();
        return { first, second };
      },
    );

    expect(resolved.first).toBe(adminClient);
    expect(resolved.second).toBe(adminClient);
    expect(createWrappedAdminClientMock).toHaveBeenCalledTimes(1);

    createWrappedAdminClientMock.mockImplementationOnce(() => {
      throw new AdminServiceNotConfiguredError();
    });

    await expect(
      authSession.runWithRequestSessionCache(() =>
        authSession.getAdminClient(),
      ),
    ).rejects.toThrow(AdminServiceNotConfiguredError);
  });

  it("resolves and caches getUserId() within runWithRequestSessionCache", async () => {
    const getUserMock = vi.fn().mockResolvedValue({
      data: { user: { id: "user-123" } },
      error: null,
    });
    createWrappedClientMock.mockResolvedValue({
      auth: { getUser: getUserMock },
    });

    const ids = await authSession.runWithRequestSessionCache(async () => {
      const optionalId = await authSession.getOptionalUserId();
      const requiredId = await authSession.getUserId();
      const repeatedId = await authSession.getUserId();
      return { optionalId, requiredId, repeatedId };
    });

    expect(ids).toEqual({
      optionalId: "user-123",
      requiredId: "user-123",
      repeatedId: "user-123",
    });
    expect(getUserMock).toHaveBeenCalledTimes(1);
  });

  it("throws UnauthenticatedError from getUserId() when unauthenticated or auth returns error", async () => {
    createWrappedClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: null,
        }),
      },
    });

    await expect(
      authSession.runWithRequestSessionCache(() => authSession.getUserId()),
    ).rejects.toThrow(UnauthenticatedError);

    createWrappedClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: { message: "Invalid JWT" },
        }),
      },
    });

    await expect(
      authSession.runWithRequestSessionCache(() => authSession.getUserId()),
    ).rejects.toThrow(UnauthenticatedError);
  });

  it("returns null from getOptionalUserId() on anonymous paths and propagates config errors", async () => {
    createWrappedClientMock.mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: null,
        }),
      },
    });

    const anonResult = await authSession.runWithRequestSessionCache(() =>
      authSession.getOptionalUserId(),
    );
    expect(anonResult).toBeNull();

    createWrappedClientMock.mockRejectedValueOnce(
      new ServiceNotConfiguredError(),
    );

    await expect(
      authSession.runWithRequestSessionCache(() =>
        authSession.getOptionalUserId(),
      ),
    ).rejects.toThrow(ServiceNotConfiguredError);
  });

  it("resolves rate-limit actor key to userId or anonymous", async () => {
    createWrappedClientMock.mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-rate-1" } },
          error: null,
        }),
      },
    });

    const authedKey = await authSession.runWithRequestSessionCache(() =>
      authSession.resolveRateLimitActorKey(),
    );
    expect(authedKey).toBe("user-rate-1");

    createWrappedClientMock.mockResolvedValueOnce({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: null,
        }),
      },
    });

    const anonKey = await authSession.runWithRequestSessionCache(() =>
      authSession.resolveRateLimitActorKey(),
    );
    expect(anonKey).toBe("anonymous");
  });

  it("forwards bearer token to createWrappedClient and auth.getUser when provided", async () => {
    const getUser = vi.fn().mockResolvedValue({
      data: { user: { id: "user-bearer-1" } },
      error: null,
    });
    createWrappedClientMock.mockResolvedValueOnce({ auth: { getUser } });

    const userId = await authSession.runWithRequestSessionCache(
      () => authSession.getUserId(),
      "jwt-token-abc",
    );

    expect(userId).toBe("user-bearer-1");
    expect(createWrappedClientMock).toHaveBeenCalledWith("jwt-token-abc");
    expect(getUser).toHaveBeenCalledWith("jwt-token-abc");
  });
});

describe("DB pagination helpers (src/lib/pagination.ts)", () => {
  it("computes inclusive 0-indexed DB range (from, to) with defaults and clamping", () => {
    expect(getPaginationRange()).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      from: 0,
      to: DEFAULT_PAGE_SIZE - 1,
    });

    expect(getPaginationRange({ page: 2, pageSize: 20 })).toEqual({
      page: 2,
      pageSize: 20,
      from: 20,
      to: 39,
    });

    expect(getPaginationRange({ page: 3, pageSize: 15 })).toEqual({
      page: 3,
      pageSize: 15,
      from: 30,
      to: 44,
    });

    expect(
      getPaginationRange({ page: -4, pageSize: MAX_PAGE_SIZE + 500 }),
    ).toEqual({
      page: 1,
      pageSize: MAX_PAGE_SIZE,
      from: 0,
      to: MAX_PAGE_SIZE - 1,
    });

    expect(
      getPaginationRange(
        { page: Number.NaN, pageSize: 0 },
        { defaultPageSize: 10, maxPageSize: 50 },
      ),
    ).toEqual({
      page: 1,
      pageSize: 1,
      from: 0,
      to: 0,
    });
  });

  it("builds PaginationOutput accurately for empty, middle, last, and out-of-range pages", () => {
    expect(buildPaginationMeta(0)).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      totalItems: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });

    expect(buildPaginationMeta(55, 2, 20)).toEqual({
      page: 2,
      pageSize: 20,
      totalItems: 55,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: true,
    });

    expect(buildPaginationMeta(55, 99, 20)).toEqual({
      page: 3,
      pageSize: 20,
      totalItems: 55,
      totalPages: 3,
      hasNextPage: false,
      hasPreviousPage: true,
    });

    expect(buildPaginationMeta(-10, 0, 9999)).toEqual({
      page: 1,
      pageSize: MAX_PAGE_SIZE,
      totalItems: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });
});
