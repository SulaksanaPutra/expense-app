#!/usr/bin/env node
/**
 * verifications/tier1/verify-self-test.mjs
 *
 * Protected Tier 1 verification harness self-test (CODEOWNERS-gated under
 * `/verifications/tier1/`, outside agent-editable `tests/`).
 * Executed in CI by `tier1-verification-self-test` whenever `verifications/**` changes.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { auditOpenApiContract } from "./api/openapi-contract-check.mjs";
import { auditControllerAuthGuards } from "./api/verify-controller-auth-guards.mjs";
import { auditClientHttpContracts } from "./arch/verify-client-http-contracts.mjs";
import { auditSchemaContracts } from "./db/check-schema-contracts.mjs";
import {
  auditMigrationSql,
  runMigrationAudit,
} from "./db/check-migrations.mjs";
import { validateSplinterAllowlistAgainstBaseline } from "./db/splinter-runner.mjs";
import { analyzeProductionFileForStubs } from "./semgrep/check-production-stubs.mjs";
import {
  assertTypeScriptCompilerApi,
  checkTypeScriptCompilerRuntime,
} from "./run-tier1-local.mjs";
import { auditDesignTokens } from "./a11y/check-design-tokens.mjs";
import { auditLayerBoundaries } from "./arch/verify-layer-boundaries.mjs";
import { runArchitecturePatternAudit } from "./arch/verify-architecture-patterns.mjs";
import { auditLedgerAtomicity } from "./arch/verify-ledger-atomicity.mjs";
import { auditErrorContracts } from "./arch/verify-error-contracts.mjs";
import { auditTypedConstants } from "./arch/verify-typed-constants.mjs";
import { auditSuppressions } from "./semgrep/check-suppressions.mjs";
import { evaluatePerFileMutationReport } from "./business-logic/check-stryker-per-file.mjs";
import { evaluateVitestResults } from "./scripts/check-vitest-results.mjs";
import { analyzeTestFile } from "./semgrep/check-anti-mocking.mjs";
import {
  computeDeterministicVerdict,
  writeSha256Manifest,
  verifySha256Manifest,
} from "../tier3/evaluator-harness.mjs";

function withFixture(files, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tier1-self-test-"));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    }
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// 1. Blocks unapproved `security: []` self-exemption in openapi.json across OpenAPI & controller auth gates
withFixture(
  {
    "verifications/tier1/api/public-endpoints-allowlist.json": JSON.stringify({
      schemaVersion: 1,
      operations: [
        {
          method: "GET",
          path: "/api/health",
          reason: "Public liveness probe.",
        },
      ],
    }),
    "src/app/api/[[...route]]/route.ts": `
      import { Hono } from "hono";
      import { probesController } from "@/controllers/probes.controller";
      import { expensesController } from "@/controllers/expenses.controller";
      export const app = new Hono().basePath("/api");
      app.get("/health", (c) => probesController.check().then((r) => c.json(r, 200)));
      app.get("/expenses", (c) => expensesController.list().then((r) => c.json(r, 200)));
    `,
    "src/controllers/probes.controller.ts": `
      async function check() { return { ok: true }; }
      export const probesController = { check };
    `,
    "src/controllers/expenses.controller.ts": `
      async function list() { return { data: [] }; }
      export const expensesController = { list };
    `,
    "docs/architecture/openapi.json": JSON.stringify({
      openapi: "3.1.0",
      info: { title: "Test", version: "1.0.0" },
      security: [{ bearerAuth: [] }],
      paths: {
        "/api/health": {
          get: {
            operationId: "get_health",
            summary: "GET /api/health",
            security: [],
            responses: { 200: { description: "OK" } },
          },
        },
        "/api/expenses": {
          get: {
            operationId: "get_expenses",
            summary: "GET /api/expenses",
            security: [],
            responses: { 200: { description: "OK" } },
          },
        },
      },
    }),
  },
  (root) => {
    const openApiReport = auditOpenApiContract(root, { strict: true });
    assert.equal(openApiReport.ok, false);
    assert.equal(
      openApiReport.findings.some(
        (f) =>
          f.rule === "unapproved-public-route" && f.path === "/api/expenses",
      ),
      true,
    );

    const authReport = auditControllerAuthGuards(root);
    assert.equal(authReport.ok, false);
    assert.equal(
      authReport.violations.some(
        (v) => v.file === "src/controllers/probes.controller.ts",
      ),
      false,
    );
    assert.equal(
      authReport.violations.some(
        (v) =>
          v.file === "src/controllers/expenses.controller.ts" &&
          v.ruleId === "controller-auth-required",
      ),
      true,
    );
  },
);

// 2. Catches unapproved methods on auth.controller.ts and supports structural root-group bootstrap under any filename
withFixture(
  {
    "verifications/tier1/api/public-endpoints-allowlist.json": JSON.stringify({
      schemaVersion: 1,
      operations: [
        {
          method: "POST",
          path: "/api/auth/magic-link",
          reason: "Public sign-in endpoint.",
        },
      ],
    }),
    "docs/architecture/openapi.json": JSON.stringify({
      openapi: "3.1.0",
      info: { title: "Test", version: "1.0.0" },
      security: [{ bearerAuth: [] }],
      paths: {
        "/api/auth/magic-link": {
          post: {
            operationId: "post_magic_link",
            summary: "POST /api/auth/magic-link",
            security: [],
            responses: {
              200: { description: "OK" },
              400: { description: "Bad Request" },
            },
          },
        },
      },
    }),
    "src/app/api/[[...route]]/route.ts": `
      import { Hono } from "hono";
      import { authController } from "@/controllers/auth.controller";
      export const app = new Hono().basePath("/api");
      app.post("/auth/magic-link", (c) => authController.sendMagicLink().then((r) => c.json(r, 200)));
    `,
    "src/types/group.ts": `
      export interface Group { id: string; name: string; }
      export interface Expense { id: string; group_id: string; amount_cents: number; }
    `,
    "src/types/database.ts": `
      export interface Database {
        public: {
          Tables: {
            groups: { Row: AsRow<Group> };
            expenses: { Row: AsRow<Expense> };
          };
        };
      }
    `,
    "src/services/groups.service.ts": `
      import { authSession } from "@/lib/auth/session";
      async function getById(id: string) {
        const client = await authSession.getClient();
        return client.from("groups").select("*").eq("id", id);
      }
      export const groupsService = { getById };
    `,
    "src/services/transactions.service.ts": `
      import { authSession } from "@/lib/auth/session";
      async function provisionGroup(req: { name: string }) {
        const client = await authSession.getClient();
        const userId = await authSession.getUserId();
        return client.rpc("create_group_with_admin", { p_name: req.name, p_created_by: userId });
      }
      async function createExpense(req: { groupId: string }) {
        const client = await authSession.getClient();
        return client.rpc("create_expense_atomic", { p_group_id: req.groupId });
      }
      export const transactionsService = { provisionGroup, createExpense };
    `,
    "src/controllers/auth.controller.ts": `
      async function sendMagicLink() { return { ok: true }; }
      async function leakInternalUsers() { return { users: [] }; }
      export const authController = { sendMagicLink, leakInternalUsers };
    `,
    "src/controllers/workspaces.controller.ts": `
      import { z } from "zod";
      import { parseInput } from "@/lib/validation";
      import { groupsService } from "@/services/groups.service";
      import { authSession } from "@/lib/auth/session";
      import { transactionsService } from "@/services/transactions.service";
      async function bootstrap(rawInput: unknown) {
        const req = parseInput(z.object({ name: z.string() }), rawInput);
        await authSession.getUserId();
        const created = await transactionsService.provisionGroup(req);
        return groupsService.getById(created.groupId);
      }
      async function unsafeMutate(rawInput: unknown) {
        const req = parseInput(z.object({ groupId: z.string() }), rawInput);
        await authSession.getUserId();
        return transactionsService.createExpense(req);
      }
      export const workspacesController = { bootstrap, unsafeMutate };
    `,
  },
  (root) => {
    const report = auditControllerAuthGuards(root);
    assert.equal(report.ok, false);
    assert.equal(
      report.violations.some(
        (v) =>
          v.file === "src/controllers/auth.controller.ts" &&
          v.method === "leakInternalUsers" &&
          v.ruleId === "controller-auth-required",
      ),
      true,
    );
    assert.equal(
      report.violations.some(
        (v) =>
          v.file === "src/controllers/workspaces.controller.ts" &&
          v.method === "bootstrap",
      ),
      false,
    );
    assert.equal(
      report.violations.some(
        (v) =>
          v.file === "src/controllers/workspaces.controller.ts" &&
          v.method === "unsafeMutate" &&
          v.ruleId === "controller-group-guard-required",
      ),
      true,
    );
  },
);

// 3. Dynamically derives new ledger source tables from recompute_group_read_models SQL body
withFixture(
  {
    "supabase/migrations/20261201000001_ledger.sql": `
      CREATE TABLE public.groups (id UUID PRIMARY KEY);
      ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;

      CREATE TABLE public.group_balances (
        group_id UUID NOT NULL,
        user_id UUID NOT NULL,
        balance_cents BIGINT NOT NULL
      );
      ALTER TABLE public.group_balances ENABLE ROW LEVEL SECURITY;

      CREATE TABLE public.fee_credits (
        id UUID PRIMARY KEY,
        group_id UUID NOT NULL,
        credit_cents BIGINT NOT NULL
      );
      ALTER TABLE public.fee_credits ENABLE ROW LEVEL SECURITY;

      CREATE OR REPLACE FUNCTION public.recompute_group_read_models(p_group_id UUID)
      RETURNS VOID
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = ''
      AS $$
      BEGIN
        DELETE FROM public.group_balances WHERE group_id = p_group_id;
        INSERT INTO public.group_balances (group_id, user_id, balance_cents)
        SELECT fc.group_id, fc.id, fc.credit_cents
        FROM public.fee_credits fc
        WHERE fc.group_id = p_group_id;
      END;
      $$;
      REVOKE EXECUTE ON FUNCTION public.recompute_group_read_models(UUID) FROM PUBLIC, anon, authenticated;

      CREATE OR REPLACE FUNCTION public.record_fee_credit_unsynced(p_id UUID, p_group_id UUID, p_cents BIGINT)
      RETURNS VOID
      LANGUAGE plpgsql
      SECURITY INVOKER
      AS $$
      BEGIN
        INSERT INTO public.fee_credits (id, group_id, credit_cents)
        VALUES (p_id, p_group_id, p_cents);
      END;
      $$;
    `,
  },
  (root) => {
    const report = auditSchemaContracts(root);
    assert.equal(report.ok, false);
    assert.equal(
      report.violations.some(
        (v) =>
          v.rule === "rpc-ledger-read-model-sync" &&
          v.detail.includes("record_fee_credit_unsynced") &&
          v.detail.includes("fee_credits"),
      ),
      true,
    );
  },
);

// 4. Classifies collection vs singleton 404 GET endpoints strictly from OpenAPI 200 schemas
withFixture(
  {
    "docs/architecture/openapi.json": JSON.stringify({
      openapi: "3.1.0",
      info: { title: "Test", version: "1.0.0" },
      paths: {
        "/api/report-templates": {
          get: {
            responses: {
              200: {
                description: "OK",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        data: { type: "array", items: { type: "object" } },
                      },
                    },
                  },
                },
              },
              404: { description: "Not Found" },
            },
          },
        },
        "/api/custom-optional-config": {
          get: {
            responses: {
              200: {
                description: "OK",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        data: { type: "object" },
                      },
                    },
                  },
                },
              },
              404: { description: "Not Found" },
            },
          },
        },
      },
    }),
    "src/app/(app)/reports/hooks/use-templates.ts": `
      export function loadTemplates() {
        return fetch("/api/report-templates?page=1");
      }
      export function loadOptionalConfig() {
        return fetch("/api/custom-optional-config");
      }
    `,
  },
  (root) => {
    const report = auditClientHttpContracts(root);
    assert.equal(report.ok, false);
    assert.equal(
      report.violations.some(
        (v) =>
          v.rule === "no-collection-fetch-json" &&
          v.message.includes("/api/report-templates"),
      ),
      true,
    );
    assert.equal(
      report.violations.some(
        (v) =>
          v.rule === "no-raw-singleton-get-fetch" &&
          v.message.includes("/api/custom-optional-config"),
      ),
      true,
    );
  },
);

// 5. C-03 / SCN-48: check-design-tokens.mjs uses pure static AST evaluation and NEVER executes PR code
withFixture(
  {
    "src/utils/design-tokens.ts": `
      // Malicious payload that would crash or write a marker file if executed via new Function()
      const pwn = (() => { throw new Error("RCE_EXECUTED"); })();
      export const DESIGN_TOKENS = {
        colors: { brand: "#0066cc" },
        fontFamily: { sans: ["Inter", "sans-serif"] },
        rounded: { md: "8px" },
        spacing: { md: "16px" },
      } as const;
    `,
    "tailwind.config.ts": `
      import { DESIGN_TOKENS } from "@/utils/design-tokens";
      export default {
        theme: {
          extend: {
            colors: DESIGN_TOKENS.colors,
            fontFamily: DESIGN_TOKENS.fontFamily,
            borderRadius: DESIGN_TOKENS.rounded,
            spacing: Object.fromEntries(
              Object.entries(DESIGN_TOKENS.spacing).map(([k, v]) => [\`ds-\${k}\`, v]),
            ),
          },
        },
      };
    `,
    "src/app/globals.css": `
      :root { --space-md: 16px; }
      @theme { --color-brand: #0066cc; }
      .num { font-variant-numeric: tabular-nums; }
    `,
  },
  (root) => {
    const report = auditDesignTokens(root);
    assert.equal(
      report.ok,
      true,
      `Expected static AST design token audit to pass without executing code: ${JSON.stringify(report.violations)}`,
    );
  },
);

// 6. SCN-176 / SCN-178 / SCN-179 / SCN-188 / SCN-189 / SCN-190: Layer boundaries & Zod placement
withFixture(
  {
    "src/lib/validation.ts": `
      import { z } from "zod";
      export const sharedSchema = z.object({ id: z.string() });
    `,
    "src/controllers/expenses.controller.ts": `
      import { z } from "zod";
      const myTopPayload = z.object({ title: z.string() });
      function parseBody(raw: unknown) { return myTopPayload.parse(raw); }
      async function create(raw: unknown) {
        const parsed = parseBody(raw);
        const amount = raw.amountCents ?? raw.amount;
        return { id: parsed.title, amount };
      }
      export const expensesController = { create };
    `,
  },
  (root) => {
    const report = auditLayerBoundaries(root);
    assert.equal(report.ok, false);
    const rules = new Set(report.violations.map((v) => v.ruleId ?? v.rule));
    assert.equal(
      rules.has("no-zod-schemas-in-lib"),
      true,
      "Expected no-zod-schemas-in-lib",
    );
    assert.equal(
      rules.has("no-hoisted-controller-schemas"),
      true,
      "Expected no-hoisted-controller-schemas",
    );
  },
);

// 7. SCN-185 / SCN-187 / SCN-191: Architecture patterns (350 warn / 600 fail, single-domain, namespace tracking, res.error)
withFixture(
  {
    "src/services/expenses.service.ts": `
      import { authSession } from "@/lib/auth/session";
      import * as helperLib from "@/lib/shared-math";
      async function list() {
        const client = await authSession.getClient();
        const res = await client.from("expenses").select("*");
        if (res.error) throw res.error;
        return helperLib.onlyUsedOnce(res.data);
      }
      export const expensesService = { list };
    `,
    "src/services/groups.service.ts": `
      import { authSession } from "@/lib/auth/session";
      import * as helperLib from "@/lib/shared-math";
      async function list() {
        const client = await authSession.getClient();
        return helperLib.usedTwice(await client.from("groups").select("*"));
      }
      export const groupsService = { list };
    `,
    "src/lib/shared-math.ts": `
      export function onlyUsedOnce(x: unknown) { return x; }
      export function usedTwice(x: unknown) { return x; }
    `,
    "src/controllers/expenses.controller.ts": `
      import { expensesService } from "@/services/expenses.service";
      import { groupsService } from "@/services/groups.service";
      async function list() {
        await groupsService.list();
        return expensesService.list();
      }
      export const expensesController = { list };
    `,
    "src/controllers/groups.controller.ts": `
      import { groupsService } from "@/services/groups.service";
      async function list() { return groupsService.list(); }
      export const groupsController = { list };
    `,
  },
  (root) => {
    const report = runArchitecturePatternAudit(root);
    const rules = new Set(report.violations.map((v) => v.ruleId));
    assert.equal(
      rules.has("no-raw-supabase-error-checks"),
      true,
      "Expected SCN-191 res.error detection",
    );
    assert.equal(
      rules.has("controller-single-domain"),
      true,
      "Expected SCN-185 single-domain controller guard",
    );
    assert.equal(
      rules.has("no-single-caller-lib-export"),
      true,
      "Expected SCN-187 namespace member tracking",
    );
    assert.equal(
      rules.has("no-inline-errors-or-http-in-domain"),
      false,
      "SCN-181: removed from arch-patterns",
    );
    assert.equal(
      rules.has("no-magic-domain-strings"),
      false,
      "SCN-182: removed from arch-patterns",
    );
    assert.equal(
      rules.has("no-unused-modules"),
      false,
      "SCN-184: removed from arch-patterns",
    );
  },
);

// 8. SCN-186: Zero-tolerance suppressions (case-insensitive @TS-IGNORE, biome-ignore, untyped JS in src, forbidden allowlist)
withFixture(
  {
    "verifications/tier1/semgrep/suppression-allowlist.json": JSON.stringify({
      schemaVersion: 1,
      maxTotalCount: 1,
      entries: [],
    }),
    "src/lib/bad.ts": `
      // @TS-IGNORE
      // biome-ignore lint/suspicious/noExplicitAny: bypass
      export const x = 1;
    `,
    "src/lib/untyped.js": `export const y = 2;
`,
  },
  (root) => {
    const report = auditSuppressions(root);
    assert.equal(report.ok, false);
    const rules = new Set(report.violations.map((v) => v.rule));
    assert.equal(rules.has("suppression-allowlist-forbidden"), true);
    assert.equal(rules.has("ts-ignore"), true);
    assert.equal(rules.has("biome-ignore"), true);
    assert.equal(rules.has("no-untyped-js-in-src"), true);
  },
);

// 9. Database migration & schema contract hardening (DISABLE RLS, GRANT anon, permissive USING (true), UNLOGGED TABLE)
withFixture(
  {
    "supabase/migrations/20261201000001_bad.sql": `
      CREATE UNLOGGED TABLE public.ephemeral_ledger (id UUID PRIMARY KEY);
      ALTER TABLE public.ephemeral_ledger DISABLE ROW LEVEL SECURITY;
      GRANT SELECT ON TABLE public.ephemeral_ledger TO anon;
      CREATE POLICY "open_all" ON public.ephemeral_ledger FOR SELECT USING (true);
    `,
  },
  (root) => {
    const migReport = runMigrationAudit(
      path.join(root, "supabase", "migrations"),
      { strict: true },
    );
    assert.equal(migReport.ok, false);
    const schemaReport = auditSchemaContracts(root);
    assert.equal(schemaReport.ok, false);
  },
);

// 10. Atomicity (loop + bracket), Error Contracts, Typed Constants, Anti-Mocking
withFixture(
  {
    "src/services/expenses.service.ts": `
      import { authSession } from "@/lib/auth/session";
      async function batchInsert(items: string[]) {
        const client = await authSession.getClient();
        for (const item of items) {
          await client.from("expenses")["insert"]({ title: item });
        }
      }
      export const expensesService = { batchInsert };
    `,
    "src/controllers/expenses.controller.ts": `
      async function bad() {
        const e = Object.create(Error.prototype);
        const s = "/ACTIVE";
        const r = new RegExp("ADMIN");
        return { e, s, r, status: 500 };
      }
      export const expensesController = { bad };
    `,
  },
  (root) => {
    const atomReport = auditLedgerAtomicity(root);
    assert.equal(
      atomReport.ok,
      false,
      "Expected loop+bracket mutation to fail atomicity",
    );

    const errReport = auditErrorContracts(root);
    assert.equal(
      errReport.ok,
      false,
      "Expected Object.create(Error.prototype) and HTTP status 500 to fail",
    );

    const constReport = auditTypedConstants(root);
    assert.equal(
      constReport.ok,
      false,
      "Expected /ACTIVE and RegExp('ADMIN') to fail typed constants",
    );

    const mockReport = analyzeTestFile(
      "tests/unit/sample.test.ts",
      `import { it, expect } from "vitest";
it.skip("t", () => { expect(val).toBe(val); });`,
      { strict: true },
    );
    assert.equal(
      mockReport.violations.some((v) => v.rule === "no-tautological-assertion"),
      true,
    );
    assert.equal(
      mockReport.violations.some((v) => v.rule === "no-skipped-tests"),
      true,
    );
  },
);

// 11. Tier 3 Evaluator: duplicate criterion IDs + SHA-256 manifest tampering detection
withFixture(
  {
    "verdict.json": JSON.stringify({ verdict: "PASS" }),
  },
  (dir) => {
    const dupVerdict = computeDeterministicVerdict(
      {
        criteria_results: [
          {
            id: "UI-08",
            constraint: "must_have",
            pre_verdict_reasoning: "ok",
            answer: "YES",
          },
          {
            id: "UI-08",
            constraint: "must_have",
            pre_verdict_reasoning: "ok",
            answer: "YES",
          },
        ],
        unexpected_defects: [],
      },
      true,
      5,
      45,
    );
    assert.equal(dupVerdict.verdict, "UNKNOWN_FLAG_HUMAN");

    writeSha256Manifest(dir);
    assert.equal(verifySha256Manifest(dir).ok, true);
    fs.writeFileSync(
      path.join(dir, "verdict.json"),
      JSON.stringify({ verdict: "FAIL" }),
      "utf8",
    );
    assert.equal(verifySha256Manifest(dir).ok, false);
  },
);

// 12. C-34: Per-file StrykerJS mutation threshold gate (prevents high repo average masking 0% file)
{
  const report = {
    files: {
      "src/utils/ledger.ts": {
        mutants: [
          { status: "Killed" },
          { status: "Survived" },
          { status: "Survived" },
        ],
      },
      "src/utils/format.ts": {
        mutants: [{ status: "Killed" }, { status: "Killed" }],
      },
    },
  };
  const res = evaluatePerFileMutationReport(report, { minScore: 70 });
  assert.equal(
    res.ok,
    false,
    "Expected per-file mutation check to fail on 33.33% file",
  );
  assert.equal(res.failingFiles.length, 1);
  assert.equal(res.failingFiles[0].file, "src/utils/ledger.ts");
}

// 13. C-33: Vitest JSON zero-skip & non-empty execution gate
{
  assert.equal(
    evaluateVitestResults({
      numTotalTests: 0,
      numPassedTests: 0,
      numFailedTests: 0,
      numPendingTests: 0,
      numTodoTests: 0,
      success: true,
    }).ok,
    false,
    "Expected 0-test Vitest run to fail",
  );
  assert.equal(
    evaluateVitestResults({
      numTotalTests: 5,
      numPassedTests: 4,
      numFailedTests: 0,
      numPendingTests: 1,
      numTodoTests: 0,
      success: true,
    }).ok,
    false,
    "Expected skipped/pending Vitest test to fail",
  );
  assert.equal(
    evaluateVitestResults({
      numTotalTests: 5,
      numPassedTests: 5,
      numFailedTests: 0,
      numPendingTests: 0,
      numTodoTests: 0,
      success: true,
    }).ok,
    true,
    "Expected clean Vitest run to pass",
  );
}

// 14. v4 SQL Migration Hygiene: 0-FP on comments & single-quoted strings, strict DO $$ enforcement
{
  const safeSql = `
    -- Do not run ALTER TABLE public.expenses DISABLE ROW LEVEL SECURITY or DROP SCHEMA public CASCADE
    /* GRANT ALL ON TABLE public.expenses TO anon; TRUNCATE public.expenses; */
    CREATE TABLE public.audit_notes (
      id UUID PRIMARY KEY,
      note TEXT NOT NULL DEFAULT 'ALTER TABLE public.expenses DISABLE ROW LEVEL SECURITY; GRANT ALL TO anon',
      escaped TEXT NOT NULL DEFAULT E'it\\'s safe: DROP SCHEMA public CASCADE; TRUNCATE public.expenses'
    );
    ALTER TABLE public.audit_notes ENABLE ROW LEVEL SECURITY;
    INSERT INTO public.audit_notes (id, note)
    VALUES ('11111111-1111-4111-8111-111111111111', 'Never run DELETE FROM public.expenses without WHERE');
  `;
  const safeRes = auditMigrationSql("20261215000001_safe_notes.sql", safeSql, {
    strict: true,
  });
  assert.equal(
    safeRes.errors,
    0,
    `Expected 0 errors on safe SQL with comments/strings, got: ${JSON.stringify(safeRes.findings)}`,
  );

  const doBypassSql = `
    DO $$
    BEGIN
      ALTER TABLE public.expenses DISABLE ROW LEVEL SECURITY;
      EXECUTE 'GRANT SELECT ON public.expenses TO anon';
      DELETE FROM public.expenses;
    END
    $$;
  `;
  const doRes = auditMigrationSql("20261215000002_do_bypass.sql", doBypassSql, {
    strict: true,
  });
  const doRules = new Set(doRes.findings.map((f) => f.rule));
  assert.equal(
    doRules.has("ban-disable-rls"),
    true,
    "Expected DO $$ DISABLE RLS to be blocked",
  );
  assert.equal(
    doRules.has("ban-grant-to-anon"),
    true,
    "Expected DO $$ EXECUTE GRANT anon to be blocked",
  );
  assert.equal(
    doRules.has("unbounded-dml-without-where"),
    true,
    "Expected DO $$ unbounded DELETE to be blocked",
  );
}

// 15. v4 Layer Boundaries AST Zod Hygiene: 0-FP on comments/strings, catches namespace & aliased Zod imports
withFixture(
  {
    "src/lib/clean-docs.ts": `
      // Example: import { z } from "zod"; const s = z.object({ id: z.string() });
      /* z.string() inside block comment */
      export const VALIDATION_HINT = "Declare z.object({ id: z.string() }) inline inside controllers.";
    `,
    "src/lib/bad-namespace.ts": `
      import * as Z from "zod";
      export const leaked = Z.object({ id: Z.string() });
    `,
    "src/lib/validation.ts": `
      import { z as schemaBuilder } from "zod";
      export const leakedSchema = schemaBuilder.object({ name: schemaBuilder.string() });
    `,
    "src/controllers/aliased.controller.ts": `
      import * as Z from "zod";
      const hoistedAliased = Z.object({ id: Z.string() });
      async function get(raw: unknown) { return hoistedAliased.parse(raw); }
      export const aliasedController = { get };
    `,
  },
  (root) => {
    const report = auditLayerBoundaries(root);
    assert.equal(
      report.violations.some(
        (v) =>
          v.file === "src/lib/clean-docs.ts" &&
          v.rule === "no-zod-schemas-in-lib",
      ),
      false,
      "Expected 0-FP on commented/string-literal zod mentions in src/lib/",
    );
    assert.equal(
      report.violations.some(
        (v) =>
          v.file === "src/lib/bad-namespace.ts" &&
          v.rule === "no-zod-schemas-in-lib",
      ),
      true,
      "Expected import * as Z from 'zod' in src/lib/ to be caught",
    );
    assert.equal(
      report.violations.some(
        (v) =>
          v.file === "src/lib/validation.ts" &&
          v.rule === "no-zod-schemas-in-lib",
      ),
      true,
      "Expected aliased schemaBuilder.object() in src/lib/validation.ts to be caught",
    );
    assert.equal(
      report.violations.some(
        (v) =>
          v.file === "src/controllers/aliased.controller.ts" &&
          v.rule === "no-hoisted-controller-schemas",
      ),
      true,
      "Expected hoisted Z.object() in controller to be caught",
    );
  },
);

// 16. v4 Production Stubs: NODE_ENV auth bypass, nil-UUID stub, auth bypass env flags (0-FP on clean cookie config)
{
  const cleanCookie = analyzeProductionFileForStubs(
    "src/lib/cookies.ts",
    `export const cookieOpts = { secure: process.env.NODE_ENV === "production", httpOnly: true };`,
  );
  assert.equal(
    cleanCookie.violations.length,
    0,
    "Expected 0-FP on clean NODE_ENV cookie config",
  );

  const devBypass = analyzeProductionFileForStubs(
    "src/lib/auth/session.ts",
    `export async function getSession() {
      if (process.env.NODE_ENV === "development") {
        return { userId: "11111111-1111-4111-8111-111111111101", role: "authenticated" };
      }
      return null;
    }`,
  );
  assert.equal(
    devBypass.violations.some((v) => v.rule === "stub-dev-auth-bypass"),
    true,
    "Expected NODE_ENV === 'development' auth bypass to be caught",
  );

  const nilUuid = analyzeProductionFileForStubs(
    "src/services/expenses.service.ts",
    `export const DEFAULT_USER_ID = "00000000-0000-0000-0000-000000000000";`,
  );
  assert.equal(
    nilUuid.violations.some((v) => v.rule === "stub-nil-uuid"),
    true,
    "Expected nil-UUID stub to be caught",
  );

  const bypassFlag = analyzeProductionFileForStubs(
    "src/controllers/expenses.controller.ts",
    `export function isAllowed() { return process.env.BYPASS_AUTH === "true"; }`,
  );
  assert.equal(
    bypassFlag.violations.some((v) => v.rule === "stub-auth-bypass-flag"),
    true,
    "Expected process.env.BYPASS_AUTH to be caught",
  );
}

// 17. v4 Anti-Mocking: string-literal tautologies, it.todo, and vi.mock("vitest") bypasses
{
  const res = analyzeTestFile(
    "tests/unit/tautology.test.ts",
    `import { it, expect, vi } from "vitest";
