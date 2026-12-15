import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditMigrationSql } from "../../verifications/tier1/db/check-migrations.mjs";

const REPO_ROOT = process.cwd();
const CHECK_MIGRATIONS_CLI = path.join(
  REPO_ROOT,
  "verifications",
  "tier1",
  "db",
  "check-migrations.mjs",
);
const TIER1_RUNNER_CLI = path.join(
  REPO_ROOT,
  "verifications",
  "tier1",
  "run-tier1-local.mjs",
);
const SUPABASE_BIN = path.join(
  REPO_ROOT,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "supabase.cmd" : "supabase",
);

const tempDirs: string[] = [];

function createFixtureDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-migrations-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

interface CliRunResult {
  status: number | null;
  stdout: string;
  stderr: string;
  json: Record<string, unknown> | null;
}

function runNodeCli(scriptPath: string, args: string[]): CliRunResult {
  const proc = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(proc.stdout) as Record<string, unknown>;
  } catch {
    parsed = null;
  }
  return {
    status: proc.status,
    stdout: proc.stdout,
    stderr: proc.stderr,
    json: parsed,
  };
}

function runSupabaseConfigValidate(cwd: string): CliRunResult {
  const needsShell = process.platform === "win32";
  const proc = spawnSync(
    SUPABASE_BIN,
    ["config", "validate", "--output-format", "json"],
    {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...(needsShell ? { shell: true } : {}),
  });
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(proc.stdout) as Record<string, unknown>;
  } catch {
    parsed = null;
  }
  return {
    status: proc.status,
    stdout: proc.stdout,
    stderr: proc.stderr,
    json: parsed,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Tier 1 Migration Audit — SECURITY DEFINER hardening (check-migrations.mjs)", () => {
  it("rejects a SECURITY DEFINER function missing SET search_path", () => {
    const sql = `
CREATE OR REPLACE FUNCTION public.missing_search_path_rpc(p_group_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  PERFORM 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.missing_search_path_rpc(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.missing_search_path_rpc(UUID) TO service_role;
`;
    const dir = createFixtureDir({
      "20261215000001_missing_search_path.sql": sql,
    });

    const res = runNodeCli(CHECK_MIGRATIONS_CLI, [
      `--dir=${dir}`,
      "--strict",
      "--json",
    ]);
    expect(res.status).toBe(1);
    expect(res.json?.ok).toBe(false);
    const findings =
      (res.json?.findings as Array<{ rule: string; severity: string }>) ?? [];
    expect(
      findings.some(
        (f) => f.rule === "security-definer-search-path" && f.severity === "error",
      ),
    ).toBe(true);
    expect(
      findings.some((f) => f.rule === "security-definer-revoke-execute"),
    ).toBe(false);
  });

  it("rejects a SECURITY DEFINER function using SET search_path = public or SET search_path = 'public'", () => {
    const unquotedSql = `
CREATE OR REPLACE FUNCTION public.public_search_path_rpc(p_group_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.public_search_path_rpc(UUID) FROM PUBLIC, anon, authenticated;
`;
    const quotedSql = `
CREATE OR REPLACE FUNCTION public.quoted_public_search_path_rpc(p_group_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  PERFORM 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.quoted_public_search_path_rpc(UUID) FROM PUBLIC, anon, authenticated;
`;
    const dir = createFixtureDir({
      "20261215000002_public_search_path.sql": unquotedSql,
      "20261215000003_quoted_public_search_path.sql": quotedSql,
    });

    const res = runNodeCli(CHECK_MIGRATIONS_CLI, [
      `--dir=${dir}`,
      "--strict",
      "--json",
    ]);
    expect(res.status).toBe(1);
    expect(res.json?.ok).toBe(false);
    const findings =
      (res.json?.findings as Array<{
        file: string;
        rule: string;
        severity: string;
      }>) ?? [];
    expect(
      findings.some(
        (f) =>
          f.file === "20261215000002_public_search_path.sql" &&
          f.rule === "security-definer-search-path" &&
          f.severity === "error",
      ),
    ).toBe(true);
    expect(
      findings.some(
        (f) =>
          f.file === "20261215000003_quoted_public_search_path.sql" &&
          f.rule === "security-definer-search-path" &&
          f.severity === "error",
      ),
    ).toBe(true);
  });

  const incompleteRevokeCases: Array<{
    name: string;
    revokeSql: string;
    expectedMissing: string[];
  }> = [
    {
      name: "no REVOKE statement",
      revokeSql: "",
      expectedMissing: ["public", "anon", "authenticated"],
    },
    {
      name: "only FROM PUBLIC",
      revokeSql:
        "REVOKE EXECUTE ON FUNCTION public.incomplete_revoke_rpc(UUID) FROM PUBLIC;",
      expectedMissing: ["anon", "authenticated"],
    },
    {
      name: "only FROM PUBLIC, anon",
      revokeSql:
        "REVOKE EXECUTE ON FUNCTION public.incomplete_revoke_rpc(UUID) FROM PUBLIC, anon;",
      expectedMissing: ["authenticated"],
    },
    {
      name: "only FROM anon, authenticated",
      revokeSql:
        "REVOKE EXECUTE ON FUNCTION public.incomplete_revoke_rpc(UUID) FROM anon, authenticated;",
      expectedMissing: ["public"],
    },
  ];

  for (const tc of incompleteRevokeCases) {
    it(`rejects incomplete REVOKE EXECUTE grantee list (${tc.name})`, () => {
      const sql = `
CREATE OR REPLACE FUNCTION public.incomplete_revoke_rpc(p_group_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM 1;
END;
$$;

${tc.revokeSql}
`;
      const result = auditMigrationSql("20261215000004_incomplete_revoke.sql", sql, {
        strict: true,
      });
      expect(result.errors).toBe(1);
      const revokeFinding = result.findings.find(
        (f) => f.rule === "security-definer-revoke-execute",
      );
      expect(revokeFinding).toBeDefined();
      expect(revokeFinding?.severity).toBe("error");
      for (const missingGrantee of tc.expectedMissing) {
        expect(revokeFinding?.message.toLowerCase()).toContain(missingGrantee);
      }
    });
  }

  it("passes compliant hardened SECURITY DEFINER migrations (single and multi-statement REVOKE)", () => {
    const singleRevokeSql = `
CREATE OR REPLACE FUNCTION public.hardened_single_revoke_rpc(p_group_id UUID, p_amount BIGINT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN TRUE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.hardened_single_revoke_rpc(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hardened_single_revoke_rpc(UUID, BIGINT) TO service_role;
`;
    const multiRevokeSql = `
CREATE OR REPLACE FUNCTION public.hardened_multi_revoke_rpc(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  PERFORM 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.hardened_multi_revoke_rpc(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.hardened_multi_revoke_rpc(UUID) FROM anon;
REVOKE EXECUTE ON FUNCTION public.hardened_multi_revoke_rpc(UUID) FROM authenticated;
`;
    const invokerSql = `
CREATE OR REPLACE FUNCTION public.regular_invoker_fn(p_val INTEGER)
RETURNS INTEGER
LANGUAGE sql
AS $$
  SELECT p_val + 1;
$$;
`;
    const dir = createFixtureDir({
      "20261215000010_hardened_single.sql": singleRevokeSql,
      "20261215000011_hardened_multi.sql": multiRevokeSql,
      "20261215000012_invoker.sql": invokerSql,
    });

    const res = runNodeCli(CHECK_MIGRATIONS_CLI, [
      `--dir=${dir}`,
      "--strict",
      "--json",
    ]);
    expect(res.status).toBe(0);
    expect(res.json?.ok).toBe(true);
    expect(res.json?.errors).toBe(0);
    expect(res.json?.warnings).toBe(0);
    expect(res.json?.findings).toEqual([]);
  });

  it("keeps pre-existing legacy migrations compatible in non-strict mode and against repository migrations", () => {
    const legacySql = `
CREATE OR REPLACE FUNCTION public.legacy_rpc()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM 1;
END;
$$;
`;
    const legacyResult = auditMigrationSql("20261126000002_legacy.sql", legacySql, {
      strict: false,
    });
    expect(legacyResult.errors).toBe(0);
    expect(legacyResult.warnings).toBe(2);

    const repoRes = runNodeCli(CHECK_MIGRATIONS_CLI, ["--json"]);
    expect(repoRes.status).toBe(0);
    expect(repoRes.json?.ok).toBe(true);
    expect(repoRes.json?.errors).toBe(0);
  });
});

