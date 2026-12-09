import { afterEach, describe, expect, it } from "vitest";
import { ServiceNotConfiguredError } from "@/lib/errors";
import { groupInvitesService } from "@/services/group-invites.service";

describe("Security Hardening Service Verification", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("throws in production createSignedInviteToken() when INVITE_TOKEN_SECRET is unset even if SUPABASE_SERVICE_ROLE_KEY is set", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.INVITE_TOKEN_SECRET;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "super-secret-service-role-key";

    expect(() =>
      groupInvitesService.createSignedInviteToken({
        groupId: "11111111-1111-4111-8111-111111111111",
        slug: "apt-4b",
        version: 1,
      }),
    ).toThrow(ServiceNotConfiguredError);
  });
});
