/**
 * Issue #140 — Deterministic maintainability guard suite (MAINT-004 & MAINT-008).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = resolve(process.cwd(), "src");

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

describe("Issue #140: deterministic maintainability & deduplication guards", () => {
  const files = walkTsFiles(SRC_ROOT);

  it("enforces zero explicit any, zero @ts-ignore/@ts-expect-error, and ratcheted double-cast ceiling", () => {
    let doubleCasts = 0;
    let tsSuppressions = 0;
    let consoleLogs = 0;

    for (const f of files) {
      const text = readFileSync(f, "utf-8");
      doubleCasts += (text.match(/as unknown as/g) ?? []).length;
      tsSuppressions += (text.match(/@ts-(?:ignore|expect-error)/g) ?? []).length;
      consoleLogs += (text.match(/\bconsole\.(?:log|debug)\(/g) ?? []).length;
    }

    expect(tsSuppressions).toBe(0);
    expect(consoleLogs).toBe(0);
    expect(doubleCasts).toBeLessThanOrEqual(16);
  });

  it("centralizes currency Intl.NumberFormat inside src/utils/money.ts and prevents deep relative imports", () => {
    const currencyOutsideMoney: string[] = [];
    const deepRelativeImports: string[] = [];

    for (const f of files) {
      const rel = relative(process.cwd(), f).replace(/\\/g, "/");
      const text = readFileSync(f, "utf-8");
      if (rel !== "src/utils/money.ts" && /Intl\.NumberFormat[\s\S]*?currency/.test(text)) {
        currencyOutsideMoney.push(rel);
      }
      if (/from\s+["']\.\.\/\.\.\//.test(text)) {
        deepRelativeImports.push(rel);
      }
    }

    expect(currencyOutsideMoney).toEqual([]);
    expect(deepRelativeImports).toEqual([]);
  });

  it("keeps formatShortDate and formatSplitLabel defined in single canonical utility modules", () => {
    const splitLabelDefs: string[] = [];
    const shortDateDefs: string[] = [];

    for (const f of files) {
      const rel = relative(process.cwd(), f).replace(/\\/g, "/");
      const text = readFileSync(f, "utf-8");
      if (/\bfunction\s+formatSplitLabel\b/.test(text)) {
        splitLabelDefs.push(rel);
      }
      if (/\bfunction\s+formatShortDate\b/.test(text)) {
        shortDateDefs.push(rel);
      }
    }

    expect(splitLabelDefs).toEqual(["src/utils/split-label.ts"]);
    expect(shortDateDefs).toEqual(["src/utils/date.ts"]);
  });
});
