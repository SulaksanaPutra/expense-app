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
const WORKFLOWS_DIR = path.join(REPO_ROOT, ".github", "workflows");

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

  it("wires db-explain-hypopg verification in GitHub Actions workflows", () => {
    const workflowFiles = fs
      .readdirSync(WORKFLOWS_DIR)
      .filter((file) => /\.ya?ml$/i.test(file))
      .sort();
    expect(workflowFiles.length).toBeGreaterThan(0);

    const workflowEntries = workflowFiles.map((file) => ({
      file,
      content: fs.readFileSync(path.join(WORKFLOWS_DIR, file), "utf8"),
    }));

    const tier2Entry = workflowEntries.find(({ content }) =>
      content.includes("tier2-db-explain-hypopg:"),
    );

    if (tier2Entry) {
      const tier2Yml = tier2Entry.content;
      const scaleJobStart = tier2Yml.indexOf("  tier2-db-explain-hypopg:");
      expect(scaleJobStart).toBeGreaterThan(-1);

      const nextJobStart = tier2Yml.indexOf("  tier2-security-triage:", scaleJobStart);
      const scaleJobBlock =
        nextJobStart > scaleJobStart
          ? tier2Yml.slice(scaleJobStart, nextJobStart)
          : tier2Yml.slice(scaleJobStart);

      expect(scaleJobBlock).toContain("./.github/actions/setup-ephemeral-supabase");
      expect(scaleJobBlock).toContain("seed-scale-synthetic.sql");
      expect(scaleJobBlock).toContain("db-explain-hypopg.py");
      expect(scaleJobBlock).toContain("test_db_explain_hypopg.py");
      expect(scaleJobBlock).toMatch(/actions\/upload-artifact@/);
      expect(scaleJobBlock).toContain("explain-hypopg-report.json");
      return;
    }

    // When Tier 2 workflows are consolidated into tier1-verification.yml, verify self-test and ephemeral Supabase wiring.
    const tier1Entry = workflowEntries.find(
      ({ file }) => file === "tier1-verification.yml",
    );
    expect(tier1Entry).toBeDefined();
    const tier1Yml = tier1Entry?.content ?? "";
    expect(tier1Yml).toContain("test_db_explain_hypopg.py");
    expect(tier1Yml).toContain("./.github/actions/setup-ephemeral-supabase");
    expect(tier1Yml).toMatch(/actions\/upload-artifact@/);
  });
});
