#!/usr/bin/env node
/**
 * verifications/tier1/a11y/check-design-tokens.mjs
 *
 * Deterministic Tier 1 structural consistency check between `src/utils/design-tokens.ts`,
 * `tailwind.config.ts`, and `src/app/globals.css`.
 * Verifies token parity and format without hardcoding literal hex/px values.
 *
 * CLI usage:
 *   node verifications/tier1/a11y/check-design-tokens.mjs [--root=.] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CSS_COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|hsla?\([^)]+\)|oklch\([^)]+\))$/;
const CSS_LENGTH_RE = /^(?:\d+(?:\.\d+)?(?:px|rem|em|%)|0)$/;

function loadTsModule(filePath, customRequire) {
  const source = fs.readFileSync(filePath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", outputText);
  fn(mod.exports, customRequire, mod, filePath, path.dirname(filePath));
  return mod.exports;
}

function isDesignTokensImport(spec, rootDir, fromFile) {
  if (typeof spec !== "string") return false;
  const cleaned = spec.replace(/\.(?:ts|tsx|js|mjs|cjs)$/, "");
  if (cleaned === "@/utils/design-tokens" || cleaned.endsWith("/utils/design-tokens")) {
    return true;
  }
  if (cleaned.startsWith(".")) {
    const resolved = path.resolve(path.dirname(fromFile), cleaned);
    const target = path.resolve(rootDir, "src/utils/design-tokens");
    return resolved === target;
  }
  return false;
}

export function auditDesignTokens(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const violations = [];
  const add = (rule, file, detail) => violations.push({ rule, file, detail });

  const tokensPath = path.join(root, "src/utils/design-tokens.ts");
  const tailwindPath = path.join(root, "tailwind.config.ts");
  const globalsPath = path.join(root, "src/app/globals.css");

  if (!fs.existsSync(tokensPath) || !fs.existsSync(tailwindPath)) {
    add("design-tokens-missing", "tailwind.config.ts", "Missing src/utils/design-tokens.ts or tailwind.config.ts.");
    return { ok: false, totalViolations: violations.length, violations };
  }

  const designTokensMod = loadTsModule(tokensPath, () => ({}));
  const DESIGN_TOKENS = designTokensMod.DESIGN_TOKENS;
  const tailwindMod = loadTsModule(tailwindPath, (spec) => {
    if (isDesignTokensImport(spec, root, tailwindPath)) return designTokensMod;
    return {};
  });
  const tailwindConfig = tailwindMod.default ?? tailwindMod;

  if (!DESIGN_TOKENS || typeof DESIGN_TOKENS !== "object") {
    add("design-tokens-export", "src/utils/design-tokens.ts", "Missing exported DESIGN_TOKENS object.");
    return { ok: false, totalViolations: violations.length, violations };
  }

  // 1. Color token format + Tailwind parity (must be non-empty)
  const extendColors = tailwindConfig?.theme?.extend?.colors ?? {};
  const tokenColors = DESIGN_TOKENS.colors ?? {};
  if (Object.keys(tokenColors).length === 0) {
    add("design-tokens-non-empty", "src/utils/design-tokens.ts", "DESIGN_TOKENS.colors must not be empty.");
  }
  if (Object.keys(DESIGN_TOKENS.fontFamily ?? {}).length === 0) {
    add("design-tokens-non-empty", "src/utils/design-tokens.ts", "DESIGN_TOKENS.fontFamily must not be empty.");
  }
  if (Object.keys(DESIGN_TOKENS.rounded ?? {}).length === 0) {
    add("design-tokens-non-empty", "src/utils/design-tokens.ts", "DESIGN_TOKENS.rounded must not be empty.");
  }
  if (Object.keys(DESIGN_TOKENS.spacing ?? {}).length === 0) {
    add("design-tokens-non-empty", "src/utils/design-tokens.ts", "DESIGN_TOKENS.spacing must not be empty.");
  }
  for (const [token, val] of Object.entries(tokenColors)) {
    if (typeof val !== "string" || !CSS_COLOR_RE.test(val.trim())) {
      add("design-tokens-color-format", "src/utils/design-tokens.ts", `Color token "${token}" has invalid CSS color value "${val}".`);
    }
    if (extendColors[token] !== val) {
      add("tailwind-color-parity", "tailwind.config.ts", `Tailwind extend.colors["${token}"] ("${extendColors[token]}") does not match DESIGN_TOKENS.colors["${token}"] ("${val}").`);
    }
  }

  // 2. Font family parity
  const extendFonts = tailwindConfig?.theme?.extend?.fontFamily ?? {};
  for (const [key, stack] of Object.entries(DESIGN_TOKENS.fontFamily ?? {})) {
    if (!Array.isArray(stack) || stack.length === 0) {
      add("design-tokens-fonts", "src/utils/design-tokens.ts", `fontFamily["${key}"] must be a non-empty array.`);
      continue;
    }
    if (JSON.stringify(extendFonts[key]) !== JSON.stringify(stack)) {
      add("tailwind-font-parity", "tailwind.config.ts", `Tailwind extend.fontFamily["${key}"] does not match DESIGN_TOKENS.fontFamily["${key}"].`);
    }
  }

  // 3. Border radius parity
  const extendRadius = tailwindConfig?.theme?.extend?.borderRadius ?? {};
  for (const [key, val] of Object.entries(DESIGN_TOKENS.rounded ?? {})) {
    if (typeof val !== "string" || !CSS_LENGTH_RE.test(val.trim())) {
      add("design-tokens-radius-format", "src/utils/design-tokens.ts", `rounded["${key}"] has invalid length "${val}".`);
    }
    if (extendRadius[key] !== val) {
      add("tailwind-radius-parity", "tailwind.config.ts", `Tailwind extend.borderRadius["${key}"] ("${extendRadius[key]}") does not match DESIGN_TOKENS.rounded["${key}"] ("${val}").`);
    }
  }

  // 4. Spacing ds-* prefix parity (must not override default Tailwind spacing keys like md/lg)
  const extendSpacing = tailwindConfig?.theme?.extend?.spacing ?? {};
  for (const [key, val] of Object.entries(DESIGN_TOKENS.spacing ?? {})) {
    if (typeof val !== "string" || !CSS_LENGTH_RE.test(val.trim())) {
      add("design-tokens-spacing-format", "src/utils/design-tokens.ts", `spacing["${key}"] has invalid length "${val}".`);
    }
    if (extendSpacing[`ds-${key}`] !== val) {
      add("tailwind-spacing-parity", "tailwind.config.ts", `Tailwind extend.spacing["ds-${key}"] ("${extendSpacing[`ds-${key}`]}") does not match DESIGN_TOKENS.spacing["${key}"] ("${val}").`);
    }
  }
  for (const reserved of ["sm", "md", "lg", "xl"]) {
    if (extendSpacing[reserved] !== undefined) {
      add("tailwind-spacing-no-override", "tailwind.config.ts", `extend.spacing must not override built-in Tailwind key "${reserved}"; use "ds-${reserved}".`);
    }
  }

  // 5. globals.css structural contract & two-way CSS variable parity check against DESIGN_TOKENS.colors
  if (fs.existsSync(globalsPath)) {
    const globalsCss = fs.readFileSync(globalsPath, "utf8");
    const commentFreeCss = globalsCss.replace(/\/\*[\s\S]*?\*\//g, (c) =>
      c.replace(/[^\n]/g, " "),
    );
    if (!/@theme\b/.test(commentFreeCss)) {
      add("globals-css-theme", "src/app/globals.css", "src/app/globals.css must declare an @theme block.");
    }
    if (!/tabular-nums/.test(commentFreeCss)) {
      add("globals-css-tabular-nums", "src/app/globals.css", "src/app/globals.css must declare tabular-nums for financial numeral alignment.");
    }
    const cssColorVars = new Map();
    const cssVarRe = /--color-([a-z0-9-]+)\s*:\s*([^;]+?)\s*;/g;
    let m;
    while ((m = cssVarRe.exec(commentFreeCss)) !== null) {
      const [, name, rawVal] = m;
      const val = rawVal.trim();
      if (val.startsWith("var(")) continue;
      cssColorVars.set(name, val);
      if (!Object.prototype.hasOwnProperty.call(tokenColors, name)) {
        add(
          "globals-css-orphan-color-token",
          "src/app/globals.css",
          `CSS variable "--color-${name}: ${val}" is not declared in DESIGN_TOKENS.colors.`,
        );
      } else if (tokenColors[name].toLowerCase() !== val.toLowerCase()) {
        add(
          "globals-css-token-drift",
          "src/app/globals.css",
          `CSS variable "--color-${name}: ${val}" drifted from DESIGN_TOKENS.colors["${name}"] ("${tokenColors[name]}").`,
        );
      }
    }
    for (const [colorKey, colorVal] of Object.entries(tokenColors)) {
      if (!cssColorVars.has(colorKey)) {
        add(
          "globals-css-color-missing",
          "src/app/globals.css",
          `Missing CSS variable "--color-${colorKey}: ${colorVal};" in src/app/globals.css (defined in DESIGN_TOKENS.colors).`,
        );
      }
    }

    // 5b. Verify every DESIGN_TOKENS.spacing key is declared in :root as --space-<key>
    //     (parsed from commentFreeCss so commented-out :root blocks cannot mask missing tokens)
    const rootBlockRe = /:root\s*\{([\s\S]*?)\}/g;
    const rootBlocks = [];
    while ((m = rootBlockRe.exec(commentFreeCss)) !== null) {
      rootBlocks.push(m[1]);
    }
    const rootBlock = rootBlocks.join("\n");
    for (const [spaceKey, spaceVal] of Object.entries(DESIGN_TOKENS.spacing ?? {})) {
      const escapedKey = spaceKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const spaceRe = new RegExp(`--space-${escapedKey}\\s*:\\s*([^;]+);`);
      const spaceMatch = rootBlock.match(spaceRe);
      if (!spaceMatch) {
        add(
          "globals-css-spacing-missing",
          "src/app/globals.css",
          `Missing CSS variable "--space-${spaceKey}: ${spaceVal};" in :root (defined in DESIGN_TOKENS.spacing).`,
        );
      } else if (spaceMatch[1].trim() !== spaceVal) {
        add(
          "globals-css-spacing-drift",
          "src/app/globals.css",
          `CSS variable "--space-${spaceKey}: ${spaceMatch[1].trim()}" drifted from DESIGN_TOKENS.spacing["${spaceKey}"] ("${spaceVal}").`,
        );
      }
    }

    // 5c. Ban hardcoded raw #hex color literals in CSS property values outside :root and @theme blocks
    const withoutTokenBlocks = commentFreeCss
      .replace(/:root\s*\{[\s\S]*?\}/g, (b) => b.replace(/[^\n]/g, " "))
      .replace(/@theme(?:\s+inline)?\s*\{[\s\S]*?\}/g, (b) => b.replace(/[^\n]/g, " "));
    const rawHexRe = /:\s*[^;{}\n]*?(#[0-9a-fA-F]{3,8})\b/g;
    while ((m = rawHexRe.exec(withoutTokenBlocks)) !== null) {
      const hexLiteral = m[1];
      const line = withoutTokenBlocks.slice(0, m.index).split("\n").length;
      add(
        "globals-css-hardcoded-hex",
        "src/app/globals.css",
        `Hardcoded color literal "${hexLiteral}" at line ${line}; reference a design token via var(--color-...) instead.`,
      );
    }
  } else {
    add("globals-css-missing", "src/app/globals.css", "src/app/globals.css does not exist.");
  }

  return { ok: violations.length === 0, totalViolations: violations.length, violations };
}

function main() {
  const args = process.argv.slice(2);
  let rootDir = process.cwd();
  let json = false;
  for (const arg of args) {
    if (arg === "--json") json = true;
    else if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
  }
  const result = auditDesignTokens(rootDir);
  if (json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (result.ok) {
    process.stdout.write("[tier1:design-tokens] PASS — design tokens, Tailwind config, and CSS variables are structurally consistent.\n");
  } else {
    process.stdout.write(`[tier1:design-tokens] FAIL — ${result.totalViolations} violation(s):\n`);
    for (const v of result.violations) {
      process.stdout.write(`  - [${v.rule}] ${v.file}: ${v.detail}\n`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
