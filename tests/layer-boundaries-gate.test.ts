import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");
const SCRIPT_PATH = path.join(
  ROOT,
  "verifications",
  "tier1",
  "arch",
  "verify-layer-boundaries.mjs",
);

const tempDirs: string[] = [];

function createFixtureRoot(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "layer-gate-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

function runGate(rootDir: string) {
  return spawnSync(process.execPath, [SCRIPT_PATH, `--root=${rootDir}`, "--json"], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Tier 1 verify-layer-boundaries deterministic gate", () => {
  it("passes with exit code 0 on the repository source tree", () => {
    const res = runGate(ROOT);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.violations).toEqual([]);
  });

  it("fails non-zero on intentional client-to-supabase violation", () => {
    const fixture = createFixtureRoot({
      "src/components/BadClient.tsx": [
        '"use client";',
        'import { createClient } from "@/lib/supabase/server";',
        "export function BadClient() { return null; }",
      ].join("\n"),
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-client-to-supabase" &&
          v.file === "src/components/BadClient.tsx",
      ),
    ).toBe(true);
  });

  it("fails non-zero on intentional database-types-boundary violation in client and utils", () => {
    const fixture = createFixtureRoot({
      "src/components/LeakyBadge.tsx": [
        '"use client";',
        'import type { Database } from "@/types/database";',
        "export function LeakyBadge() { return null; }",
      ].join("\n"),
      "src/utils/leaky-helper.ts": [
        'import type { GroupStatus } from "@/types/database";',
        "export const status: GroupStatus = 'ACTIVE';",
      ].join("\n"),
      "src/app/api/leaky/route.ts": [
        'export type BadRow = Database["public"]["Tables"]["expenses"]["Row"];',
      ].join("\n"),
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "database-types-boundary" &&
          v.file === "src/components/LeakyBadge.tsx",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "database-types-boundary" &&
          v.file === "src/utils/leaky-helper.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "api-no-raw-db-row" &&
          v.file === "src/app/api/leaky/route.ts",
      ),
    ).toBe(true);
  });

  it("fails non-zero if createBrowserClient or supabase.from(...) appears outside services", () => {
    const fixture = createFixtureRoot({
      "src/lib/supabase/client.ts":
        'import { createBrowserClient } from "@supabase/ssr";\nexport const c = createBrowserClient;',
      "src/app/dashboard/page.tsx":
        'export async function Page() { return supabase.from("expenses").select("*"); }',
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string }) => v.rule === "no-browser-supabase-client",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string }) => v.rule === "supabase-from-boundary",
      ),
    ).toBe(true);
  });

  it("fails non-zero on components-colocation-boundary violation for unexpected directories or loose files in src/components/", () => {
    const fixture = createFixtureRoot({
      "src/components/ui/Button.tsx": "export function Button() { return null; }",
      "src/components/shared/Modal.tsx": "export function Modal() { return null; }",
      "src/components/expenses/ExpenseRow.tsx": "export function ExpenseRow() { return null; }",
      "src/components/LooseWidget.tsx": "export function LooseWidget() { return null; }",
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "components-colocation-boundary" &&
          v.file === "src/components/expenses",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "components-colocation-boundary" &&
          v.file === "src/components/LooseWidget.tsx",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "components-colocation-boundary" &&
          (v.file === "src/components/ui" || v.file === "src/components/shared"),
      ),
    ).toBe(false);
  });

  it("fails non-zero on ADR-0010 *Output -> *Resource tier inversion and dropped v1 fields", () => {
    const fixture = createFixtureRoot({
      "src/dto/bad.ts": [
        "export interface ExpenseResource { id: string; }",
        "export interface ListExpensesOutput { items: ExpenseResource[]; }",
        "export interface ListExpensesResponse { data: ListExpensesOutput; }",
        "export interface LegacyFields { exchangeRateSource?: string; simplifyDebts?: boolean; recurringRuleCount?: number; }",
      ].join("\n"),
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; detail: string }) =>
          v.rule === "dto-tier-separation" &&
          v.detail.includes("ListExpensesOutput"),
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; detail: string }) =>
          v.rule === "dto-tier-separation" &&
          v.detail.includes("ListExpensesResponse"),
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; detail: string }) =>
          v.rule === "no-dropped-v1-fields" &&
          v.detail.includes("exchangeRateSource"),
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; detail: string }) =>
          v.rule === "no-dropped-v1-fields" &&
          v.detail.includes("recurringRuleCount"),
      ),
    ).toBe(true);
  });

  it("fails non-zero on src/utils/ -> @/dto/ import and non-allowlisted src/utils/ file", () => {
    const fixture = createFixtureRoot({
      "src/utils/money.ts": [
        'import type { ListExpensesRequest } from "@/dto/expenses";',
        "export const fmt = (r: ListExpensesRequest) => String(r);",
      ].join("\n"),
      "src/utils/secret-domain-math.ts": "export const x = 1;",
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-utils-to-dto-or-types" &&
          v.file === "src/utils/money.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "utils-allowlist" &&
          v.file === "src/utils/secret-domain-math.ts",
      ),
    ).toBe(true);
  });

  it("fails non-zero when src/app/api/[[...route]]/route.ts is missing or nested /api/ folder exists", () => {
    const missingFixture = createFixtureRoot({
      "src/app/page.tsx": "export default function Home() { return null; }",
    });
    const missingRes = runGate(missingFixture);
    expect(missingRes.status).not.toBe(0);
    const missingParsed = JSON.parse(missingRes.stdout);
    expect(
      missingParsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "single-api-catchall" &&
          v.file === "src/app/api/[[...route]]/route.ts",
      ),
    ).toBe(true);

    const nestedFixture = createFixtureRoot({
      "src/app/api/[[...route]]/route.ts": "export const GET = () => new Response('ok');",
      "src/app/api/expenses/route.ts": "export const GET = () => new Response('legacy');",
    });

    const nestedRes = runGate(nestedFixture);
    expect(nestedRes.status).not.toBe(0);
    const nestedParsed = JSON.parse(nestedRes.stdout);
    expect(nestedParsed.ok).toBe(false);
    expect(
      nestedParsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "single-api-catchall" &&
          v.file === "src/app/api/expenses",
      ),
    ).toBe(true);
  });

  it("fails non-zero on cross-service imports and direct app-to-service imports while allowing session.service in [[...route]]/route.ts", () => {
    const fixture = createFixtureRoot({
      "src/services/expenses.service.ts": [
        'import { getSession } from "@/services/session.service";',
        'import { getGroup } from "./groups.service";',
        "export const list = () => [getSession, getGroup];",
      ].join("\n"),
      "src/app/api/[[...route]]/route.ts": [
        'import { resolveRateLimitActorKey } from "@/services/session.service";',
        "export const mw = resolveRateLimitActorKey;",
      ].join("\n"),
      "src/app/bad/page.tsx": [
        'import { list } from "@/services/expenses.service";',
        "export default function Bad() { return list(); }",
      ].join("\n"),
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-cross-service-imports" &&
          v.file === "src/services/expenses.service.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-app-direct-services" &&
          v.file === "src/app/bad/page.tsx",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { file: string }) =>
          v.file === "src/app/api/[[...route]]/route.ts",
      ),
    ).toBe(false);
  });

  it("fails non-zero on legacy service subdirs, database.ts wildcard re-exports, nested v1 API URLs, and legacy test imports", () => {
    const fixture = createFixtureRoot({
      "src/app/api/[[...route]]/route.ts": "export const GET = () => new Response('ok');",
      "src/services/expenses/legacy.ts": "export const x = 1;",
      "src/services/helper.ts": "export const y = 2;",
      "src/services/engines/split-engine.ts": "export const ok = true;",
      "src/types/database.ts": 'export type * from "./expenses";',
      "src/components/shared/LegacyLink.tsx":
        'export const url = "/api/groups/123/expenses";',
      "tests/legacy-api.test.ts": [
        'import { GET } from "@/app/api/expenses/route";',
        'import { list } from "@/services/expenses";',
        'import { old } from "@/lib/groups/service";',
        'import { split } from "@/utils/split-engine";',
        "export { GET, list, old, split };",
      ].join("\n"),
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-legacy-service-subdirs" &&
          v.file === "src/services/expenses",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-legacy-service-subdirs" &&
          v.file === "src/services/helper.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-legacy-service-subdirs" &&
          v.file === "src/services/engines",
      ),
    ).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-database-entity-reexport" &&
          v.file === "src/types/database.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-legacy-nested-api-urls" &&
          v.file === "src/components/shared/LegacyLink.tsx",
      ),
    ).toBe(true);
    expect(
      parsed.violations.filter(
        (v: { rule: string; file: string }) =>
          v.rule === "no-legacy-test-imports" &&
          v.file === "tests/legacy-api.test.ts",
      ).length,
    ).toBe(4);
  });

  it("fails non-zero on Phase 1C rules: no-routes-directory, no-zod-openapi, no-validation-in-api-entrypoint, controller-zod-validation, and no-http-json-in-services-or-lib", () => {
    const fixture = createFixtureRoot({
      "package.json": JSON.stringify({
        dependencies: { "@hono/zod-openapi": "^1.0.0" },
      }),
      "src/routes/expenses.routes.ts": "export const r = 1;",
      "src/app/api/[[...route]]/route.ts": [
        'import { z } from "zod";',
        'import { OpenAPIHono } from "@hono/zod-openapi";',
        "const s = z.object({ id: z.string() });",
        "export { OpenAPIHono, s };",
      ].join("\n"),
      "src/controllers/expenses.controller.ts": [
        "export async function listExpensesController(input: unknown) {",
        "  return input;",
        "}",
      ].join("\n"),
      "src/services/expenses.service.ts": [
        'import { NextResponse } from "next/server";',
        "export function badService() {",
        '  return NextResponse.json({ error: "nope" }, { status: 400 });',
        "}",
      ].join("\n"),
      "src/lib/errors.ts": [
        "export function badEnvelope() {",
        '  return { ok: false, status: 403, error: "Forbidden" };',
        "}",
      ].join("\n"),
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-routes-directory" && v.file === "src/routes",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-zod-openapi" && v.file === "package.json",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-validation-in-api-entrypoint" &&
          v.file === "src/app/api/[[...route]]/route.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "controller-zod-validation" &&
          v.file === "src/controllers/expenses.controller.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-http-json-in-services-or-lib" &&
          v.file === "src/services/expenses.service.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-http-json-in-services-or-lib" &&
          v.file === "src/lib/errors.ts",
      ),
    ).toBe(true);
  });
});