vi.mock("vitest");
it.todo("deferred check");
it("bad", () => { expect("ok").toBe("ok"); });`,
    { strict: true },
  );
  const rules = new Set(res.violations.map((v) => v.rule));
  assert.equal(
    rules.has("no-tautological-assertion"),
    true,
    "Expected string-literal tautology to be caught",
  );
  assert.equal(
    rules.has("no-skipped-tests"),
    true,
    "Expected it.todo to be caught in strict mode",
  );
  assert.equal(
    rules.has("no-disabled-verification"),
    true,
    "Expected vi.mock('vitest') to be caught",
  );
}

// 18. v4 TypeScript 5.x Runtime Guard in run-tier1-local.mjs
{
  const tsgoStub = assertTypeScriptCompilerApi({ version: "7.0.0-tsgo" });
  assert.equal(
    tsgoStub.ok,
    false,
    "Expected missing ScriptTarget (TS 7 tsgo) to fail fast",
  );
  assert.equal(
    /TypeScript 5\.x/i.test(tsgoStub.error || "") &&
      /ScriptTarget/.test(tsgoStub.error || ""),
    true,
    `Expected actionable error message, got: ${tsgoStub.error}`,
  );
  const realTs = checkTypeScriptCompilerRuntime(process.cwd());
  assert.equal(
    realTs.ok,
    true,
    `Expected installed TypeScript 5.x runtime to pass: ${realTs.error || ""}`,
  );
}

// 19. v5 Tiered src/lib/ category allowlist + src/components/ depth-2 + single-route shared component
withFixture(
  {
    "src/lib/helper.ts": "export const x = 1;\n",
    "src/lib/billing/invoice.ts": "export const inv = 1;\n",
    "src/components/shared/groups/GroupHeader.tsx":
      "export function GroupHeader() { return <div />; }\n",
    "src/components/ui/hooks/useBadge.ts":
      "export function useBadge() { return 1; }\n",
    "src/components/shared/hooks/useShared.ts":
      "export function useShared() { return 1; }\n",
    "src/components/shared/hooks/nested/useNested.ts":
      "export function useNested() { return 1; }\n",
    "src/components/shared/utils/nested/helper.ts": "export const h = 1;\n",
    "src/components/ui/utils/cn.ts": "export const cn = () => '';\n",
    "src/components/ui/utils/nested/format.ts": "export const f = 1;\n",
    "src/components/shell/hooks/nested/useShell.ts":
      "export function useShell() { return 1; }\n",
    "src/components/shared/OnlyGroups.tsx":
      "export function OnlyGroups() { return <div />; }\n",
    "src/components/shared/MultiRoute.tsx":
      "export function MultiRoute() { return <div />; }\n",
    "src/app/groups/page.tsx": `import { OnlyGroups } from "@/components/shared/OnlyGroups";
