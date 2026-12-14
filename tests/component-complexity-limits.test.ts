/**
 * Issue #139 — Component complexity, useState ceiling, and lib module LOC guard suite.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = resolve(process.cwd(), "src");

function walk(dir: string, ext: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walk(full, ext));
    } else if (full.endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
}

describe("Issue #139: component complexity & module size limits", () => {
  it("enforces zero src/lib/**/*.ts modules exceeding 800 LOC", () => {
    const libFiles = walk(join(SRC_ROOT, "lib"), ".ts");
    const over800 = libFiles
      .map((f) => ({
        rel: relative(process.cwd(), f).replace(/\\/g, "/"),
        loc: readFileSync(f, "utf-8").split("\n").length,
      }))
      .filter((x) => x.loc > 800);

    expect(over800).toEqual([]);
  });

  it("enforces zero TSX components exceeding 10 useState hooks", () => {
    const tsxFiles = walk(SRC_ROOT, ".tsx");
    const over10 = tsxFiles
      .map((f) => ({
        rel: relative(process.cwd(), f).replace(/\\/g, "/"),
        count: (readFileSync(f, "utf-8").match(/\buseState\b/g) ?? []).length,
      }))
      .filter((x) => x.count > 10);

    expect(over10).toEqual([]);
  });

  it("keeps TSX files > 500 LOC ratcheted to <= 3 and max file size <= 850 LOC", () => {
    const tsxFiles = walk(SRC_ROOT, ".tsx");
    const sizes = tsxFiles.map((f) => ({
      rel: relative(process.cwd(), f).replace(/\\/g, "/"),
      loc: readFileSync(f, "utf-8").split("\n").length,
    }));
    const over500 = sizes.filter((x) => x.loc > 500);
    const maxLoc = Math.max(...sizes.map((x) => x.loc));

    expect(over500.length).toBeLessThanOrEqual(3);
    expect(maxLoc).toBeLessThanOrEqual(850);
  });
});
