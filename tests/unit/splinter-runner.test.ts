import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BLOCKING_WARN_CODES,
  buildSplinterSqlInput,
  evaluateSplinterFindings,
  extractLintCode,
  extractLintId,
  isBlockingFinding,
  parseCsvRows,
  validateAllowlist,
} from "../../verifications/tier1/db/splinter-runner.mjs";

const REPO_ROOT = process.cwd();

function makeFinding(overrides: {
  name: string;
  level: "ERROR" | "WARN" | "INFO";
  remediation?: string;
  cache_key?: string;
  detail?: string;
}) {
  return {
    name: overrides.name,
    title: overrides.name,
    level: overrides.level,
    facing: "EXTERNAL",
    categories: ["SECURITY"],
    description: "test finding",
    detail: overrides.detail ?? "test detail",
    remediation:
      overrides.remediation ??
      `https://supabase.com/docs/guides/database/database-linter?lint=${overrides.name}`,
    metadata: "{}",
    cache_key: overrides.cache_key ?? `${overrides.name}_public_obj`,
  };
}

function emptyAllowlist() {
  return {
    schemaVersion: 1,
    temporary_wave2_baseline: [] as Array<{ cache_key: string; reason: string; lint?: string }>,
    permanent_authenticated_0029_exceptions: [] as Array<{
      cache_key: string;
      reason: string;
      lint?: string;
    }>,
  };
}