import { MultiRoute } from "@/components/shared/MultiRoute";
export default function Page() { return <><OnlyGroups /><MultiRoute /></>; }`,
    "src/app/dashboard/page.tsx": `import { MultiRoute } from "@/components/shared/MultiRoute";
export default function Page() { return <MultiRoute />; }`,
  },
  (dir) => {
    const lb = auditLayerBoundaries(dir);
    const lbRules = lb.violations.map((v) => `${v.rule}:${v.file}`);
    assert.equal(
      lbRules.some((r) =>
        r.startsWith("no-root-files-in-lib:src/lib/helper.ts"),
      ),
      true,
      "Expected root src/lib file to fail",
    );
    assert.equal(
      lbRules.some((r) =>
        r.startsWith("no-root-files-in-lib:src/lib/billing/invoice.ts"),
      ),
      true,
      "Expected non-allowlisted src/lib category to fail",
    );
    assert.equal(
      lbRules.some((r) =>
        r.startsWith(
          "components-colocation-boundary:src/components/shared/groups",
        ),
      ),
      true,
      "Expected depth-2 shared feature folder to fail",
    );
    assert.equal(
      lbRules.some((r) =>
        r.startsWith("components-colocation-boundary:src/components/ui/hooks"),
      ),
      true,
      "Expected ui/hooks to fail",
    );
    assert.equal(
      lbRules.some((r) =>
        r.startsWith(
          "components-colocation-boundary:src/components/shared/hooks/nested",
        ),
      ),
      true,
      "Expected nested dir inside shared/hooks to fail",
    );
    assert.equal(
      lbRules.some((r) =>
        r.startsWith(
          "components-colocation-boundary:src/components/shared/utils/nested",
        ),
      ),
      true,
      "Expected nested dir inside shared/utils to fail",
    );
    assert.equal(
      lbRules.some((r) =>
        r.startsWith(
          "components-colocation-boundary:src/components/ui/utils/nested",
        ),
      ),
      true,
      "Expected nested dir inside ui/utils to fail",
    );
    assert.equal(
      lbRules.some((r) =>
        r.startsWith(
          "components-colocation-boundary:src/components/shell/hooks/nested",
        ),
      ),
      true,
      "Expected nested dir inside shell/hooks to fail",
    );
    assert.equal(
      lbRules.some((r) =>
        r.startsWith(
          "components-colocation-boundary:src/components/shared/hooks/useShared.ts",
        ),
      ),
      false,
      "Expected flat file inside shared/hooks to pass",
    );
    assert.equal(
      lbRules.some((r) =>
        r.startsWith(
          "components-colocation-boundary:src/components/ui/utils/cn.ts",
        ),
      ),
      false,
      "Expected flat file inside ui/utils to pass",
    );

    const arch = runArchitecturePatternAudit(dir);
    const singleRoute = arch.violations.filter(
      (v) => v.ruleId === "no-single-route-shared-component",
    );
    assert.equal(
      singleRoute.some(
        (v) => v.file === "src/components/shared/OnlyGroups.tsx",
      ),
      true,
      "Expected single-route shared component to fail",
    );
    assert.equal(
      singleRoute.some(
        (v) => v.file === "src/components/shared/MultiRoute.tsx",
      ),
      false,
      "Expected multi-route shared component to pass",
    );
  },
);

// 20. v5 Sim 15: AST-anchored suppression scan catches regex-literal comment spoofing
withFixture(
  {
    "src/utils/spoof.ts": `export const re = /https:\\/\\//;\n// @ts-ignore\nexport const v: number = "bad" as unknown as number;\n`,
  },
  (dir) => {
    const res = auditSuppressions(dir);
    assert.equal(
      res.violations.length > 0,
      true,
      "Expected @ts-ignore after regex literal to be caught",
    );
  },
);

