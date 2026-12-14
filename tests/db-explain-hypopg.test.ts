import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = process.cwd();
const SEED_SCALE_PATH = path.join(
  REPO_ROOT,
  "verifications",
  "tier2",
  "seed-scale-synthetic.sql",
);
const LOCAL_SEED_PATH = path.join(REPO_ROOT, "supabase", "seed.sql");
const EXPLAIN_SCRIPT_PATH = path.join(
  REPO_ROOT,
  "verifications",
  "tier2",
  "db-explain-hypopg.py",
);
const EXPLAIN_TEST_PATH = path.join(
  REPO_ROOT,
  "verifications",
  "tier2",
  "test_db_explain_hypopg.py",
);
const TIER1_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  ".github",
  "workflows",
  "tier1-aspect-router.yml",
);
const TIER2_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  ".github",
  "workflows",
  "tier2-grounded-ai.yml",
);

describe("Post-E2E synthetic scale seed & authenticated EXPLAIN/HypoPG contracts", () => {
  it("populates 50k-100k deterministic rows across groups, group_members, expenses, and settlements outside supabase/seed.sql", () => {
    const sql = fs.readFileSync(SEED_SCALE_PATH, "utf8");

    expect(sql).toMatch(/INSERT INTO public\.groups\b/i);
    expect(sql).toMatch(/INSERT INTO public\.group_members\b/i);
    expect(sql).toMatch(/INSERT INTO public\.settlements\b/i);
    expect(sql).toMatch(/INSERT INTO public\.expenses\b/i);
    expect(sql).toMatch(/generate_series\(1,\s*500\)/i);
    expect(sql).toMatch(/generate_series\(1,\s*10\)/i);
    expect(sql).toMatch(/generate_series\(1,\s*15000\)/i);
    expect(sql).toMatch(/generate_series\(1,\s*60000\)/i);

    const totalRows = 500 + 500 * 10 + 15000 + 60000;
    expect(totalRows).toBeGreaterThanOrEqual(50000);
    expect(totalRows).toBeLessThanOrEqual(100000);

    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS hypopg;/i);
    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS pg_stat_statements;/i);
    expect(sql).toMatch(/VACUUM ANALYZE;/i);
    expect(sql).not.toMatch(/\bBEGIN\s*;/i);
    expect(sql).not.toMatch(/\brandom\s*\(/i);
  });

  it("keeps supabase/seed.sql lightweight and free of bulk generate_series scale seeding", () => {
    const localSeed = fs.readFileSync(LOCAL_SEED_PATH, "utf8");
    const lineCount = localSeed.split(/\r?\n/).length;

    expect(lineCount).toBeLessThan(500);
    expect(localSeed).not.toMatch(/generate_series\s*\(/i);
  });

  it("enforces authenticated JWT impersonation and two-step EXPLAIN vs non-ANALYZE HypoPG in db-explain-hypopg.py", () => {
    const py = fs.readFileSync(EXPLAIN_SCRIPT_PATH, "utf8");
    const pyTest = fs.readFileSync(EXPLAIN_TEST_PATH, "utf8");

    expect(py).toContain("SET LOCAL ROLE authenticated");
    expect(py).toContain("SET LOCAL request.jwt.claims =");
    expect(py).toContain("SELECT auth.uid() =");
    expect(py).toContain("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)");
    expect(py).toContain("EXPLAIN (FORMAT JSON)");
    expect(py).toContain("hypopg_create_index");
    expect(py).toContain("hypopg_reset()");
    expect(py).toContain("ROLLBACK");

    expect(pyTest).toContain("TestJwtImpersonation");
    expect(pyTest).toContain("TestTwoStepExplainAndHypoPG");
  });

  it("wires a secret-free CI job in tier1-aspect-router.yml and secret-free fallback in tier2-grounded-ai.yml", () => {
    const tier1Yml = fs.readFileSync(TIER1_WORKFLOW_PATH, "utf8");
    const tier2Yml = fs.readFileSync(TIER2_WORKFLOW_PATH, "utf8");

    const scaleJobStart = tier1Yml.indexOf("  tier1-db-scale-explain:");
    const nextJobStart = tier1Yml.indexOf("  tier1-backend-api:");
    expect(scaleJobStart).toBeGreaterThan(-1);
    expect(nextJobStart).toBeGreaterThan(scaleJobStart);

    const scaleJobBlock = tier1Yml.slice(scaleJobStart, nextJobStart);
    expect(scaleJobBlock).toContain("./.github/actions/setup-ephemeral-supabase");
    expect(scaleJobBlock).toContain("seed-scale-synthetic.sql");
    expect(scaleJobBlock).toContain("db-explain-hypopg.py");
    expect(scaleJobBlock).toContain("test_db_explain_hypopg.py");
    expect(scaleJobBlock).toContain("actions/upload-artifact@v4");
    expect(scaleJobBlock).toContain("explain-hypopg-report.json");
    expect(scaleJobBlock).not.toContain("secrets.");

    expect(tier1Yml).toContain("- tier1-db-scale-explain");

    expect(tier2Yml).toContain("./.github/actions/setup-ephemeral-supabase");
    expect(tier2Yml).toContain("seed-scale-synthetic.sql");
    expect(tier2Yml).toContain("test_db_explain_hypopg.py");
  });
});
