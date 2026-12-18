#!/usr/bin/env node
/**
 * verifications/tier1/a11y/check-design-tokens.mjs
 *
 * Deterministic Tier 1 structural consistency check between `src/utils/design-tokens.ts`,
 * `tailwind.config.ts`, and `src/app/globals.css`.
 * Verifies token parity and format without hardcoding literal hex/px values.
 *
 * SECURITY (C-03 / SCN-48): Uses pure static TypeScript AST evaluation ONLY —
 * NEVER executes untrusted PR code via `new Function()`, `eval()`, `vm`, or `import()`.
 *
 * CLI usage:
 *   node verifications/tier1/a11y/check-design-tokens.mjs [--root=.] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CSS_COLOR_RE =
  /^(?:#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|hsla?\([^)]+\)|oklch\([^)]+\))$/;
const CSS_LENGTH_RE = /^(?:\d+(?:\.\d+)?(?:px|rem|em|%)|0)$/;

const UNRESOLVABLE = Symbol("UNRESOLVABLE");

function unwrapStaticExpr(node) {
  let cur = node;
  while (cur) {
    if (
      ts.isParenthesizedExpression(cur) ||
      ts.isAsExpression(cur) ||
      ts.isSatisfiesExpression(cur) ||
      ts.isNonNullExpression(cur) ||
      ts.isTypeAssertionExpression(cur)
    ) {
      cur = cur.expression;
    } else {
      break;
    }
  }
  return cur;
}

function getPropertyKeyName(nameNode, scope) {
  if (!nameNode) return UNRESOLVABLE;
  if (
    ts.isIdentifier(nameNode) ||
    ts.isStringLiteral(nameNode) ||
    ts.isNoSubstitutionTemplateLiteral(nameNode) ||
    ts.isNumericLiteral(nameNode)
  ) {
    return nameNode.text;
  }
  if (ts.isComputedPropertyName(nameNode)) {
    const val = evaluateStaticNode(nameNode.expression, scope);
    return val === UNRESOLVABLE ? UNRESOLVABLE : String(val);
  }
  return UNRESOLVABLE;
}

/**
 * Pure static AST evaluator supporting only literals, arrays, objects, spreads,
 * template strings, property lookups, and the canonical `Object.fromEntries(Object.entries(x).map(([k, v]) => [`prefix-${k}`, v]))`
 * helper pattern used in Tailwind spacing token mapping.
 * Never executes arbitrary user/PR code.
 */
