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
        { method: "GET", path: "/api/health", reason: "Public liveness probe." },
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
            responses: { "200": { description: "OK" } },
          },
        },
        "/api/expenses": {
          get: {
            operationId: "get_expenses",
            summary: "GET /api/expenses",
            security: [],
            responses: { "200": { description: "OK" } },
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
        (f) => f.rule === "unapproved-public-route" && f.path === "/api/expenses",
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
              "200": { description: "OK" },
              "400": { description: "Bad Request" },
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
      import { sessionService } from "@/services/session.service";
      async function getById(id: string) {
        const client = await sessionService.getClient();
        return client.from("groups").select("*").eq("id", id);
      }
      export const groupsService = { getById };
    `,
    "src/services/transactions.service.ts": `
      import { sessionService } from "@/services/session.service";
      async function provisionGroup(req: { name: string }) {
        const client = await sessionService.getClient();
        const userId = await sessionService.getUserId();
        return client.rpc("create_group_with_admin", { p_name: req.name, p_created_by: userId });
      }
      async function createExpense(req: { groupId: string }) {
        const client = await sessionService.getClient();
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
      import { sessionService } from "@/services/session.service";
      import { transactionsService } from "@/services/transactions.service";
      async function bootstrap(rawInput: unknown) {
        const req = parseInput(z.object({ name: z.string() }), rawInput);
        await sessionService.getUserId();
        const created = await transactionsService.provisionGroup(req);
        return groupsService.getById(created.groupId);
      }
      async function unsafeMutate(rawInput: unknown) {
        const req = parseInput(z.object({ groupId: z.string() }), rawInput);
        await sessionService.getUserId();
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
              "200": {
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
              "404": { description: "Not Found" },
            },
          },
        },
        "/api/custom-optional-config": {
          get: {
            responses: {
              "200": {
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
              "404": { description: "Not Found" },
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

console.log("[tier1:self-test] PASS — all 4 blind contract-anchor self-tests passed.");
