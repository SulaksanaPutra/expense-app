/**
 * Issue #133 — Fragile `pg_trigger_depth() > 0` guards and locked-expense trigger defects.
 *
 * Problem:
 *   1. `reject_writes_to_archived_group` and `enforce_member_departure_balance_guard` still
 *      rely on `pg_trigger_depth() > 0`, which can be bypassed by nested triggers.
 *   2. `enforce_expense_invariants` blocks cascading `DELETE` of locked expenses and still
 *      enforces `require_receipt_over_100` on lock-only `UPDATE` statements.
 *
 * What this test proves:
 *   Inspects the active SQL migrations on `staging` and confirms both trigger defects remain.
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

describe("Proof #133: pg_trigger_depth() > 0 bypass & enforce_expense_invariants blockers", () => {
  it("proves reject_writes_to_archived_group and enforce_member_departure_balance_guard still exit on pg_trigger_depth() > 0", () => {
    const migrations = readAllMigrations();
    const depMig = migrations.find((m) =>
      m.name.includes("20261126000005_departure_guards_and_archive_rules"),
    );
    expect(depMig).toBeDefined();

    // Both functions check `pg_trigger_depth() > 0` (always true inside a trigger invocation).
    const depthZeroMatches = depMig?.sql.match(/IF\s+pg_trigger_depth\(\)\s*>\s*0\s+THEN/g) ?? [];
    expect(depthZeroMatches.length).toBe(2);

    // Neither function is ever redefined in any later migration.
    const laterSql = migrations
      .filter((m) => m.name > "20261126000005_departure_guards_and_archive_rules.sql")
      .map((m) => m.sql)
      .join("\n");
    expect(laterSql).not.toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.reject_writes_to_archived_group/i);
    expect(laterSql).not.toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.enforce_member_departure_balance_guard/i);
  });

  it("proves latest enforce_expense_invariants blocks cascading DELETE and lock-only UPDATE without receipt", () => {
    const migrations = readAllMigrations();
    const latestInvMig = [...migrations]
      .reverse()
      .find((m) => /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.enforce_expense_invariants/i.test(m.sql));
    expect(latestInvMig).toBeDefined();

    const fnMatch = latestInvMig?.sql.match(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.enforce_expense_invariants\(\)[\s\S]*?\$\$;/i,
    );
    expect(fnMatch).not.toBeNull();
    const fnBody = fnMatch?.[0] ?? "";

    // 1. DELETE branch unconditionally raises on OLD.is_locked with no pg_trigger_depth() > 1 bypass
    expect(fnBody).toContain("IF TG_OP = 'DELETE' THEN");
    expect(fnBody).not.toContain("pg_trigger_depth()");

    // 2. Receipt requirement check runs on UPDATE without skipping lock-only transitions
    expect(fnBody).toContain("IF v_require_receipt");
    expect(fnBody).not.toMatch(/NEW\.is_locked\s+IS\s+DISTINCT\s+FROM\s+OLD\.is_locked/i);
  });
});
