/**
 * Issue #138 (remaining) — Raw hex literals, non-semantic Tailwind colors, Material Symbols & raw controls.
 *
 * Problem:
 *   Although arbitrary Tailwind hex classes and `eslint-disable` comments were cleaned up,
 *   `staging` still contains raw hex color literals, non-semantic Tailwind palette classes
 *   (e.g., `bg-slate-*`), Material Symbols font references in `layout.tsx`/`globals.css`,
 *   and raw `<input>`/`<button>` elements bypassing design-system primitives.
 *
 * What this test proves:
 *   Scans `src/` and verifies these remaining design-token & primitive violations exist on `staging`.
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

describe("Proof #138 (remaining): Hardcoded hexes, non-semantic palette classes, Material Symbols & raw inputs/buttons", () => {
  it("proves remaining design-token, Material Symbols, and raw form primitive violations exist on staging", () => {
    const files = walk(SRC_DIR, [".ts", ".tsx", ".css"]);
    const hexRe = /#[0-9a-fA-F]{3,8}\b/g;
    const nonSemRe =
      /\b(?:text|bg|border|ring)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g;

    let rawHexCount = 0;
    let nonSemanticCount = 0;
    for (const file of files) {
      const rel = path.relative(process.cwd(), file);
      if (rel === "src/app/globals.css" || rel === "src/lib/design-tokens.ts") continue;
      const content = readFileSync(file, "utf8");
      rawHexCount += (content.match(hexRe) ?? []).length;
      nonSemanticCount += (content.match(nonSemRe) ?? []).length;
    }

    expect(rawHexCount).toBeGreaterThan(0);
    expect(nonSemanticCount).toBeGreaterThan(0);

    const layout = readFileSync(path.join(SRC_DIR, "app/layout.tsx"), "utf8");
    const globals = readFileSync(path.join(SRC_DIR, "app/globals.css"), "utf8");
    expect(layout).toContain("Material+Symbols");
    expect(globals).toContain("material-symbols-outlined");

    const tsxOutsideUi = walk(SRC_DIR, [".tsx"]).filter(
      (f) => !path.relative(process.cwd(), f).startsWith("src/components/ui/"),
    );
    const rawInputs = tsxOutsideUi.reduce(
      (acc, f) => acc + (readFileSync(f, "utf8").match(/<input\b/g) ?? []).length,
      0,
    );
    const rawButtons = tsxOutsideUi.reduce(
      (acc, f) => acc + (readFileSync(f, "utf8").match(/<button\b/g) ?? []).length,
      0,
    );
    expect(rawInputs).toBeGreaterThan(0);
    expect(rawButtons).toBeGreaterThan(0);
  });
});