function evaluateStaticNode(rawNode, scope) {
  const node = unwrapStaticExpr(rawNode);
  if (!node) return UNRESOLVABLE;

  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isNumericLiteral(node)) {
    return Number(node.text);
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (node.kind === ts.SyntaxKind.UndefinedKeyword) return undefined;

  if (ts.isPrefixUnaryExpression(node)) {
    const val = evaluateStaticNode(node.operand, scope);
    if (val === UNRESOLVABLE) return UNRESOLVABLE;
    if (node.operator === ts.SyntaxKind.MinusToken && typeof val === "number")
      return -val;
    if (node.operator === ts.SyntaxKind.PlusToken && typeof val === "number")
      return +val;
    if (node.operator === ts.SyntaxKind.ExclamationToken) return !val;
    return UNRESOLVABLE;
  }

  if (ts.isTemplateExpression(node)) {
    let out = node.head.text;
    for (const span of node.templateSpans) {
      const part = evaluateStaticNode(span.expression, scope);
      if (part === UNRESOLVABLE) return UNRESOLVABLE;
      out += String(part) + span.literal.text;
    }
    return out;
  }

  if (ts.isIdentifier(node)) {
    if (Object.prototype.hasOwnProperty.call(scope, node.text)) {
      return scope[node.text];
    }
    return UNRESOLVABLE;
  }

  if (ts.isPropertyAccessExpression(node)) {
    const base = evaluateStaticNode(node.expression, scope);
    if (
      base &&
      typeof base === "object" &&
      Object.prototype.hasOwnProperty.call(base, node.name.text)
    ) {
      return base[node.name.text];
    }
    return UNRESOLVABLE;
  }

  if (ts.isElementAccessExpression(node)) {
    const base = evaluateStaticNode(node.expression, scope);
    const key = evaluateStaticNode(node.argumentExpression, scope);
    if (
      base &&
      typeof base === "object" &&
      key !== UNRESOLVABLE &&
      Object.prototype.hasOwnProperty.call(base, key)
    ) {
      return base[key];
    }
    return UNRESOLVABLE;
  }

  if (ts.isArrayLiteralExpression(node)) {
    const out = [];
    for (const el of node.elements) {
      if (ts.isSpreadElement(el)) {
        const spreadVal = evaluateStaticNode(el.expression, scope);
        if (!Array.isArray(spreadVal)) return UNRESOLVABLE;
        out.push(...spreadVal);
      } else {
        const val = evaluateStaticNode(el, scope);
        if (val === UNRESOLVABLE) return UNRESOLVABLE;
        out.push(val);
      }
    }
    return out;
  }

  if (ts.isObjectLiteralExpression(node)) {
    const out = Object.create(null);
    for (const prop of node.properties) {
      if (ts.isSpreadAssignment(prop)) {
        const spreadVal = evaluateStaticNode(prop.expression, scope);
        if (
          !spreadVal ||
          typeof spreadVal !== "object" ||
          Array.isArray(spreadVal)
        ) {
          continue;
        }
        Object.assign(out, spreadVal);
      } else if (ts.isPropertyAssignment(prop)) {
        const key = getPropertyKeyName(prop.name, scope);
        if (key === UNRESOLVABLE) continue;
        const val = evaluateStaticNode(prop.initializer, scope);
        if (val !== UNRESOLVABLE) {
          out[key] = val;
        }
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const key = prop.name.text;
        if (Object.prototype.hasOwnProperty.call(scope, key)) {
          out[key] = scope[key];
        }
      }
    }
    return out;
  }

  // Support static Object.fromEntries(Object.entries(obj).map(([k, v]) => [`ds-${k}`, v]))
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === "Object" &&
    node.expression.name.text === "fromEntries" &&
    node.arguments.length === 1
  ) {
    const entriesExpr = unwrapStaticExpr(node.arguments[0]);
    if (
      entriesExpr &&
      ts.isCallExpression(entriesExpr) &&
      ts.isPropertyAccessExpression(entriesExpr.expression) &&
      entriesExpr.expression.name.text === "map" &&
      entriesExpr.arguments.length >= 1
    ) {
      const targetCall = unwrapStaticExpr(entriesExpr.expression.expression);
      const mapCb = unwrapStaticExpr(entriesExpr.arguments[0]);
      if (
        targetCall &&
        ts.isCallExpression(targetCall) &&
        ts.isPropertyAccessExpression(targetCall.expression) &&
        ts.isIdentifier(targetCall.expression.expression) &&
        targetCall.expression.expression.text === "Object" &&
        targetCall.expression.name.text === "entries" &&
        targetCall.arguments.length === 1 &&
        mapCb &&
        ts.isArrowFunction(mapCb) &&
        !ts.isBlock(mapCb.body) &&
        mapCb.parameters.length >= 1
      ) {
        const sourceObj = evaluateStaticNode(targetCall.arguments[0], scope);
        if (
          sourceObj &&
          typeof sourceObj === "object" &&
          !Array.isArray(sourceObj)
        ) {
          const p0 = mapCb.parameters[0].name;
          if (ts.isArrayBindingPattern(p0) && p0.elements.length >= 2) {
            const kName =
              ts.isBindingElement(p0.elements[0]) &&
              ts.isIdentifier(p0.elements[0].name)
                ? p0.elements[0].name.text
                : null;
            const vName =
              ts.isBindingElement(p0.elements[1]) &&
              ts.isIdentifier(p0.elements[1].name)
                ? p0.elements[1].name.text
                : null;
            if (kName && vName) {
              const out = Object.create(null);
              for (const [k, v] of Object.entries(sourceObj)) {
                const localScope = Object.assign(Object.create(null), scope, {
                  [kName]: k,
                  [vName]: v,
                });
                const pair = evaluateStaticNode(mapCb.body, localScope);
                if (Array.isArray(pair) && pair.length >= 2) {
                  out[String(pair[0])] = pair[1];
                }
              }
              return out;
            }
          }
        }
      }
    }
  }

  return UNRESOLVABLE;
}

