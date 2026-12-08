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
});
