import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditTestSuite } from "../../verifications/tier1/semgrep/check-anti-mocking.mjs";

const tempDirs: string[] = [];

function createFixtureProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anti-mocking-guard-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("check-anti-mocking", () => {
  it("rejects e2e/*.spec.ts files that do not import ./helpers/error-guard", () => {
    const dir = createFixtureProject({
      "tests/e2e/sample.spec.ts": `
        import { test, expect } from "@playwright/test";
        test("loads dashboard", async ({ page }) => {
          await page.goto("/dashboard");
          await expect(page.getByRole("heading")).toBeVisible();
        });
      `,
    });

    const report = auditTestSuite(dir);
    expect(report.ok).toBe(false);
    expect(report.violations.some((v) => v.rule === "e2e-must-use-error-guard")).toBe(true);
  });

  it("passes e2e/*.spec.ts files that import ./helpers/error-guard", () => {
    const dir = createFixtureProject({
      "tests/e2e/sample.spec.ts": `
        import { test, expect } from "./helpers/error-guard";
        test("loads dashboard", async ({ page }) => {
          await page.goto("/dashboard");
          await expect(page.getByRole("heading")).toBeVisible();
        });
      `,
    });

    const report = auditTestSuite(dir);
    expect(report.ok).toBe(true);
    expect(report.errors).toBe(0);
  });

  it("rejects UI tests mocking collection fetch with status 200 { data: [] } without 404 coverage", () => {
    const dir = createFixtureProject({
      "tests/dashboard.test.tsx": `
        import { describe, expect, it, vi } from "vitest";
        describe("dashboard", () => {
          it("loads", async () => {
            vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
              new Response(JSON.stringify({ data: [] }), { status: 200 }),
            );
            const res = await fetch("/api/expenses");
            expect(res.status).toBe(200);
          });
        });
      `,
    });

    const report = auditTestSuite(dir);
    expect(report.ok).toBe(false);
    expect(report.violations.some((v) => v.rule === "no-stale-empty-200-fetch-mock")).toBe(true);
  });

  it("rejects UI tests assigning globalThis.fetch directly with status 200 on collection endpoints without 404 coverage", () => {
    const dir = createFixtureProject({
      "tests/expenses-ledger.test.tsx": `
        import { describe, expect, it, vi } from "vitest";
        describe("expenses", () => {
          it("loads", async () => {
            const items: unknown[] = [];
            globalThis.fetch = vi.fn(async () =>
              new Response(JSON.stringify({ data: items }), { status: 200 }),
            ) as unknown as typeof fetch;
            const res = await fetch("/api/reports/expenses");
            expect(res.status).toBe(200);
          });
        });
      `,
    });

    const report = auditTestSuite(dir);
    expect(report.ok).toBe(false);
    expect(report.violations.some((v) => v.rule === "no-stale-empty-200-fetch-mock")).toBe(true);
  });

  it("passes UI tests that use emptyCollectionResponse() or test 404 RECORD_NOT_FOUND", () => {
    const dir = createFixtureProject({
      "tests/dashboard.test.tsx": `
        import { describe, expect, it, vi } from "vitest";
        import { emptyCollectionResponse } from "./helpers/mock-api-response";
        describe("dashboard", () => {
          it("loads empty", async () => {
            vi.spyOn(globalThis, "fetch").mockImplementation(async () => emptyCollectionResponse());
            const res = await fetch("/api/expenses");
            expect(res.status).toBe(404);
          });
        });
      `,
    });

    const report = auditTestSuite(dir);
    expect(report.ok).toBe(true);
    expect(report.errors).toBe(0);
  });
});
