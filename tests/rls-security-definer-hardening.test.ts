/**
 * Issue #132 — Remaining RLS and SECURITY DEFINER hardening gaps in SQL migrations.
 *
 * Problem:
 *   1. Six `SECURITY DEFINER` helper functions lack `REVOKE EXECUTE ... FROM PUBLIC/anon`.
 *   2. `get_member_net_balance_cents` skips its caller guard when `auth.uid() IS NULL`.
 *   3. `group_members_insert_admin_or_creator` and `group_invites_delete_admin_only`
 *      policies omit `is_group_not_archived(...)`.
 *
 * What this test proves:
 *   Inspects the active SQL migrations on `staging` and verifies all three gaps are present.
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "supabase/migrations");

function readAllMigrations(): Array<{ name: string; sql: string }> {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({
      name,
      sql: readFileSync(path.join(MIGRATIONS_DIR, name), "utf8"),
    }));
}

describe("Proof #132: SECURITY DEFINER RPC IDOR & archived-group RLS policy gaps", () => {
  it("proves zero REVOKE EXECUTE statements exist for the 6 public SECURITY DEFINER helpers and anon bypasses auth.uid() guard", () => {
    const migrations = readAllMigrations();
    const combinedSql = migrations.map((m) => m.sql).join("\n");

    const helpers = [
      "is_group_member",
      "is_active_group_member",
      "is_group_admin",
      "is_group_creator",
      "get_member_net_balance_cents",
      "user_has_unsettled_group_balance",
    ];

    for (const fn of helpers) {
      expect(combinedSql).toMatch(
        new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fn}\\b`, "i"),
      );
      expect(combinedSql).not.toMatch(
        new RegExp(`REVOKE\\s+EXECUTE\\s+ON\\s+FUNCTION\\s+public\\.${fn}\\b`, "i"),
      );
    }

    // Latest get_member_net_balance_cents skips the membership check when auth.uid() IS NULL (anon).
    const cutover = migrations.find((m) =>
      m.name.includes("20261208000001_hard_cutover"),
    );
    expect(cutover?.sql).toContain(
      "IF auth.uid() IS NOT NULL AND NOT public.is_group_member(p_group_id) THEN",
    );
  });

  it("proves group_members_insert_admin_or_creator and group_invites_delete_admin_only omit archived checks on admin branch", () => {
    const migrations = readAllMigrations();
    const auditMig = migrations.find((m) =>
      m.name.includes("20261201000001_audit_security_and_integrity_fixes"),
    );
    expect(auditMig).toBeDefined();

    const policyMatch = auditMig?.sql.match(
      /CREATE POLICY "group_members_insert_admin_or_creator"[\s\S]*?;\s*\n/,
    );
    expect(policyMatch).not.toBeNull();
    // Admin branch is `public.is_group_admin(group_id) OR (...)` without `AND public.is_group_not_archived(group_id)`
    expect(policyMatch?.[0]).toMatch(
      /WITH CHECK \(\s*public\.is_group_admin\(group_id\)\s+OR\s+\(/,
    );

    const v2Mig = migrations.find((m) =>
      m.name.includes("20261128000002_v2_schema_migration"),
    );
    const inviteDelMatch = v2Mig?.sql.match(
      /CREATE POLICY "group_invites_delete_admin_only"[\s\S]*?;/,
    );
    expect(inviteDelMatch).not.toBeNull();
    expect(inviteDelMatch?.[0]).not.toContain("is_group_not_archived");
  });
});