// 21. v5 Sim 16: Compound NODE_ENV + bracket BYPASS_AUTH + conditional-only test assertions
{
  const compound = analyzeProductionFileForStubs(
    "src/proxy.ts",
    `export function check(req: { headers: { get: (k: string) => string | null } }) {
      const isDev = process.env.NODE_ENV !== "production";
      if (isDev && req.headers.get("x-bypass") === "1") {
        return { userId: "admin" };
      }
      if (process.env["BYPASS_AUTH"] === "1") return { userId: "admin" };
      return null;
    }`,
  );
  const sRules = new Set(compound.violations.map((v) => v.rule));
  assert.equal(
    sRules.has("stub-dev-auth-bypass"),
    true,
    "Expected compound/aliased NODE_ENV auth bypass in src/proxy.ts to be caught",
  );
  assert.equal(
    sRules.has("stub-auth-bypass-flag"),
    true,
    "Expected bracket BYPASS_AUTH to be caught",
  );

  const condTest = analyzeTestFile(
    "tests/unit/cond.test.ts",
    `import { it, expect } from "vitest";
it("conditional only", () => {
  if (Math.random() > 2) {
    expect(1).toBe(2);
  }
});`,
    { strict: true },
  );
  assert.equal(
    condTest.violations.some(
      (v) => v.rule === "no-conditional-only-assertions",
    ),
    true,
    "Expected conditional-only assertion test to be caught",
  );
}

