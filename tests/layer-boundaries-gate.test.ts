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

function runGate(rootDir: string, extraArgs: string[] = []) {
  return spawnSync(
    process.execPath,
    [SCRIPT_PATH, `--root=${rootDir}`, "--json", ...extraArgs],
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  );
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
  it("passes all non-cutover boundary rules on the repository source tree", () => {
    const res = runGate(ROOT);
    const parsed = JSON.parse(res.stdout);
    const nonCutoverViolations = parsed.violations.filter(
      (v: { rule: string }) => v.rule !== "hard-cutover-residue",
    );
    expect(nonCutoverViolations, res.stdout + res.stderr).toEqual([]);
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

  it("fails non-zero on duplicate controller parse helpers, hoisted controller schemas, and alias fallbacks while allowing parseInput from @/lib/validation", () => {
    const fixture = createFixtureRoot({
      "src/app/api/[[...route]]/route.ts": "export const GET = () => new Response('ok');",
      "src/controllers/bad.controller.ts": [
        'import { z } from "zod";',
        "const hoistedSchema = z.object({ groupId: z.string() });",
        "function parseInput<T>(s: z.ZodType<T>, raw: unknown): T { return s.parse(raw); }",
        "export async function badController(input: unknown) {",
        "  const v = parseInput(hoistedSchema, input) as { groupId?: string; group?: string };",
        "  return v.groupId ?? v.group;",
        "}",
      ].join("\n"),
      "src/controllers/good.controller.ts": [
        'import { z } from "zod";',
        'import { parseInput } from "@/lib/validation";',
        "export async function goodController(input: unknown) {",
        "  const v = parseInput(z.object({ groupId: z.string() }), input);",
        "  return v.groupId;",
        "}",
      ].join("\n"),
      "src/components/shared/BadFetch.tsx":
        'export const fetchBad = () => fetch("/api/expenses?group=1&limit=10");',
      "tests/bad-query.test.ts":
        'export const reqUrl = "/api/expenses?cycle=2026-12&cat=Food";',
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-duplicate-controller-parse-helper" &&
          v.file === "src/controllers/bad.controller.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-hoisted-controller-schemas" &&
          v.file === "src/controllers/bad.controller.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-controller-alias-fallbacks" &&
          v.file === "src/controllers/bad.controller.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-controller-alias-fallbacks" &&
          v.file === "src/components/shared/BadFetch.tsx",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-controller-alias-fallbacks" &&
          v.file === "tests/bad-query.test.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "controller-zod-validation" &&
          v.file === "src/controllers/good.controller.ts",
      ),
    ).toBe(false);
  });

  it("fails non-zero on no-controller-returning-output when a controller returns *Output or exports *Resource/*Response", () => {
    const fixture = createFixtureRoot({
      "src/app/api/[[...route]]/route.ts": "export const GET = () => new Response('ok');",
      "src/controllers/leaky.controller.ts": [
        'import { z } from "zod";',
        'import { parseInput } from "@/lib/validation";',
        'import type { ListExpensesOutput } from "@/dto";',
        "export interface LeakyResource { id: string; }",
        "export async function listLeakyController(input: unknown): Promise<ListExpensesOutput> {",
        "  parseInput(z.object({}), input);",
        "  return {} as ListExpensesOutput;",
        "}",
      ].join("\n"),
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string; detail: string }) =>
          v.rule === "no-controller-returning-output" &&
          v.file === "src/controllers/leaky.controller.ts" &&
          v.detail.includes("ListExpensesOutput"),
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string; detail: string }) =>
          v.rule === "no-controller-returning-output" &&
          v.file === "src/controllers/leaky.controller.ts" &&
          v.detail.includes("LeakyResource"),
      ),
    ).toBe(true);
  });

  it("fails non-zero on all 12 cross-layer rules (catchall error json, controller entity/cross-import/mapper, raw throw, dto-in-service, transformer fallback, dto-no-zod, entity naming, client output dto, console.log, service error object)", () => {
    const fixture = createFixtureRoot({
      "src/app/api/[[...route]]/route.ts": [
        "app.onError((err, c) => c.json({ error: err.message }, 500));",
        'app.get("/api/bad", (c) => c.json({ error: "manual" }, 400));',
      ].join("\n"),
      "src/controllers/bad-cross.controller.ts": [
        'import { z } from "zod";',
        'import { parseInput } from "@/lib/validation";',
        'import type { Expense } from "@/types";',
        'import { other } from "./other.controller";',
        "function toBadResource(e: Expense) { return e; }",
        "export async function getRaw(input: unknown): Promise<Expense> {",
        "  parseInput(z.object({}), input);",
        '  console.log("debug", other);',
        '  if (!input) throw new Error("raw");',
        "  return toBadResource({} as Expense);",
        "}",
      ].join("\n"),
      "src/services/bad.service.ts": [
        "export interface BadServiceOutput { ok: boolean; }",
        "export async function doBad() {",
        '  console.log("svc");',
        '  if (Math.random() > 2) return { error: "bad" };',
        '  throw new Error("raw svc");',
        "}",
      ].join("\n"),
      "src/dto/bad-transform.ts": [
        'import { z } from "zod";',
        'import { createTransformer } from "@/lib/transform";',
        "export const BadSchema = z.object({ id: z.string() });",
        "export const BadResource = createTransformer({",
        '  name: (r: { name?: string }) => r.name ?? "",',
        "});",
      ].join("\n"),
      "src/types/bad.ts": "export interface BadEntity { id: string; }",
      "src/components/shared/BadClientDto.tsx": [
        '"use client";',
        'import type { ListExpensesOutput } from "@/dto/expenses";',
        "export function BadClientDto(p: { x: ListExpensesOutput }) { return p.x ? null : null; }",
      ].join("\n"),
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(false);

    const expectedRules = [
      "no-manual-error-json-in-catchall",
      "no-controller-returning-entity",
      "no-cross-controller-imports",
      "no-controller-manual-mapper",
      "no-raw-throw-error",
      "no-dto-types-in-services",
      "no-silent-fallback-in-transformers",
      "dto-no-zod",
      "entity-naming-contract",
      "no-client-to-output-dto",
      "no-console-log-in-services-or-controllers",
      "no-service-returning-error-object",
    ];

    for (const rule of expectedRules) {
      expect(
        parsed.violations.some((v: { rule: string }) => v.rule === rule),
        `Expected violation for rule "${rule}"`,
      ).toBe(true);
    }
  });

  it("permits pure as const domain constant objects in src/types/ while blocking runtime functions/imports and client-to-types imports", () => {
    const fixture = createFixtureRoot({
      "src/app/api/[[...route]]/route.ts": "export const GET = () => new Response('ok');",
      "src/types/groups.ts": [
        "export const GROUP_STATUS = {",
        '  ACTIVE: "ACTIVE",',
        '  ARCHIVED: "ARCHIVED",',
        "} as const;",
        "export type GroupStatus = (typeof GROUP_STATUS)[keyof typeof GROUP_STATUS];",
        "export interface Group { id: string; status: GroupStatus; }",
      ].join("\n"),
      "src/types/bad-runtime.ts": [
        'import { formatCents } from "@/utils/money";',
        "export function helper(n: number) { return formatCents(n); }",
      ].join("\n"),
      "src/components/shared/ClientUsingTypes.tsx": [
        '"use client";',
        'import { GROUP_STATUS } from "@/types/groups";',
        "export function ClientUsingTypes() { return <span>{GROUP_STATUS.ACTIVE}</span>; }",
      ].join("\n"),
    });

    const res = runGate(fixture);
    expect(res.status).not.toBe(0);
    const parsed = JSON.parse(res.stdout);

    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-types-to-runtime" && v.file === "src/types/groups.ts",
      ),
    ).toBe(false);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-types-to-runtime" && v.file === "src/types/bad-runtime.ts",
      ),
    ).toBe(true);
    expect(
      parsed.violations.some(
        (v: { rule: string; file: string }) =>
          v.rule === "no-client-to-entities-or-controllers" &&
          v.file === "src/components/shared/ClientUsingTypes.tsx",
      ),
    ).toBe(true);
  });

  it("fails non-zero on ADR-0011 #29 hard-cutover-residue and supports --path=<prefix1,prefix2> incremental scoping", () => {
    const fixture = createFixtureRoot({
      "src/app/api/[[...route]]/route.ts": "export const GET = () => new Response('ok');",
      "src/dto/clean.ts": [
        "export interface CleanGroupOutput { id: string; splitMode: string; }",
      ].join("\n"),
      "src/services/clean.service.ts": [
        'import type { CleanGroupOutput } from "@/dto/clean";',
        "export const cleanService = { get: (x: CleanGroupOutput) => x.splitMode };",
      ].join("\n"),
      "src/dto/legacy-residue.ts": [
        "export interface LegacyResidue {",
        "  default_split_mode: string;",
        "  defaultSplitMode: string;",
        "  adjustment_for_expense_id: string;",
        "  adjustmentForExpenseId: string;",
        "  net_balance_cents: number;",
        "  netBalanceCents: number;",
        "  payerName: string;",
        "  recipientName: string;",
        "  actorName: string;",
        "}",
      ].join("\n"),
      "src/components/shared/LegacyNav.tsx": [
        'export const fetchDash = () => fetch("/api/dashboard");',
        'export const fetchReport = () => fetch("/api/settings/report");',
      ].join("\n"),
    });

    const fullRes = runGate(fixture);
    expect(fullRes.status).not.toBe(0);
    const fullParsed = JSON.parse(fullRes.stdout);
    const residueDetails = fullParsed.violations
      .filter((v: { rule: string }) => v.rule === "hard-cutover-residue")
      .map((v: { detail: string }) => v.detail);

    for (const token of [
      "default_split_mode",
      "defaultSplitMode",
      "adjustment_for_expense_id",
      "adjustmentForExpenseId",
      "net_balance_cents",
      "netBalanceCents",
      "payerName",
      "recipientName",
      "actorName",
      "/api/dashboard",
      "/api/settings/report",
    ]) {
      expect(
        residueDetails.some((d: string) => d.includes(token)),
        `Expected hard-cutover-residue violation mentioning "${token}"`,
      ).toBe(true);
    }

    const scopedCleanRes = runGate(fixture, [
      "--path=src/dto/clean.ts,src/services/clean.service.ts",
    ]);
    expect(scopedCleanRes.status, scopedCleanRes.stdout).toBe(0);
    const scopedCleanParsed = JSON.parse(scopedCleanRes.stdout);
    expect(scopedCleanParsed.ok).toBe(true);
    expect(scopedCleanParsed.violations).toEqual([]);

    const scopedDirtyRes = runGate(fixture, ["--path=src/components/shared/"]);
    expect(scopedDirtyRes.status).not.toBe(0);
    const scopedDirtyParsed = JSON.parse(scopedDirtyRes.stdout);
    expect(scopedDirtyParsed.violations.length).toBeGreaterThanOrEqual(2);
    expect(
      scopedDirtyParsed.violations.every(
        (v: { file: string }) => v.file === "src/components/shared/LegacyNav.tsx",
      ),
    ).toBe(true);
  });
});
