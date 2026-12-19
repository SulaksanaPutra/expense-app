import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";

const { cookiesMock, createClientMock, getUserMock } = vi.hoisted(() => ({
  cookiesMock: vi.fn(async () => ({})),
  createClientMock: vi.fn(),
  getUserMock: vi.fn(),
}));

vi.mock("react", () => ({
  cache: <T extends (...args: never[]) => unknown>(fn: T): T => fn,
}));

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: createClientMock,
}));

import {
  assertActiveGroupAdmin,
  assertActiveGroupMember,
  getAuthenticatedUser,
  hasSupabaseEnv,
} from "@/lib/auth/guards";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";

describe("auth guards mutation coverage", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalMock = process.env.E2E_MOCK_SUPABASE;

  beforeEach(() => {
    cookiesMock.mockClear();
    getUserMock.mockReset();
    createClientMock.mockReset();
    createClientMock.mockResolvedValue({
      auth: { getUser: getUserMock },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    }
    if (originalKey === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
    }
    if (originalMock === undefined) {
      delete process.env.E2E_MOCK_SUPABASE;
    } else {
      process.env.E2E_MOCK_SUPABASE = originalMock;
    }
  });

  describe("hasSupabaseEnv", () => {
    it("returns true when E2E mock Supabase is enabled without env vars", () => {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      process.env.E2E_MOCK_SUPABASE = "true";

      expect(hasSupabaseEnv()).toBe(true);
    });
  });

  describe("getAuthenticatedUser", () => {
    it("returns null without calling createClient when Supabase env is unconfigured", async () => {
      delete process.env.E2E_MOCK_SUPABASE;
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

      const user = await getAuthenticatedUser();
      expect(user).toBeNull();
      expect(cookiesMock).toHaveBeenCalledTimes(1);
      expect(createClientMock).not.toHaveBeenCalled();
    });

    it("returns the authenticated user when getUser succeeds without error", async () => {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
      const fakeUser = { id: "user-42", email: "a@example.com" } as User;
      getUserMock.mockResolvedValueOnce({
        data: { user: fakeUser },
        error: null,
      });

      const user = await getAuthenticatedUser();
      expect(user).toEqual(fakeUser);
      expect(createClientMock).toHaveBeenCalledTimes(1);
    });

    it("returns null when getUser returns an error", async () => {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
      const fakeUser = { id: "user-42" } as User;
      getUserMock.mockResolvedValueOnce({
        data: { user: fakeUser },
        error: new Error("invalid jwt"),
      });

      const user = await getAuthenticatedUser();
      expect(user).toBeNull();
    });

    it("returns null (not undefined) when getUser returns undefined user without error", async () => {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
      getUserMock.mockResolvedValueOnce({
        data: { user: undefined },
        error: null,
      });

      const user = await getAuthenticatedUser();
      expect(user).toBeNull();
    });

    it("logs with prefix and returns null when createClient throws", async () => {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
      const boom = new Error("connection refused");
      createClientMock.mockRejectedValueOnce(boom);
      const errorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);

      const user = await getAuthenticatedUser();
      expect(user).toBeNull();
      expect(errorSpy).toHaveBeenCalledWith(
        "[auth/guards] Failed to resolve authenticated user",
        boom,
      );
    });
  });

  describe("assertActiveGroupAdmin", () => {
    it("throws AccessDeniedError with default ADMIN_REQUIRED code on RecordNotFoundError", async () => {
      await expect(
        assertActiveGroupAdmin(async () => {
          throw new RecordNotFoundError();
        }),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(AccessDeniedError);
        expect((err as AccessDeniedError).details).toEqual({
          code: "ADMIN_REQUIRED",
        });
        return true;
      });
    });

    it("rethrows unexpected errors that are not RecordNotFoundError", async () => {
      await expect(
        assertActiveGroupAdmin(async () => {
          throw new Error("db unavailable");
        }),
      ).rejects.toThrow("db unavailable");
    });

    it("throws AccessDeniedError with ADMIN_REQUIRED when membership is null, inactive, or non-admin", async () => {
      await expect(
        assertActiveGroupAdmin(
          async () => null as unknown as { status: string; role: string },
        ),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(AccessDeniedError);
        expect((err as AccessDeniedError).details).toEqual({
          code: "ADMIN_REQUIRED",
        });
        return true;
      });

      await expect(
        assertActiveGroupAdmin(async () => ({
          status: "INVITED",
          role: "ADMIN",
        })),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(AccessDeniedError);
        expect((err as AccessDeniedError).details).toEqual({
          code: "ADMIN_REQUIRED",
        });
        return true;
      });

      await expect(
        assertActiveGroupAdmin(
          async () => ({ status: "ACTIVE", role: "MEMBER" }),
          "CUSTOM_ADMIN_CODE",
        ),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(AccessDeniedError);
        expect((err as AccessDeniedError).details).toEqual({
          code: "CUSTOM_ADMIN_CODE",
        });
        return true;
      });
    });
  });

  describe("assertActiveGroupMember", () => {
    it("throws AccessDeniedError with GROUP_MEMBER_REQUIRED for non-string or blank userId", async () => {
      await expect(
        assertActiveGroupMember(
          async () => null as unknown as string,
          async () => ({ status: "ACTIVE" }),
        ),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(AccessDeniedError);
        expect((err as AccessDeniedError).details).toEqual({
          code: "GROUP_MEMBER_REQUIRED",
        });
        return true;
      });

      await expect(
        assertActiveGroupMember(
          async () => "   ",
          async () => ({ status: "ACTIVE" }),
        ),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(AccessDeniedError);
        expect((err as AccessDeniedError).details).toEqual({
          code: "GROUP_MEMBER_REQUIRED",
        });
        return true;
      });
    });

    it("throws AccessDeniedError with GROUP_MEMBER_REQUIRED for null or inactive membership", async () => {
      await expect(
        assertActiveGroupMember(
          async () => "user-1",
          async () => null as unknown as { status: string },
        ),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(AccessDeniedError);
        expect((err as AccessDeniedError).details).toEqual({
          code: "GROUP_MEMBER_REQUIRED",
        });
        return true;
      });

      await expect(
        assertActiveGroupMember(
          async () => "user-1",
          async () => ({ status: "REMOVED" }),
        ),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(AccessDeniedError);
        expect((err as AccessDeniedError).details).toEqual({
          code: "GROUP_MEMBER_REQUIRED",
        });
        return true;
      });
    });
  });
});