describe("Tier 1 Offline Supabase Config Validation & CLI v3 Guardrail", () => {
  it("exits 0 offline against supabase/config.jsonc directly and via run-tier1-local.mjs", () => {
    const directRes = runSupabaseConfigValidate(REPO_ROOT);
    expect(directRes.status).toBe(0);
    expect(directRes.json?.valid).toBe(true);

    const runnerRes = runNodeCli(TIER1_RUNNER_CLI, [
      "--gate=supabase-config-validate",
      "--json",
    ]);
    expect(runnerRes.status).toBe(0);
    expect(runnerRes.json?.ok).toBe(true);
    expect(runnerRes.json?.passedGates).toEqual(["supabase-config-validate"]);
  });

  it("exits 1 offline against an invalid supabase/config.jsonc fixture", () => {
    const dir = createFixtureDir({
      "supabase/config.jsonc": `{ "project_id": 12345, "db": { "port": "not-a-port" } }\n`,
    });

    const res = runSupabaseConfigValidate(dir);
    expect(res.status).toBe(1);
    expect(res.json?.valid).toBe(false);
  });

  it("documents the Supabase CLI v3 --yes / SUPABASE_YES hosted guardrail in ADR-0015", () => {
    const guardrailDocs = [
      "docs/adr/0015-verification-harness-ephemeral-supabase-ci-and-two-speed-loop.md",
    ];
    for (const filename of guardrailDocs) {
      const fullPath = path.join(REPO_ROOT, filename);
      expect(fs.existsSync(fullPath)).toBe(true);
      const content = fs.readFileSync(fullPath, "utf8");
      expect(content).toContain("--yes");
      expect(content).toContain("SUPABASE_YES");
      expect(content.toLowerCase()).toContain("hosted");
      expect(content.toLowerCase()).toContain("confirmation");
    }
  });
});