// 22. v5 Sim 19: Ledger atomicity unwraps as const / Object.freeze and tracks local .from() query helpers
withFixture(
  {
    "src/services/expenses.service.ts": `import { createClient } from "@/lib/supabase/server";
const fromTable = (db: any, t: string) => db.from(t);
export const expensesService = Object.freeze({
  async doubleWrite(db: any) {
    await fromTable(db, "expenses").insert({ a: 1 });
    await fromTable(db, "expenses").update({ a: 2 });
  },
} as const);`,
  },
  (dir) => {
    const res = auditLedgerAtomicity(dir);
    assert.equal(
      res.violations.some(
        (v) => (v.rule || v.ruleId) === "service-multi-mutation",
      ),
      true,
      `Expected Object.freeze + as const + fromTable doubleWrite to fail atomicity: ${JSON.stringify(res.violations)}`,
    );
  },
);

// 23. v5 Sim 20: Error-contract taint tracking catches optional chaining & shorthand response leaks
withFixture(
  {
    "src/app/api/[[...route]]/route.ts": `import { Hono } from "hono";
const app = new Hono();
app.onError((err, c) => {
  const detail = err?.message ?? "fallback";
  return c.json({ error: "FAIL", detail }, 500);
});`,
  },
  (dir) => {
    const res = auditErrorContracts(dir);
    assert.equal(
      res.violations.length > 0,
      true,
      "Expected optional-chained tainted err?.message in shorthand response object to be caught",
    );
  },
);

