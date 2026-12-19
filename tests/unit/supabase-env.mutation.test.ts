import { afterEach, describe, expect, it } from "vitest";
import { ServiceNotConfiguredError } from "@/lib/errors";
import { getSupabaseEnv, hasSupabasePublicEnv } from "@/lib/supabase/env";

describe("supabase env mutation coverage", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalMock = process.env.E2E_MOCK_SUPABASE;

  afterEach(() => {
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

  describe("hasSupabasePublicEnv", () => {
    it("returns true when E2E mock Supabase is enabled even without env vars", () => {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      process.env.E2E_MOCK_SUPABASE = "true";

      expect(hasSupabasePublicEnv()).toBe(true);
    });

    it("requires both URL and anon key when E2E mock is disabled", () => {
      delete process.env.E2E_MOCK_SUPABASE;
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      expect(hasSupabasePublicEnv()).toBe(false);

      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      expect(hasSupabasePublicEnv()).toBe(false);

      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
      expect(hasSupabasePublicEnv()).toBe(false);

      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      expect(hasSupabasePublicEnv()).toBe(true);
    });
  });

  describe("getSupabaseEnv", () => {
    it("throws ServiceNotConfiguredError when URL or anon key is missing", () => {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      expect(() => getSupabaseEnv()).toThrow(ServiceNotConfiguredError);

      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      expect(() => getSupabaseEnv()).toThrow(ServiceNotConfiguredError);

      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
      expect(() => getSupabaseEnv()).toThrow(ServiceNotConfiguredError);
    });

    it("returns both supabaseUrl and supabaseAnonKey when configured", () => {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";

      expect(getSupabaseEnv()).toEqual({
        supabaseUrl: "https://example.supabase.co",
        supabaseAnonKey: "anon-key",
      });
    });
  });
});
