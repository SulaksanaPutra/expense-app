/**
 * Issue #138 — Design-system token compliance & UI primitive guard suite.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = resolve(process.cwd(), "src");

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (full.endsWith(".ts") || full.endsWith(".tsx") || full.endsWith(".css")) {
      out.push(full);
    }
  }
  return out;
}

describe("Issue #138: design-system token compliance guards", () => {
  const files = walkFiles(SRC_ROOT);

  it("enforces zero arbitrary Tailwind hex classes and zero eslint-disable directives", () => {
    const arbHexHits: string[] = [];
    const eslintHits: string[] = [];

    for (const f of files) {
      const rel = relative(process.cwd(), f).replace(/\\/g, "/");
      const text = readFileSync(f, "utf-8");
      if (rel !== "src/app/globals.css" && rel !== "src/utils/design-tokens.ts") {
        if (/\[#[0-9a-fA-F]{3,8}\]/.test(text)) {
          arbHexHits.push(rel);
        }
      }
      if (/eslint-disable/.test(text)) {
        eslintHits.push(rel);
      }
    }

    expect(arbHexHits).toEqual([]);
    expect(eslintHits).toEqual([]);
  });

  it("keeps raw <svg> elements inside src/components/ui/ and removes Material Symbols", () => {
    const rawSvgOutsideUi: string[] = [];
    const materialRefs: string[] = [];

    for (const f of files) {
      const rel = relative(process.cwd(), f).replace(/\\/g, "/");
      const text = readFileSync(f, "utf-8");
      if (rel.endsWith(".tsx") && !rel.startsWith("src/components/ui/") && /<svg\b/.test(text)) {
        rawSvgOutsideUi.push(rel);
      }
      if (/MaterialIcon|material-symbols-outlined/.test(text)) {
        materialRefs.push(rel);
      }
    }

    expect(rawSvgOutsideUi).toEqual([]);
    expect(materialRefs).toEqual([]);
  });

  it("eliminates raw hex literals in dashboard-formatters.ts via DESIGN_TOKENS.colors", () => {
    const text = readFileSync(
      resolve(process.cwd(), "src/app/(app)/dashboard/utils/dashboard-formatters.ts"),
      "utf-8",
    );
    expect(text).toContain("DESIGN_TOKENS");
    expect(text.match(/#[0-9a-fA-F]{6}\b/g) ?? []).toEqual([]);
  });
});