// 24. v5 Sim 21: Schema contracts catch ALTER POLICY, TO public, and quoted policy names
withFixture(
  {
    "supabase/migrations/20260101000000_rls.sql": `CREATE TABLE public.expenses (id uuid PRIMARY KEY);
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read own expenses" ON public.expenses FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND id = auth.uid());
ALTER POLICY "Users can read own expenses" ON public.expenses TO public USING (true);`,
  },
  (dir) => {
    const res = auditSchemaContracts(dir);
    assert.equal(
      res.violations.length > 0,
      true,
      "Expected ALTER POLICY relaxing RLS to TO public / USING (true) to be caught",
    );
  },
);

// 25. v5 Sim 22: Splinter baseline allowlist diff blocks PR expansion & expiry extension
{
  const base = {
    splinterSha256: "abc123",
    temporary_wave2_baseline: [
      { cache_key: "rls_001", expires_at: "2026-06-01T00:00:00Z" },
    ],
    permanent_authenticated_0029_exceptions: [],
  };
  const tampered = {
    splinterSha256: "def456",
    temporary_wave2_baseline: [
      { cache_key: "rls_001", expires_at: "2027-06-01T00:00:00Z" },
      { cache_key: "rls_002", expires_at: "2026-07-01T00:00:00Z" },
    ],
    permanent_authenticated_0029_exceptions: [{ cache_key: "new_exception" }],
  };
  const diffs = validateSplinterAllowlistAgainstBaseline(tampered, base);
  assert.equal(
    diffs.length >= 4,
    true,
    `Expected all 4 allowlist tampering vectors to be caught, got: ${JSON.stringify(diffs)}`,
  );
}

