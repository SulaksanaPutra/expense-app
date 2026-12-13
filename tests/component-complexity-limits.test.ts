/**
 * Issue #139 (remaining) — Large TSX/lib modules, `useState` sprawl & wide `*Props` interfaces.
 *
 * Problem:
 *   `staging` still has >=3 TSX files exceeding 500 LOC, >=1 TSX file with >10 `useState` calls,
 *   >=1 `src/lib` module exceeding 800 LOC, and >20 `*Props` interfaces with >10 properties
 *   (regressed from 6 in the original audit).
 *
 * What this test proves:
 *   Scans `src/` and confirms all four complexity thresholds are currently exceeded on `staging`.
 */

import { readdirSync, readFileSync } from "node:fs";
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

describe("Proof #139 (remaining): Large TSX/lib modules, useState sprawl & regressed wide Props interfaces", () => {
  it("proves TSX >500 LOC, useState >10, lib >800 LOC, and >20 wide *Props interfaces remain on staging", () => {
    const tsxFiles = walk(SRC_DIR, [".tsx"]);
    const libTsFiles = walk(path.join(SRC_DIR, "lib"), [".ts"]);

    const bigTsx = tsxFiles.filter(
      (f) => readFileSync(f, "utf8").split("\n").length > 500,
    );
    const highUseState = tsxFiles.filter(
      (f) =>
        (readFileSync(f, "utf8").match(/\buseState(?:<[^>]+>)?\s*\(/g) ?? [])
          .length > 10,
    );
    const bigLib = libTsFiles.filter(
      (f) => readFileSync(f, "utf8").split("\n").length > 800,
    );

    const propsRe = /(?:interface|type)\s+(\w+Props)\s*(?:=\s*)?\{([^}]*)\}/g;
    let widePropsCount = 0;
    for (const f of tsxFiles) {
      const content = readFileSync(f, "utf8");
      for (const m of content.matchAll(propsRe)) {
        const body = m[2] ?? "";
        const propLines = body
          .split("\n")
          .filter((l) => /^\s*\w+\??\s*:/.test(l));
        if (propLines.length > 10) widePropsCount += 1;
      }
    }

    expect(bigTsx.length).toBeGreaterThanOrEqual(3);
    expect(highUseState.length).toBeGreaterThanOrEqual(1);
    expect(bigLib.length).toBeGreaterThanOrEqual(1);
    // Regressed from 6 in original audit to >20 on staging
    expect(widePropsCount).toBeGreaterThan(20);
  });
});
