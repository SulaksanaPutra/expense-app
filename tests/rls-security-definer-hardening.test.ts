/**
 * Issue #132 — Hardening SECURITY DEFINER RLS helpers & archived-group RLS policies.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = resolve(
  process.cwd(),
  "supabase/migrations/20261214000002_harden_rls_security_definer_and_archived_policies.sql",
);

describe("Issue #132: RLS SECURITY DEFINER & archived-group hardening migration", () => {
  const sql = readFileSync(MIGRATION_PATH, "utf-8");

  it("revokes EXECUTE from PUBLIC and anon on all 6 SECURITY DEFINER helper RPCs", () => {
    const fns = [
      "public.is_group_member(UUID, UUID)",
      "public.is_active_group_member(UUID, UUID)",
      "public.is_group_admin(UUID, UUID)",
      "public.is_group_creator(UUID, UUID)",
      "public.get_member_net_balance_cents(UUID, UUID)",
      "public.user_has_unsettled_group_balance(UUID)",
    ];
    for (const fn of fns) {
      expect(sql).toContain(`REVOKE EXECUTE ON FUNCTION ${fn} FROM PUBLIC, anon;`);
    }
  });

  it("enforces auth.uid() caller checks inside balance helper RPCs", () => {
    expect(sql).toContain("v_jwt_role IN ('anon', 'authenticated') AND v_auth_uid IS NULL");
    expect(sql).toContain("Cross-tenant balance lookup denied");
    expect(sql).toContain("Cross-tenant unsettled balance lookup denied");
  });

  it("restores is_group_not_archived(group_id) on member insert and invite delete policies", () => {
    const memberPolicyStart = sql.indexOf('CREATE POLICY "group_members_insert_admin_or_creator"');
    const invitePolicyStart = sql.indexOf('CREATE POLICY "group_invites_delete_admin_only"');
    expect(memberPolicyStart).toBeGreaterThan(-1);
    expect(invitePolicyStart).toBeGreaterThan(memberPolicyStart);

    const memberPolicySql = sql.slice(memberPolicyStart, invitePolicyStart);
    const invitePolicySql = sql.slice(invitePolicyStart);

    expect(memberPolicySql).toContain("public.is_group_not_archived(group_id)");
    expect(invitePolicySql).toContain("public.is_group_not_archived(group_id)");
  });
});