function isDesignTokensImport(spec, rootDir, fromFile) {
  if (typeof spec !== "string") return false;
  const cleaned = spec.replace(/\.(?:ts|tsx|js|mjs|cjs)$/, "");
  if (
    cleaned === "@/utils/design-tokens" ||
    cleaned.endsWith("/utils/design-tokens")
  ) {
    return true;
  }
  if (cleaned.startsWith(".")) {
    const resolved = path.resolve(path.dirname(fromFile), cleaned);
    const target = path.resolve(rootDir, "src/utils/design-tokens");
    return resolved === target;
  }
  return false;
}

function parseStaticTsExports(filePath, rootDir, externalModules = {}) {
  const source = fs.readFileSync(filePath, "utf8");
  const sf = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

  const scope = Object.create(null);
  const exportsObj = Object.create(null);

  // Bind imported symbols from statically-evaluated sibling modules (e.g., DESIGN_TOKENS)
  for (const stmt of sf.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const spec = stmt.moduleSpecifier.text;
      let modExports = null;
      if (
        isDesignTokensImport(spec, rootDir, filePath) &&
        externalModules.designTokens
      ) {
        modExports = externalModules.designTokens;
      }
      if (!modExports || !stmt.importClause) continue;
      if (
        stmt.importClause.name &&
        Object.prototype.hasOwnProperty.call(modExports, "default")
      ) {
        scope[stmt.importClause.name.text] = modExports.default;
      }
      const nb = stmt.importClause.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) {
        scope[nb.name.text] = modExports;
      } else if (nb && ts.isNamedImports(nb)) {
        for (const el of nb.elements) {
          const orig = el.propertyName ? el.propertyName.text : el.name.text;
          if (Object.prototype.hasOwnProperty.call(modExports, orig)) {
            scope[el.name.text] = modExports[orig];
          }
        }
      }
    }
  }

  // Evaluate top-level variable statements and export assignments statically
  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      const isExported = Boolean(
        stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
      );
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
        const val = evaluateStaticNode(decl.initializer, scope);
        if (val !== UNRESOLVABLE) {
          scope[decl.name.text] = val;
          if (isExported) {
            exportsObj[decl.name.text] = val;
          }
        }
      }
    } else if (
      ts.isExportAssignment(stmt) &&
      !stmt.isExportEquals &&
      stmt.expression
    ) {
      const val = evaluateStaticNode(stmt.expression, scope);
      if (val !== UNRESOLVABLE) {
        exportsObj.default = val;
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      !stmt.moduleSpecifier &&
      stmt.exportClause &&
      ts.isNamedExports(stmt.exportClause)
    ) {
      for (const el of stmt.exportClause.elements) {
        const local = el.propertyName ? el.propertyName.text : el.name.text;
        const exported = el.name.text;
        if (Object.prototype.hasOwnProperty.call(scope, local)) {
          exportsObj[exported] = scope[local];
        }
      }
    }
  }

  return exportsObj;
}

