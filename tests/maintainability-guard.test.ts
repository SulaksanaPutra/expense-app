/**
 * Issue #140 (remaining) — `as unknown as` casts, `Intl.DateTimeFormat` sprawl & duplicated helpers.
 *
 * Problem:
 *   `staging` still contains double casts (`as unknown as`), uncentralized `Intl.DateTimeFormat`
 *   calls across components/utils, duplicated `formatSplitLabel` / `formatShortDate` helpers,
 *   and previously lacked a `tests/maintainability-guard.test.ts` regression guard.
 *
 * What this test proves:
 *   Scans `src/` and confirms the remaining cast, date-formatting, and helper-duplication counts.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC_DIR = path.resolve(process.cwd(), "src");

function walk(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

describe("Proof #140 (remaining): Double casts, duplicated helpers, scattered Intl formatters & missing guard suite", () => {
  it("proves as unknown as casts, duplicated formatSplitLabel/formatShortDate, and missing maintainability guard remain", () => {
    const tsFiles = walk(SRC_DIR, [".ts", ".tsx"]);

    let doubleCasts = 0;
    let dtfCalls = 0;
    let splitLabelDefs = 0;
    let shortDateDefs = 0;

    for (const f of tsFiles) {
      const content = readFileSync(f, "utf8");
      doubleCasts += (content.match(/\bas\s+unknown\s+as\b/g) ?? []).length;
      dtfCalls += (content.match(/Intl\.DateTimeFormat/g) ?? []).length;
      if (/\bfunction\s+formatSplitLabel\b/.test(content)) splitLabelDefs += 1;
      if (/\bfunction\s+formatShortDate\b/.test(content)) shortDateDefs += 1;
    }

    expect(doubleCasts).toBeGreaterThan(0);
    expect(dtfCalls).toBeGreaterThan(10);
    expect(splitLabelDefs).toBeGreaterThanOrEqual(2);
    expect(shortDateDefs).toBeGreaterThanOrEqual(2);
    expect(
      existsSync(path.resolve(process.cwd(), "tests/maintainability-guard.test.ts")),
    ).toBe(false);
  });
});