describe("Splinter CI runner (verifications/tier1/db/splinter-runner.mjs)", () => {
  describe("severity filtering", () => {
    it("blocks all ERROR findings", () => {
      const finding = makeFinding({
        name: "auth_users_exposed",
        level: "ERROR",
        remediation:
          "https://supabase.com/docs/guides/database/database-linter?lint=0002_auth_users_exposed",
      });
      expect(isBlockingFinding(finding)).toBe(true);

      const res = evaluateSplinterFindings([finding], emptyAllowlist());
      expect(res.ok).toBe(false);
      expect(res.blocking).toHaveLength(1);
    });

    it("blocks all required security/RLS WARN lints (0003, 0006, 0010, 0011, 0013, 0016, 0024, 0028, 0029)", () => {
      const expectedCodes = [
        "0003",
        "0006",
        "0010",
        "0011",
        "0013",
        "0016",
        "0024",
        "0028",
        "0029",
      ];
      for (const code of expectedCodes) {
        expect(BLOCKING_WARN_CODES.has(code)).toBe(true);
      }

      const warnCases = [
        ["auth_rls_initplan", "0003_auth_rls_initplan"],
        ["multiple_permissive_policies", "0006_multiple_permissive_policies"],
        ["security_definer_view", "0010_security_definer_view"],
        ["function_search_path_mutable", "0011_function_search_path_mutable"],
        ["rls_disabled_in_public", "0013_rls_disabled_in_public"],
        ["materialized_view_in_api", "0016_materialized_view_in_api"],
        ["rls_policy_always_true", "0024_permissive_rls_policy"],
        [
          "anon_security_definer_function_executable",
          "0028_anon_security_definer_function_executable",
        ],
        [
          "authenticated_security_definer_function_executable",
          "0029_authenticated_security_definer_function_executable",
        ],
      ] as const;

      for (const [name, lintId] of warnCases) {
        const finding = makeFinding({
          name,
          level: "WARN",
          remediation: `https://supabase.com/docs/guides/database/database-linter?lint=${lintId}`,
        });
        expect(extractLintId(finding)).toBe(lintId);
        expect(extractLintCode(finding)).toBe(lintId.slice(0, 4));
        expect(isBlockingFinding(finding)).toBe(true);
      }
    });

    it("blocks INFO 0001_unindexed_foreign_keys and ignores INFO 0005_unused_index", () => {
      const f0001 = makeFinding({
        name: "unindexed_foreign_keys",
        level: "INFO",
        remediation:
          "https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys",
      });
      const f0005 = makeFinding({
        name: "unused_index",
        level: "INFO",
        remediation:
          "https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index",
      });
      const f0014 = makeFinding({
        name: "extension_in_public",
        level: "WARN",
        remediation:
          "https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public",
      });

      expect(isBlockingFinding(f0001)).toBe(true);
      expect(isBlockingFinding(f0005)).toBe(false);
      expect(isBlockingFinding(f0014)).toBe(false);

      const resOnlyIgnored = evaluateSplinterFindings(
        [f0005, f0014],
        emptyAllowlist(),
      );
      expect(resOnlyIgnored.ok).toBe(true);
      expect(resOnlyIgnored.ignored).toHaveLength(2);
      expect(resOnlyIgnored.blocking).toHaveLength(0);

      const resWith0001 = evaluateSplinterFindings(
        [f0001, f0005],
        emptyAllowlist(),
      );
      expect(resWith0001.ok).toBe(false);
      expect(resWith0001.blocking).toHaveLength(1);
      expect(resWith0001.ignored).toHaveLength(1);
    });
  });

  describe("0028 unconditional rejection", () => {
    it("rejects any 0028 (anon) entry in temporary_wave2_baseline or permanent_authenticated_0029_exceptions", () => {
      const allowlistTemp = emptyAllowlist();
      allowlistTemp.temporary_wave2_baseline.push({
        cache_key: "anon_security_definer_function_executable_public_fn_uuid",
        lint: "0028_anon_security_definer_function_executable",
        reason: "Should be rejected",
      });
      const errsTemp = validateAllowlist(allowlistTemp);
      expect(errsTemp.length).toBeGreaterThan(0);
      expect(errsTemp[0]).toContain("0028");

      const allowlistPerm = emptyAllowlist();
      allowlistPerm.permanent_authenticated_0029_exceptions.push({
        cache_key: "anon_security_definer_function_executable_public_fn_uuid",
        lint: "0028_anon_security_definer_function_executable",
        reason: "Should be rejected",
      });
      const errsPerm = validateAllowlist(allowlistPerm);
      expect(errsPerm.length).toBeGreaterThan(0);
      expect(errsPerm[0]).toContain("0028");
    });

    it("fails evaluation when allowlist contains a 0028 entry", () => {
      const allowlist = emptyAllowlist();
      allowlist.temporary_wave2_baseline.push({
        cache_key: "anon_security_definer_function_executable_public_fn_uuid",
        reason: "Attempted bypass",
      });
      const finding = makeFinding({
        name: "anon_security_definer_function_executable",
        level: "WARN",
        remediation:
          "https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable",
        cache_key: "anon_security_definer_function_executable_public_fn_uuid",
      });
      const res = evaluateSplinterFindings([finding], allowlist);
      expect(res.ok).toBe(false);
      expect(res.allowlistErrors.length).toBeGreaterThan(0);
    });
  });

  describe("exact cache_key matching & wildcard rejection", () => {
    it("rejects wildcard patterns in cache_key", () => {
      for (const badKey of [
        "authenticated_security_definer_function_executable_public_*",
        "authenticated_security_definer_function_executable_public_fn_?",
        "authenticated_security_definer_function_executable_public_%_uuid",
        "authenticated_security_definer_function_executable_public_[a-z]",
      ]) {
        const allowlist = emptyAllowlist();
        allowlist.temporary_wave2_baseline.push({
          cache_key: badKey,
          reason: "Wildcard attempt",
        });
        const errs = validateAllowlist(allowlist);
        expect(errs.length).toBeGreaterThan(0);
        expect(errs[0]).toContain("wildcard");
      }
    });

    it("requires exact cache_key match and blocks near-miss keys", () => {
      const exactKey =
        "authenticated_security_definer_function_executable_public_create_expense_atomic_p_group_id uuid";
      const allowlist = emptyAllowlist();
      allowlist.temporary_wave2_baseline.push({
        cache_key: exactKey,
        reason: "Legacy 20261208000003 RPC",
      });

      const exactFinding = makeFinding({
        name: "authenticated_security_definer_function_executable",
        level: "WARN",
        remediation:
          "https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable",
        cache_key: exactKey,
      });
      const nearMissFinding = makeFinding({
        name: "authenticated_security_definer_function_executable",
        level: "WARN",
        remediation:
          "https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable",
        cache_key: `${exactKey}, p_extra text`,
      });

      const okRes = evaluateSplinterFindings([exactFinding], allowlist);
      expect(okRes.ok).toBe(true);
      expect(okRes.allowlisted.map((f) => f.cache_key)).toEqual([exactKey]);
      expect(okRes.blocking).toHaveLength(0);

      const blockedRes = evaluateSplinterFindings(
        [exactFinding, nearMissFinding],
        allowlist,
      );
      expect(blockedRes.ok).toBe(false);
      expect(blockedRes.allowlisted.map((f) => f.cache_key)).toEqual([exactKey]);
      expect(blockedRes.blocking).toHaveLength(1);
      expect(blockedRes.blocking[0].cache_key).toBe(`${exactKey}, p_extra text`);
    });

    it("rejects non-0029 entries in permanent_authenticated_0029_exceptions", () => {
      const allowlist = emptyAllowlist();
      allowlist.permanent_authenticated_0029_exceptions.push({
        cache_key: "rls_policy_always_true_public_groups_allow_all",
        reason: "Not a 0029 entry",
      });
      const errs = validateAllowlist(allowlist);
      expect(errs.length).toBeGreaterThan(0);
      expect(errs[0]).toContain("permanent_authenticated_0029_exceptions");
    });
  });

  describe("stale temporary baseline detection", () => {
    it("fails when a temporary_wave2_baseline entry is no longer triggered", () => {
      const allowlist = emptyAllowlist();
      allowlist.temporary_wave2_baseline.push({
        cache_key:
          "authenticated_security_definer_function_executable_public_delete_expense_atomic_p_group_id uuid, p_expense_id uuid, p_actor_id uuid",
        reason: "Fixed in ADR-0014 PR",
      });

      const res = evaluateSplinterFindings([], allowlist);
      expect(res.ok).toBe(false);
      expect(res.staleTemporary).toHaveLength(1);
      expect(res.blocking).toHaveLength(0);
    });

    it("allows permanent_authenticated_0029_exceptions without failing if unreferenced", () => {
      const allowlist = emptyAllowlist();
      allowlist.permanent_authenticated_0029_exceptions.push({
        cache_key:
          "authenticated_security_definer_function_executable_public_audited_rpc_p_id uuid",
        reason: "Audited permanent 0029 exception",
      });

      const res = evaluateSplinterFindings([], allowlist);
      expect(res.ok).toBe(true);
      expect(res.staleTemporary).toHaveLength(0);
    });
  });

  describe("SQL builder & CSV parser", () => {
    it("prepends SET pgrst.db_schemas = 'public'; inside a transaction", () => {
      const sql = buildSplinterSqlInput("SELECT 1;", "public");
      expect(sql).toContain("BEGIN;");
      expect(sql).toContain("SET pgrst.db_schemas = 'public';");
      expect(sql).toContain("SELECT 1;\nCOMMIT;\n");
      expect(sql).not.toContain("SELECT 1;;");
      expect(() => buildSplinterSqlInput("SELECT 1;", "public'; DROP TABLE users;--")).toThrow();
    });

    it("terminates unterminated SQL and pinned splinter.sql with a semicolon before COMMIT", () => {
      const unterminated = buildSplinterSqlInput("SELECT 1\n", "public");
      expect(unterminated).toBe(
        "BEGIN;\nSET pgrst.db_schemas = 'public';\nSELECT 1;\nCOMMIT;\n",
      );

      const sqlPath = path.join(REPO_ROOT, "verifications/tier1/db/splinter.sql");
      const pinnedSql = fs.readFileSync(sqlPath, "utf8");
      const wrapped = buildSplinterSqlInput(pinnedSql, "public");
      expect(wrapped.startsWith("BEGIN;\nSET pgrst.db_schemas = 'public';\n")).toBe(true);
      expect(wrapped.endsWith(";\nCOMMIT;\n")).toBe(true);
      expect(wrapped).not.toContain(";;\nCOMMIT;\n");
    });

    it("parses psql --csv output with empty results, commas, quotes, and newlines", () => {
      expect(parseCsvRows("name,level,cache_key\n")).toEqual([]);

      const csv = [
        "name,level,detail,cache_key",
        'rls_policy_always_true,WARN,"Policy ""allow_all"" on table, public.t\nallows true",rls_policy_always_true_public_t_allow_all',
        "unused_index,INFO,simple detail,unused_index_public_t_idx",
      ].join("\n");

      const rows = parseCsvRows(csv) as Array<Record<string, string>>;
      expect(rows).toHaveLength(2);
      expect(rows[0].name).toBe("rls_policy_always_true");
      expect(rows[0].detail).toBe(
        'Policy "allow_all" on table, public.t\nallows true',
      );
      expect(rows[1].cache_key).toBe("unused_index_public_t_idx");
    });
  });

  describe("repository artifacts integrity", () => {
    it("pins splinter.sql matching splinterSha256 and has a valid CODEOWNERS-protected allowlist", () => {
      const sqlPath = path.join(REPO_ROOT, "verifications/tier1/db/splinter.sql");
      const allowlistPath = path.join(
        REPO_ROOT,
        "verifications/tier1/db/splinter-allowlist.json",
      );
      const codeownersPath = path.join(REPO_ROOT, ".github/CODEOWNERS");

      expect(fs.existsSync(sqlPath)).toBe(true);
      expect(fs.existsSync(allowlistPath)).toBe(true);

      const sqlContent = fs.readFileSync(sqlPath, "utf8");
      const allowlist = JSON.parse(fs.readFileSync(allowlistPath, "utf8")) as {
        splinterSha256: string;
        temporary_wave2_baseline: Array<{ cache_key: string; reason: string }>;
        permanent_authenticated_0029_exceptions: Array<{
          cache_key: string;
          reason: string;
        }>;
      };

      const actualHash = crypto
        .createHash("sha256")
        .update(sqlContent.replace(/\r\n/g, "\n"), "utf8")
        .digest("hex");
      expect(actualHash).toBe(allowlist.splinterSha256.toLowerCase());
      expect(validateAllowlist(allowlist)).toEqual([]);
      expect(allowlist.temporary_wave2_baseline).toEqual([]);

      const codeowners = fs.readFileSync(codeownersPath, "utf8");
      expect(codeowners).toContain("/verifications/tier1/db/splinter-allowlist.json");
    });
  });
});