export function auditDesignTokens(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const violations = [];
  const add = (rule, file, detail) => violations.push({ rule, file, detail });

  const tokensPath = path.join(root, "src/utils/design-tokens.ts");
  const tailwindPath = path.join(root, "tailwind.config.ts");
  const globalsPath = path.join(root, "src/app/globals.css");

  if (!fs.existsSync(tokensPath) || !fs.existsSync(tailwindPath)) {
    add(
      "design-tokens-missing",
      "tailwind.config.ts",
      "Missing src/utils/design-tokens.ts or tailwind.config.ts.",
    );
    return { ok: false, totalViolations: violations.length, violations };
  }

  const designTokensMod = parseStaticTsExports(tokensPath, root);
  const DESIGN_TOKENS = designTokensMod.DESIGN_TOKENS;
  const tailwindMod = parseStaticTsExports(tailwindPath, root, {
    designTokens: designTokensMod,
  });
  const tailwindConfig = tailwindMod.default ?? tailwindMod;

  if (!DESIGN_TOKENS || typeof DESIGN_TOKENS !== "object") {
    add(
      "design-tokens-export",
      "src/utils/design-tokens.ts",
      "Missing statically-analyzable exported DESIGN_TOKENS object.",
    );
    return { ok: false, totalViolations: violations.length, violations };
  }

  // 1. Color token format + Tailwind parity (must be non-empty)
  const extendColors = tailwindConfig?.theme?.extend?.colors ?? {};
  const tokenColors = DESIGN_TOKENS.colors ?? {};
  if (Object.keys(tokenColors).length === 0) {
    add(
      "design-tokens-non-empty",
      "src/utils/design-tokens.ts",
      "DESIGN_TOKENS.colors must not be empty.",
    );
  }
  if (Object.keys(DESIGN_TOKENS.fontFamily ?? {}).length === 0) {
    add(
      "design-tokens-non-empty",
      "src/utils/design-tokens.ts",
      "DESIGN_TOKENS.fontFamily must not be empty.",
    );
  }
  if (Object.keys(DESIGN_TOKENS.rounded ?? {}).length === 0) {
    add(
      "design-tokens-non-empty",
      "src/utils/design-tokens.ts",
      "DESIGN_TOKENS.rounded must not be empty.",
    );
  }
  if (Object.keys(DESIGN_TOKENS.spacing ?? {}).length === 0) {
    add(
      "design-tokens-non-empty",
      "src/utils/design-tokens.ts",
      "DESIGN_TOKENS.spacing must not be empty.",
    );
  }
  for (const [token, val] of Object.entries(tokenColors)) {
    if (typeof val !== "string" || !CSS_COLOR_RE.test(val.trim())) {
      add(
        "design-tokens-color-format",
        "src/utils/design-tokens.ts",
        `Color token "${token}" has invalid CSS color value "${val}".`,
      );
    }
    if (extendColors[token] !== val) {
      add(
        "tailwind-color-parity",
        "tailwind.config.ts",
        `Tailwind extend.colors["${token}"] ("${extendColors[token]}") does not match DESIGN_TOKENS.colors["${token}"] ("${val}").`,
      );
    }
  }

  // 2. Font family parity
  const extendFonts = tailwindConfig?.theme?.extend?.fontFamily ?? {};
  for (const [key, stack] of Object.entries(DESIGN_TOKENS.fontFamily ?? {})) {
    if (!Array.isArray(stack) || stack.length === 0) {
      add(
        "design-tokens-fonts",
        "src/utils/design-tokens.ts",
        `fontFamily["${key}"] must be a non-empty array.`,
      );
      continue;
    }
    if (JSON.stringify(extendFonts[key]) !== JSON.stringify(stack)) {
      add(
        "tailwind-font-parity",
        "tailwind.config.ts",
        `Tailwind extend.fontFamily["${key}"] does not match DESIGN_TOKENS.fontFamily["${key}"].`,
      );
    }
  }

  // 3. Border radius parity
  const extendRadius = tailwindConfig?.theme?.extend?.borderRadius ?? {};
  for (const [key, val] of Object.entries(DESIGN_TOKENS.rounded ?? {})) {
    if (typeof val !== "string" || !CSS_LENGTH_RE.test(val.trim())) {
      add(
        "design-tokens-radius-format",
        "src/utils/design-tokens.ts",
        `rounded["${key}"] has invalid length "${val}".`,
      );
    }
    if (extendRadius[key] !== val) {
      add(
        "tailwind-radius-parity",
        "tailwind.config.ts",
        `Tailwind extend.borderRadius["${key}"] ("${extendRadius[key]}") does not match DESIGN_TOKENS.rounded["${key}"] ("${val}").`,
      );
    }
  }

  // 4. Spacing ds-* prefix parity (must not override default Tailwind spacing keys like md/lg)
  const extendSpacing = tailwindConfig?.theme?.extend?.spacing ?? {};
  for (const [key, val] of Object.entries(DESIGN_TOKENS.spacing ?? {})) {
    if (typeof val !== "string" || !CSS_LENGTH_RE.test(val.trim())) {
      add(
        "design-tokens-spacing-format",
        "src/utils/design-tokens.ts",
        `spacing["${key}"] has invalid length "${val}".`,
      );
    }
    if (extendSpacing[`ds-${key}`] !== val) {
      add(
        "tailwind-spacing-parity",
        "tailwind.config.ts",
        `Tailwind extend.spacing["ds-${key}"] ("${extendSpacing[`ds-${key}`]}") does not match DESIGN_TOKENS.spacing["${key}"] ("${val}").`,
      );
    }
  }
  for (const reserved of ["sm", "md", "lg", "xl"]) {
    if (extendSpacing[reserved] !== undefined) {
      add(
        "tailwind-spacing-no-override",
        "tailwind.config.ts",
        `extend.spacing must not override built-in Tailwind key "${reserved}"; use "ds-${reserved}".`,
      );
    }
  }

  // 5. globals.css structural contract & two-way CSS variable parity check against DESIGN_TOKENS.colors
  if (fs.existsSync(globalsPath)) {
    const globalsCss = fs.readFileSync(globalsPath, "utf8");
    const commentFreeCss = globalsCss.replace(/\/\*[\s\S]*?\*\//g, (c) =>
      c.replace(/[^\n]/g, " "),
    );
    if (!/@theme\b/.test(commentFreeCss)) {
      add(
        "globals-css-theme",
        "src/app/globals.css",
        "src/app/globals.css must declare an @theme block.",
      );
    }
    if (!/tabular-nums/.test(commentFreeCss)) {
      add(
        "globals-css-tabular-nums",
        "src/app/globals.css",
        "src/app/globals.css must declare tabular-nums for financial numeral alignment.",
      );
    }
    const cssColorVars = new Map();
    const seenColorDecls = new Map();
    const walkCssFiles = (dir, out = []) => {
      if (!fs.existsSync(dir)) return out;
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name.startsWith(".") || ent.name === "node_modules") continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walkCssFiles(full, out);
        else if (ent.isFile() && ent.name.endsWith(".css")) out.push(full);
      }
      return out.sort();
    };
    const allCssFiles = walkCssFiles(path.join(root, "src"));
    const cssVarRe = /--color-([a-z0-9-]+)\s*:\s*([^;]+?)\s*;/g;
    const functionalColorRe =
      /:\s*[^;{}]*?\b((?:rgba?|hsla?|oklch|color-mix)\s*\([^)]*\))/gi;
    let m;

    for (const cssFilePath of allCssFiles) {
      const cssRel = path.relative(root, cssFilePath).split(path.sep).join("/");
      const rawCss = fs.readFileSync(cssFilePath, "utf8");
      const cleanCss = rawCss.replace(/\/\*[\s\S]*?\*\//g, (c) =>
        c.replace(/[^\n]/g, " "),
      );

      cssVarRe.lastIndex = 0;
      while ((m = cssVarRe.exec(cleanCss)) !== null) {
        const [, name, rawVal] = m;
        const val = rawVal.trim();
        if (seenColorDecls.has(name)) {
          add(
            "css-duplicate-color-token",
            cssRel,
            `Duplicate "--color-${name}" declaration in ${cssRel} (already declared in ${seenColorDecls.get(name)}); token shadowing is forbidden.`,
          );
        } else {
          seenColorDecls.set(name, cssRel);
        }

        if (val.startsWith("var(")) {
          const refMatch = val.match(/^var\(\s*--color-([a-z0-9-]+)\s*\)$/);
          if (
            !refMatch ||
            !Object.prototype.hasOwnProperty.call(tokenColors, refMatch[1])
          ) {
            add(
              "globals-css-token-drift",
              cssRel,
              `CSS variable "--color-${name}: ${val}" references a non-token variable; only canonical DESIGN_TOKENS.colors values or var(--color-<token>) aliases are allowed.`,
            );
          } else {
            cssColorVars.set(name, tokenColors[refMatch[1]]);
          }
          continue;
        }
        cssColorVars.set(name, val);
        if (!Object.prototype.hasOwnProperty.call(tokenColors, name)) {
          add(
            "globals-css-orphan-color-token",
            cssRel,
            `CSS variable "--color-${name}: ${val}" is not declared in DESIGN_TOKENS.colors.`,
          );
        } else if (tokenColors[name].toLowerCase() !== val.toLowerCase()) {
          add(
            "globals-css-token-drift",
            cssRel,
            `CSS variable "--color-${name}: ${val}" drifted from DESIGN_TOKENS.colors["${name}"] ("${tokenColors[name]}").`,
          );
        }
      }

      // Ban raw #hex and functional colors (rgb/rgba/hsl/hsla/oklch/color-mix) outside :root and @theme blocks across all src/**/*.css
      const strippedBlocks =
        cssRel === "src/app/globals.css"
          ? cleanCss
              .replace(/:root\s*\{[\s\S]*?\}/g, (b) => b.replace(/[^\n]/g, " "))
              .replace(/@theme(?:\s+inline)?\s*\{[\s\S]*?\}/g, (b) =>
                b.replace(/[^\n]/g, " "),
              )
          : cleanCss;
      if (cssRel !== "src/app/globals.css") {
        const extraHexRe = /:\s*[^;{}]*?(#[0-9a-fA-F]{3,8})\b/g;
        let hm;
        while ((hm = extraHexRe.exec(strippedBlocks)) !== null) {
          const line = strippedBlocks.slice(0, hm.index).split("\n").length;
          add(
            "globals-css-hardcoded-hex",
            cssRel,
            `Hardcoded color literal "${hm[1]}" at line ${line}; reference a design token via var(--color-...) instead.`,
          );
        }
      }
      functionalColorRe.lastIndex = 0;
      let fm;
      while ((fm = functionalColorRe.exec(strippedBlocks)) !== null) {
        const line = strippedBlocks.slice(0, fm.index).split("\n").length;
        add(
          "css-hardcoded-functional-color",
          cssRel,
          `Hardcoded functional color "${fm[1]}" at line ${line}; reference a design token via var(--color-...) instead.`,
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
    const rootBlockRe = /:root\s*\{([\s\S]*?)\}/g;
    const rootBlocks = [];
    while ((m = rootBlockRe.exec(commentFreeCss)) !== null) {
      rootBlocks.push(m[1]);
    }
    const rootBlock = rootBlocks.join("\n");
    for (const [spaceKey, spaceVal] of Object.entries(
      DESIGN_TOKENS.spacing ?? {},
    )) {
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
      .replace(/@theme(?:\s+inline)?\s*\{[\s\S]*?\}/g, (b) =>
        b.replace(/[^\n]/g, " "),
      );
    const rawHexRe = /:\s*[^;{}]*?(#[0-9a-fA-F]{3,8})\b/g;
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
    add(
      "globals-css-missing",
      "src/app/globals.css",
      "src/app/globals.css does not exist.",
    );
  }

  return {
    ok: violations.length === 0,
    totalViolations: violations.length,
    violations,
  };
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
    process.stdout.write(
      "[tier1:design-tokens] PASS — design tokens, Tailwind config, and CSS variables are structurally consistent.\n",
    );
  } else {
    process.stdout.write(
      `[tier1:design-tokens] FAIL — ${result.totalViolations} violation(s):\n`,
    );
    for (const v of result.violations) {
      process.stdout.write(`  - [${v.rule}] ${v.file}: ${v.detail}\n`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
