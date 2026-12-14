/**
 * Issue #133 — DB trigger depth & expense invariant regression audit.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = resolve(
  process.cwd(),
  "supabase/migrations/20261214000003_fix_trigger_depth_and_expense_invariants.sql",
);

describe("Issue #133: trigger depth & expense invariants migration", () => {
  const sql = readFileSync(MIGRATION_PATH, "utf-8");

  it("replaces pg_trigger_depth() > 0 with pg_trigger_depth() > 1 in departure and archive triggers", () => {
    expect(sql).not.toContain("pg_trigger_depth() > 0");
    const archiveFn = sql.slice(
      sql.indexOf("CREATE OR REPLACE FUNCTION public.reject_writes_to_archived_group"),
      sql.indexOf("CREATE OR REPLACE FUNCTION public.enforce_member_departure_balance_guard"),
    );
    const departureFn = sql.slice(
      sql.indexOf("CREATE OR REPLACE FUNCTION public.enforce_member_departure_balance_guard"),
      sql.indexOf("CREATE OR REPLACE FUNCTION public.enforce_expense_invariants"),
    );
    expect(archiveFn).toContain("IF pg_trigger_depth() > 1 THEN");
    expect(departureFn).toContain("IF pg_trigger_depth() > 1 THEN");
  });

  it("allows cascading delete of locked expenses and skips receipt check on lock-only updates", () => {
    const invariantFn = sql.slice(
      sql.indexOf("CREATE OR REPLACE FUNCTION public.enforce_expense_invariants"),
    );
    expect(invariantFn).toContain("IF OLD.is_locked AND pg_trigger_depth() <= 1 THEN");
    expect(invariantFn).toContain("NEW.amount_cents IS DISTINCT FROM OLD.amount_cents");
    expect(invariantFn).toContain("NEW.receipt_url IS DISTINCT FROM OLD.receipt_url");
  });
});