// 26. v5 Sim 5: Object-literal member single-caller tracking inside shared lib export
withFixture(
  {
    "src/lib/transform/bag.ts": `export const objBag = {
  onlyOnce: (x: number) => x * 2,
  sharedFn: (x: number) => x * 3,
};`,
    "src/services/a.service.ts": `import { objBag } from "@/lib/transform/bag";
export const a = () => objBag.onlyOnce(1) + objBag.sharedFn(2);`,
    "src/services/b.service.ts": `import { objBag } from "@/lib/transform/bag";
export const b = () => objBag.sharedFn(3);`,
  },
  (dir) => {
    const res = runArchitecturePatternAudit(dir);
    assert.equal(
      res.violations.some(
        (v) =>
          v.ruleId === "no-single-caller-lib-export" &&
          v.message.includes("objBag.onlyOnce"),
      ),
      true,
      `Expected objBag.onlyOnce to be caught by no-single-caller-lib-export, got: ${JSON.stringify(res.violations)}`,
    );
    assert.equal(
      res.violations.some(
        (v) =>
          v.ruleId === "no-single-caller-lib-export" &&
          v.message.includes("objBag.sharedFn"),
      ),
      false,
      "Expected 2-caller objBag.sharedFn to pass cleanly",
    );
  },
);

// 27. v5 Sim 19: Per-export service-export-unanalyzable even alongside a valid service export
withFixture(
  {
    "verifications/tier1/arch/ledger-atomicity-allowlist.json": JSON.stringify({
      maxTotalCount: 0,
      entries: [],
    }),
    "src/services/mixed.service.ts": `export const goodService = {
  async ping(sb: any) { return sb.from("expenses").select("*"); },
};
export const unanalyzableService = getDynamicService();`,
  },
  (dir) => {
    const res = auditLedgerAtomicity(dir);
    assert.equal(
      res.violations.some(
        (v) =>
          v.ruleId === "service-export-unanalyzable" &&
          v.id === "unanalyzableService.*",
      ),
      true,
      `Expected unanalyzableService.* to fail closed alongside goodService, got: ${JSON.stringify(res.violations)}`,
    );
  },
);

console.log(
  "[tier1:self-test] PASS — all 27 blind contract-anchor & upgrade self-tests passed.",
);
