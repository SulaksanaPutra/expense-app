#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-layer-boundaries.mjs
 *
 * Deterministic Tier 1 architecture layer-boundary audit for LedgerSplit (ADR-0010 + Phase 1C).
 * Uses only Node built-ins (Node 18+ compatible) with zero external installs.
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-layer-boundaries.mjs [--root=.] [--json] [--rule=<ruleId>] [--path=<prefix1,prefix2>]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);

function walkSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".next" ||
      entry.name === "out" ||
      entry.name === "build" ||
      entry.name === "coverage"
    ) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(fullPath, out);
    } else if (
      entry.isFile() &&
      CODE_EXTENSIONS.has(path.extname(entry.name))
    ) {
      out.push(fullPath);
    }
  }
  return out;
}

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).replace(/\\/g, "/");
}

function stripComments(source) {
  let out = "";
  let i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        if (source[i] === "\\" && i + 1 < len) {
          out += source[i] + source[i + 1];
          i += 2;
          continue;
        }
        out += source[i];
        const ended = source[i] === quote;
        i += 1;
        if (ended) break;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < len && source[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        out += source[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i < len) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function extractImportSpecifiers(content) {
  const clean = stripComments(content);
  const specifiers = [];
  const patterns = [
    /(?:^|\n)\s*import\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g,
    /(?:^|\n)\s*export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s+from\s+["']([^"']+)["']/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    let match;
    while ((match = re.exec(clean)) !== null) {
      specifiers.push(match[1]);
    }
  }
  return specifiers;
}

function extractNamedImportsFromModule(content, modulePatternStr) {
  const names = [];
  const re = new RegExp(
    `import\\s+(?:type\\s+)?\\{([^}]*)\\}\\s+from\\s+["']${modulePatternStr}["']`,
    "g",
  );
  let match;
  while ((match = re.exec(content)) !== null) {
    const inner = match[1];
    for (const part of inner.split(",")) {
      const cleaned = part
        .replace(/\btype\b/g, "")
        .trim()
        .split(/\s+as\s+/)[0]
        .trim();
      if (cleaned) names.push(cleaned);
    }
  }
  return names;
}

function extractNamedDtoImports(content) {
  return extractNamedImportsFromModule(content, "@/dto(?:/[^\"']*)?");
}

const ZOD_SCHEMA_BUILDERS = new Set([
  "object",
  "string",
  "number",
  "enum",
  "array",
  "boolean",
  "coerce",
  "union",
  "literal",
  "record",
  "tuple",
  "discriminatedUnion",
  "nativeEnum",
  "bigint",
  "date",
  "unknown",
  "any",
  "never",
  "null",
  "undefined",
  "void",
  "set",
  "map",
  "intersection",
  "lazy",
  "custom",
  "instanceof",
  "preprocess",
]);

function getTsScriptKind(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".ts" || ext === ".mts" || ext === ".cts")
    return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

/**
 * Pure TypeScript AST inspection for Zod imports and schema builder calls.
 * Immune to comments and string literals, while catching `import * as Z from "zod"`,
 * aliased imports (`import { z as s }`), direct builder imports (`import { object }`),
 * and `require("zod")` / dynamic `import("zod")`.
 */
function inspectZodUsage(relPath, content, existingSf = null) {
  const sf =
    existingSf ||
    ts.createSourceFile(
      relPath,
      content,
      ts.ScriptTarget.Latest,
      true,
      getTsScriptKind(relPath),
    );
  const imports = [];
  const namespaceAliases = new Set();
  const directBuilderAliases = new Set();
  const schemaCalls = [];
  let hasZodValidationDefaultHook = false;

  const isZodSpec = (spec) => spec === "zod" || spec.startsWith("zod/");

  for (const stmt of sf.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const spec = stmt.moduleSpecifier.text;
      if (!isZodSpec(spec)) continue;
      const clause = stmt.importClause;
      const isTypeOnly = Boolean(clause?.isTypeOnly);
      imports.push({ specifier: spec, isTypeOnly });
      if (!clause || isTypeOnly) continue;
      if (clause.name) {
        namespaceAliases.add(clause.name.text);
      }
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          namespaceAliases.add(clause.namedBindings.name.text);
        } else if (ts.isNamedImports(clause.namedBindings)) {
          for (const el of clause.namedBindings.elements) {
            if (el.isTypeOnly) continue;
            const importedName = (el.propertyName || el.name).text;
            const localName = el.name.text;
            if (importedName === "z" || importedName === "default") {
              namespaceAliases.add(localName);
            } else if (ZOD_SCHEMA_BUILDERS.has(importedName)) {
              directBuilderAliases.add(localName);
            }
          }
        }
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier) &&
      isZodSpec(stmt.moduleSpecifier.text)
    ) {
      imports.push({
        specifier: stmt.moduleSpecifier.text,
        isTypeOnly: Boolean(stmt.isTypeOnly),
      });
    }
  }

  const walk = (node) => {
    // Dynamic import("zod")
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      isZodSpec(node.arguments[0].text)
    ) {
      imports.push({ specifier: node.arguments[0].text, isTypeOnly: false });
    }

    // require("zod")
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require" &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      isZodSpec(node.arguments[0].text)
    ) {
      imports.push({ specifier: node.arguments[0].text, isTypeOnly: false });
      const parent = node.parent;
      if (parent && ts.isVariableDeclaration(parent)) {
        if (ts.isIdentifier(parent.name)) {
          namespaceAliases.add(parent.name.text);
        } else if (ts.isObjectBindingPattern(parent.name)) {
          for (const el of parent.name.elements) {
            if (!ts.isIdentifier(el.name)) continue;
            const propName =
              el.propertyName && ts.isIdentifier(el.propertyName)
                ? el.propertyName.text
                : el.name.text;
            if (propName === "z" || propName === "default") {
              namespaceAliases.add(el.name.text);
            } else if (ZOD_SCHEMA_BUILDERS.has(propName)) {
              directBuilderAliases.add(el.name.text);
            }
          }
        }
      }
    }

    if (ts.isIdentifier(node) && node.text === "zodValidationDefaultHook") {
      hasZodValidationDefaultHook = true;
    }

    // Schema builder call expressions: z.object(...), Z.string(...), Z.z.object(...), z.coerce.number(...), object(...)
    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      if (ts.isIdentifier(expr) && directBuilderAliases.has(expr.text)) {
        schemaCalls.push(node.getText(sf));
      } else if (ts.isPropertyAccessExpression(expr)) {
        const method = expr.name.text;
        const recv = expr.expression;
        if (
          ts.isIdentifier(recv) &&
          namespaceAliases.has(recv.text) &&
          ZOD_SCHEMA_BUILDERS.has(method)
        ) {
          schemaCalls.push(node.getText(sf));
        } else if (
          ts.isPropertyAccessExpression(recv) &&
          ts.isIdentifier(recv.expression) &&
          namespaceAliases.has(recv.expression.text) &&
          (recv.name.text === "z" || recv.name.text === "coerce") &&
          ZOD_SCHEMA_BUILDERS.has(method)
        ) {
          schemaCalls.push(node.getText(sf));
        }
      }
    }

    ts.forEachChild(node, walk);
  };

  walk(sf);

  return {
    sourceFile: sf,
    imports,
    namespaceAliases,
    directBuilderAliases,
    schemaCalls,
    hasZodValidationDefaultHook,
  };
}

function isUseClientFile(content) {
  let i = 0;
  const len = content.length;
  while (i < len) {
    const ch = content[i];
    if (
      ch === " " ||
      ch === "\t" ||
      ch === "\n" ||
      ch === "\r" ||
      /\s/.test(ch)
    ) {
      i += 1;
      continue;
    }
    if (ch === "/" && i + 1 < len) {
      const next = content[i + 1];
      if (next === "/") {
        const nl = content.indexOf("\n", i + 2);
        if (nl === -1) return false;
        i = nl + 1;
        continue;
      }
      if (next === "*") {
        const close = content.indexOf("*/", i + 2);
        if (close === -1) return false;
        i = close + 2;
        continue;
      }
    }
    break;
  }
  return (
    content.startsWith('"use client"', i) ||
    content.startsWith("'use client'", i)
  );
}

function isColocatedClientPath(rel) {
  return (
    rel.startsWith("src/components/") ||
    /^src\/app\/(?:.*\/)?components\//.test(rel)
  );
}

function extractTypeBlockBody(source, startIndex) {
  const afterEq = source.slice(startIndex);
  const braceIdx = afterEq.indexOf("{");
  const semiIdx = afterEq.indexOf(";");
  if (braceIdx !== -1 && (semiIdx === -1 || braceIdx < semiIdx)) {
    let depth = 0;
    for (let i = braceIdx; i < afterEq.length; i++) {
      if (afterEq[i] === "{") depth += 1;
      else if (afterEq[i] === "}") {
        depth -= 1;
        if (depth === 0) return afterEq.slice(braceIdx, i + 1);
      }
    }
  }
  if (semiIdx !== -1) {
    return afterEq.slice(0, semiIdx);
  }
  return afterEq.slice(0, 400);
}

function extractBalancedParenBlocks(source, callPrefixRe) {
  const blocks = [];
  let match;
  while ((match = callPrefixRe.exec(source)) !== null) {
    const openIdx = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = openIdx; i < source.length; i++) {
      if (source[i] === "(") depth += 1;
      else if (source[i] === ")") {
        depth -= 1;
        if (depth === 0) {
          blocks.push({
            start: match.index,
            end: i + 1,
            text: source.slice(openIdx + 1, i),
          });
          break;
        }
      }
    }
  }
  return blocks;
}

function extractControllerMemberNames(cleanContent) {
  const names = new Set();
  const objRe =
    /\bexport\s+const\s+[A-Za-z0-9_]+Controller\s*=\s*\{([\s\S]*?)\};/g;
  let match;
  while ((match = objRe.exec(cleanContent)) !== null) {
    const body = match[1];
    for (const part of body.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx !== -1) {
        const rhs = trimmed.slice(colonIdx + 1).trim();
        if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(rhs)) {
          names.add(rhs);
        }
      } else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(trimmed)) {
        names.add(trimmed);
      }
    }
  }
  return names;
}

function findMatchingCloseParen(source, openParenIdx) {
  let depth = 0;
  for (let i = openParenIdx; i < source.length; i += 1) {
    if (source[i] === "(") depth += 1;
    else if (source[i] === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function extractControllerFunctions(cleanContent) {
  const controllerMembers = extractControllerMemberNames(cleanContent);
  const fns = [];

  const fnHeadRe =
    /\b(export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(/g;
  let match;
  while ((match = fnHeadRe.exec(cleanContent)) !== null) {
    const isDirectExport = Boolean(match[1]);
    const name = match[2];
    if (!isDirectExport && !controllerMembers.has(name)) continue;
    const openIdx = match.index + match[0].length - 1;
    const closeIdx = findMatchingCloseParen(cleanContent, openIdx);
    if (closeIdx === -1) continue;
    const params = cleanContent.slice(openIdx + 1, closeIdx);
    const afterClose = cleanContent.slice(closeIdx + 1);
    const retMatch = /^\s*:\s*([^{;]+)\{/.exec(afterClose);
    fns.push({ name, params, returnType: retMatch ? retMatch[1] : null });
  }

  const arrowHeadRe =
    /\b(export\s+)?const\s+([A-Za-z0-9_]+)\s*=\s*(?:async\s*)?\(/g;
  while ((match = arrowHeadRe.exec(cleanContent)) !== null) {
    const isDirectExport = Boolean(match[1]);
    const name = match[2];
    if (!isDirectExport && !controllerMembers.has(name)) continue;
    const openIdx = match.index + match[0].length - 1;
    const closeIdx = findMatchingCloseParen(cleanContent, openIdx);
    if (closeIdx === -1) continue;
    const params = cleanContent.slice(openIdx + 1, closeIdx);
    const afterClose = cleanContent.slice(closeIdx + 1);
    const arrowMatch = /^\s*(?::\s*([^\n{;]+?))?\s*=>/.exec(afterClose);
    if (!arrowMatch) continue;
    fns.push({ name, params, returnType: arrowMatch[1] ?? null });
  }

  return fns;
}

/**
 * Runs deterministic layer-boundary checks against `rootDir`.
 *
 * @param {string} rootDir
 * @returns {{ ok: boolean, violations: Array<{ rule: string, file: string, detail: string }> }}
 */
function matchesPathPrefix(fileRel, prefixes) {
  if (!prefixes || prefixes.length === 0) return true;
  const normFile = fileRel.replace(/\\/g, "/").replace(/^\.\//, "");
  return prefixes.some((prefix) => normFile.startsWith(prefix));
}

export function auditLayerBoundaries(rootDir, options = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const srcDir = path.join(resolvedRoot, "src");
  const testsDir = path.join(resolvedRoot, "tests");
  const violations = [];

  const pkgPath = path.join(resolvedRoot, "package.json");

  // 1. Zero browser Supabase client module
  const browserClientPath = path.join(srcDir, "lib", "supabase", "client.ts");
  if (fs.existsSync(browserClientPath)) {
    violations.push({
      rule: "no-browser-supabase-client",
      file: "src/lib/supabase/client.ts",
      detail:
        "Browser Supabase client module src/lib/supabase/client.ts must not exist.",
    });
  }

  // 1b. Required server/middleware Supabase helpers & .env.example contract (when running on full repo)
  if (fs.existsSync(pkgPath)) {
    const requiredFiles = [
      "src/lib/supabase/server.ts",
      "src/lib/supabase/middleware.ts",
      "src/proxy.ts",
      "src/types/database.ts",
      ".env.example",
    ];
    for (const relRequired of requiredFiles) {
      if (!fs.existsSync(path.join(resolvedRoot, relRequired))) {
        violations.push({
          rule: "supabase-server-contract",
          file: relRequired,
          detail: `Required Supabase/environment contract file "${relRequired}" is missing.`,
        });
      }
    }
    const envExamplePath = path.join(resolvedRoot, ".env.example");
    if (fs.existsSync(envExamplePath)) {
      const envExample = fs.readFileSync(envExamplePath, "utf8");
      for (const requiredKey of [
        "NEXT_PUBLIC_SUPABASE_URL=",
        "NEXT_PUBLIC_SUPABASE_ANON_KEY=",
        "SUPABASE_SERVICE_ROLE_KEY=",
      ]) {
        if (!envExample.includes(requiredKey)) {
          violations.push({
            rule: "supabase-server-contract",
            file: ".env.example",
            detail: `.env.example is missing required key "${requiredKey}".`,
          });
        }
      }
    }
  }

  // 2. Top-level src/components/ colocation boundary: subdirectories only, and no feature/route domains
  const appRouteNames = new Set();
  const appDir = path.join(srcDir, "app");
  function collectAppRouteDirs(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (
        entry.name === "api" ||
        entry.name === "components" ||
        entry.name === "hooks" ||
        entry.name === "utils"
      ) {
        continue;
      }
      if (!entry.name.startsWith("(") && !entry.name.startsWith("[")) {
        appRouteNames.add(entry.name);
      }
      collectAppRouteDirs(path.join(dir, entry.name));
    }
  }
  collectAppRouteDirs(appDir);

  const controllerDomainNames = new Set();
  const ctrlDir = path.join(srcDir, "controllers");
  if (fs.existsSync(ctrlDir)) {
    for (const entry of fs.readdirSync(ctrlDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".controller.ts")) {
        const slug = entry.name.slice(0, -".controller.ts".length);
        if (slug !== "shell") controllerDomainNames.add(slug);
      }
    }
  }

  const ALLOWED_COMPONENTS_TOP_DIRS = new Set(["ui", "shared", "shell"]);
  const componentsDir = path.join(srcDir, "components");
  if (fs.existsSync(componentsDir)) {
    for (const entry of fs.readdirSync(componentsDir, {
      withFileTypes: true,
    })) {
      const relEntry = `src/components/${entry.name}`;
      if (!entry.isDirectory()) {
        violations.push({
          rule: "components-colocation-boundary",
          file: relEntry,
          detail: `Unexpected loose file "${relEntry}"; organize shared components into ui/, shared/, or shell/ under src/components/.`,
        });
      } else if (
        appRouteNames.has(entry.name) ||
        controllerDomainNames.has(entry.name)
      ) {
        violations.push({
          rule: "components-colocation-boundary",
          file: relEntry,
          detail: `Feature/route directory "${relEntry}/" is forbidden in global src/components/; colocate route components under src/app/.../${entry.name}/components/.`,
        });
      } else if (!ALLOWED_COMPONENTS_TOP_DIRS.has(entry.name)) {
        violations.push({
          rule: "components-colocation-boundary",
          file: relEntry,
          detail: `Disallowed top-level directory "${relEntry}/" in src/components/; only ui/, shared/, and shell/ are permitted.`,
        });
      } else {
        // Depth-2 enforcement inside src/components/{ui,shared,shell}/
        const allowedSubdirs =
          entry.name === "ui"
            ? new Set(["utils"])
            : new Set(["hooks", "utils"]);
        const bucketDir = path.join(componentsDir, entry.name);
        for (const sub of fs.readdirSync(bucketDir, { withFileTypes: true })) {
          if (!sub.isDirectory()) continue;
          const relSub = `${relEntry}/${sub.name}`;
          if (!allowedSubdirs.has(sub.name)) {
            if (
              appRouteNames.has(sub.name) ||
              controllerDomainNames.has(sub.name)
            ) {
              violations.push({
                rule: "components-colocation-boundary",
                file: relSub,
                detail: `Feature/route subdirectory "${relSub}/" is forbidden inside ${relEntry}/; colocate route components under src/app/.../${sub.name}/components/.`,
              });
            } else {
              violations.push({
                rule: "components-colocation-boundary",
                file: relSub,
                detail: `Disallowed subdirectory "${relSub}/" inside ${relEntry}/; only ${Array.from(allowedSubdirs).join(", ")} are permitted.`,
              });
            }
          } else {
            // Depth-3 enforcement: no nested subdirectories inside hooks/ or utils/
            const subDir = path.join(bucketDir, sub.name);
            for (const nested of fs.readdirSync(subDir, {
              withFileTypes: true,
            })) {
              if (!nested.isDirectory()) continue;
              const relNested = `${relSub}/${nested.name}`;
              violations.push({
                rule: "components-colocation-boundary",
                file: relNested,
                detail: `Nested subdirectory "${relNested}/" is forbidden inside ${relSub}/; keep ${sub.name}/ flat.`,
              });
            }
          }
        }
      }
    }
  }

  // 3. single-api-catchall: src/app/api/[[...route]]/route.ts MUST exist AND be the ONLY file/dir inside src/app/api/
  const apiDir = path.join(srcDir, "app", "api");
  const catchAllRouteFile = path.join(apiDir, "[[...route]]", "route.ts");
  if (!fs.existsSync(catchAllRouteFile)) {
    violations.push({
      rule: "single-api-catchall",
      file: "src/app/api/[[...route]]/route.ts",
      detail:
        "Missing required Hono catch-all entrypoint src/app/api/[[...route]]/route.ts.",
    });
  }
  if (fs.existsSync(apiDir)) {
    for (const entry of fs.readdirSync(apiDir, { withFileTypes: true })) {
      const relEntry = `src/app/api/${entry.name}`;
      if (entry.name !== "[[...route]]" || !entry.isDirectory()) {
        violations.push({
          rule: "single-api-catchall",
          file: relEntry,
          detail: `Unexpected entry "${relEntry}"; src/app/api/ must contain ONLY [[...route]]/route.ts.`,
        });
      } else {
        const catchAllDir = path.join(apiDir, "[[...route]]");
        for (const sub of fs.readdirSync(catchAllDir, {
          withFileTypes: true,
        })) {
          if (sub.name !== "route.ts" || !sub.isFile()) {
            violations.push({
              rule: "single-api-catchall",
              file: `src/app/api/[[...route]]/${sub.name}`,
              detail: `Unexpected entry in src/app/api/[[...route]]/; only route.ts is allowed.`,
            });
          }
        }
      }
    }
  }

  // 3b. no-routes-directory: src/routes/ must not exist at all
  const routesDir = path.join(srcDir, "routes");
  if (fs.existsSync(routesDir)) {
    violations.push({
      rule: "no-routes-directory",
      file: "src/routes",
      detail:
        "src/routes/ directory is forbidden; dispatch directly from src/app/api/[[...route]]/route.ts.",
    });
  }

  // 4. src/utils/ structural rule: flat .ts files only (no subdirectories)
  const utilsDir = path.join(srcDir, "utils");
  if (fs.existsSync(utilsDir)) {
    for (const entry of fs.readdirSync(utilsDir, { withFileTypes: true })) {
      const relEntry = `src/utils/${entry.name}`;
      if (!entry.isFile() || !entry.name.endsWith(".ts")) {
        violations.push({
          rule: "utils-flat-files",
          file: relEntry,
          detail: `Unexpected entry "${relEntry}"; src/utils/ must contain flat pure .ts utility files only.`,
        });
      }
    }
  }

  // 5a. no-non-controller-files: in src/controllers/, only flat *.controller.ts files are allowed (zero subdirectories or helper files)
  if (fs.existsSync(ctrlDir)) {
    for (const entry of fs.readdirSync(ctrlDir, { withFileTypes: true })) {
      const relEntry = `src/controllers/${entry.name}`;
      if (entry.isDirectory()) {
        violations.push({
          rule: "no-non-controller-files",
          file: relEntry,
          detail: `Forbidden controller subdirectory "${relEntry}/"; only flat src/controllers/*.controller.ts files are allowed.`,
        });
      } else if (entry.isFile() && !entry.name.endsWith(".controller.ts")) {
        violations.push({
          rule: "no-non-controller-files",
          file: relEntry,
          detail: `Forbidden non-controller file "${relEntry}"; every file directly under src/controllers/ must end in .controller.ts.`,
        });
      }
    }
  }

  // 5b. no-legacy-service-subdirs: in src/services/, only *.service.ts files are allowed (zero subdirectories)
  const servicesDir = path.join(srcDir, "services");
  if (fs.existsSync(servicesDir)) {
    for (const entry of fs.readdirSync(servicesDir, { withFileTypes: true })) {
      const relEntry = `src/services/${entry.name}`;
      if (entry.isDirectory()) {
        violations.push({
          rule: "no-legacy-service-subdirs",
          file: relEntry,
          detail: `Forbidden service subdirectory "${relEntry}/"; only flat src/services/*.service.ts files are allowed.`,
        });
      } else if (entry.isFile() && !entry.name.endsWith(".service.ts")) {
        violations.push({
          rule: "no-legacy-service-subdirs",
          file: relEntry,
          detail: `Forbidden file "${relEntry}"; every file directly under src/services/ must end in .service.ts.`,
        });
      }
    }
  }

  const srcFiles = walkSourceFiles(srcDir);
  const fileContents = new Map();
  for (const fullPath of srcFiles) {
    fileContents.set(
      toPosixRel(resolvedRoot, fullPath),
      fs.readFileSync(fullPath, "utf8"),
    );
  }

  // Track exported DTO symbols for orphan-export check
  const dtoExports = [];

  for (const [rel, content] of fileContents.entries()) {
    const cleanContent = stripComments(content);
    const specifiers = extractImportSpecifiers(content);

    // 5c. no-routes-directory, dynamic import bypass & ui-primitive-purity
    for (const spec of specifiers) {
      if (spec === "@/routes" || spec.startsWith("@/routes/")) {
        violations.push({
          rule: "no-routes-directory",
          file: rel,
          detail: `Forbidden import "${spec}"; src/routes/ is removed.`,
        });
      }
      if (
        rel.startsWith("src/components/ui/") &&
        (spec === "next/navigation" ||
          spec.startsWith("next/navigation/") ||
          /(?:^|\/)hooks\//.test(spec))
      ) {
        violations.push({
          rule: "ui-primitive-purity",
          file: rel,
          detail: `UI primitive "${rel}" must not import "${spec}"; keep src/components/ui/** pure and routing/hook-free.`,
        });
      }
    }
    if (/\b(?:import|require)\s*\(\s*(?!["'])/.test(cleanContent)) {
      violations.push({
        rule: "no-dynamic-import-bypass",
        file: rel,
        detail:
          "Dynamic non-literal import()/require() is forbidden in src/; use static module specifiers.",
      });
    }

    // 5c-0. no-use-server-actions: ban both module-level and inline function-level "use server" directives across src/**
    {
      const sfUseServer = ts.createSourceFile(
        rel,
        content,
        ts.ScriptTarget.Latest,
        true,
        getTsScriptKind(rel),
      );
      let foundUseServer = false;
      function checkUseServer(node) {
        if (foundUseServer) return;
        if (
          ts.isExpressionStatement(node) &&
          ts.isStringLiteral(node.expression) &&
          node.expression.text === "use server"
        ) {
          foundUseServer = true;
          return;
        }
        ts.forEachChild(node, checkUseServer);
      }
      checkUseServer(sfUseServer);
      if (foundUseServer) {
        violations.push({
          rule: "no-use-server-actions",
          file: rel,
          detail: `Next.js Server Actions ("use server") are forbidden in "${rel}"; route mutations through Hono API routes and controllers.`,
        });
      }
    }

    // 5c-1. no-network-io-in-ui-primitives: forbid fetch, fetchJson*, XMLHttpRequest in src/components/ui/**
    if (rel.startsWith("src/components/ui/")) {
      const sfUi = ts.createSourceFile(
        rel,
        content,
        ts.ScriptTarget.Latest,
        true,
        getTsScriptKind(rel),
      );
      const networkHits = new Set();
      function checkUiNetwork(node) {
        if (ts.isCallExpression(node)) {
          const expr = node.expression;
          if (
            ts.isIdentifier(expr) &&
            (expr.text === "fetch" || /^fetchJson/i.test(expr.text))
          ) {
            networkHits.add(expr.text);
          } else if (
            ts.isPropertyAccessExpression(expr) &&
            (expr.name.text === "fetch" || /^fetchJson/i.test(expr.name.text))
          ) {
            networkHits.add(expr.getText(sfUi));
          } else if (
            ts.isElementAccessExpression(expr) &&
            (ts.isStringLiteral(expr.argumentExpression) ||
              ts.isNoSubstitutionTemplateLiteral(expr.argumentExpression)) &&
            /^(?:fetch|fetchJson|sendBeacon)/i.test(
              expr.argumentExpression.text,
            )
          ) {
            networkHits.add(expr.getText(sfUi));
          }
        } else if (
          ts.isNewExpression(node) &&
          ts.isIdentifier(node.expression) &&
          ["XMLHttpRequest", "Request", "WebSocket", "EventSource"].includes(
            node.expression.text,
          )
        ) {
          networkHits.add(`new ${node.expression.text}()`);
        } else if (ts.isIdentifier(node) && node.text === "XMLHttpRequest") {
          networkHits.add("XMLHttpRequest");
        }
        ts.forEachChild(node, checkUiNetwork);
      }
      checkUiNetwork(sfUi);
      for (const hit of networkHits) {
        violations.push({
          rule: "no-network-io-in-ui-primitives",
          file: rel,
          detail: `Network I/O "${hit}" is forbidden inside presentational UI primitive "${rel}".`,
        });
      }
    }

    // 5c-2. proxy-and-middleware-purity: strict import & response/body/updateSession enforcement for src/proxy.ts & src/middleware.ts
    if (rel === "src/proxy.ts" || rel === "src/middleware.ts") {
      const ALLOWED_PROXY_IMPORTS = new Set([
        "next/server",
        "@/lib/supabase/middleware",
        "@/types/common",
        "@/lib/security/rate-limit",
        "./lib/supabase/middleware",
        "./types/common",
        "./lib/security/rate-limit",
      ]);
      for (const spec of specifiers) {
        if (!ALLOWED_PROXY_IMPORTS.has(spec)) {
          violations.push({
            rule: "proxy-and-middleware-purity",
            file: rel,
            detail: `Forbidden import "${spec}" in "${rel}"; only next/server, @/lib/supabase/middleware, @/types/common, and @/lib/security/rate-limit are allowed.`,
          });
        }
      }
      const sfProxy = ts.createSourceFile(
        rel,
        content,
        ts.ScriptTarget.Latest,
        true,
        getTsScriptKind(rel),
      );
      let hasUnconditionalUpdateSession = false;
      function hasUpdateSessionCall(node) {
        let found = false;
        function walk(n) {
          if (found) return;
          if (
            ts.isIfStatement(n) ||
            ts.isSwitchStatement(n) ||
            ts.isConditionalExpression(n) ||
            ts.isCatchClause(n) ||
            (ts.isBinaryExpression(n) &&
              (n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                n.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
                n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken))
          ) {
            return;
          }
          if (
            ts.isCallExpression(n) &&
            ((ts.isIdentifier(n.expression) &&
              n.expression.text === "updateSession") ||
              (ts.isPropertyAccessExpression(n.expression) &&
                n.expression.name.text === "updateSession"))
          ) {
            found = true;
            return;
          }
          ts.forEachChild(n, walk);
        }
        walk(node);
        return found;
      }
      function inspectProxyNode(node) {
        if (ts.isCallExpression(node)) {
          const expr = node.expression;
          if (ts.isPropertyAccessExpression(expr)) {
            const prop = expr.name.text;
            const objText = expr.expression.getText(sfProxy);
            if (
              (objText === "NextResponse" ||
                objText === "Response" ||
                objText === "globalThis.Response") &&
              prop === "json"
            ) {
              violations.push({
                rule: "proxy-and-middleware-purity",
                file: rel,
                detail: `${objText}.json(...) is forbidden in "${rel}"; proxy/middleware must not act as an API gateway.`,
              });
            }
            if (
              [
                "json",
                "formData",
                "text",
                "arrayBuffer",
                "blob",
                "bytes",
              ].includes(prop)
            ) {
              if (/^(?:req|request)$/i.test(objText)) {
                violations.push({
                  rule: "proxy-and-middleware-purity",
                  file: rel,
                  detail: `${objText}.${prop}() is forbidden in "${rel}"; do not parse request bodies in proxy/middleware.`,
                });
              }
            }
          }
        } else if (
          ts.isNewExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "Response"
        ) {
          let allowedStatus = false;
          const initArg = node.arguments?.[1];
          if (initArg && ts.isObjectLiteralExpression(initArg)) {
            for (const prop of initArg.properties) {
              if (
                ts.isPropertyAssignment(prop) &&
                ts.isIdentifier(prop.name) &&
                prop.name.text === "status" &&
                ts.isNumericLiteral(prop.initializer) &&
                (prop.initializer.text === "429" ||
                  prop.initializer.text === "403")
              ) {
                allowedStatus = true;
              }
            }
          }
          if (!allowedStatus) {
            violations.push({
              rule: "proxy-and-middleware-purity",
              file: rel,
              detail: `new Response(...) in "${rel}" is only allowed for 429/403 security blocks.`,
            });
          }
        }
        if (
          (ts.isFunctionDeclaration(node) || ts.isVariableStatement(node)) &&
          node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        ) {
          let body = null;
          if (ts.isFunctionDeclaration(node) && node.body) {
            body = node.body;
          } else if (ts.isVariableStatement(node)) {
            for (const decl of node.declarationList.declarations) {
              if (
                decl.initializer &&
                (ts.isArrowFunction(decl.initializer) ||
                  ts.isFunctionExpression(decl.initializer)) &&
                ts.isBlock(decl.initializer.body)
              ) {
                body = decl.initializer.body;
              }
            }
          }
          if (body && ts.isBlock(body)) {
            for (const stmt of body.statements) {
              // Top-level statement (not wrapped in IfStatement / SwitchStatement / ConditionalExpression)
              if (
                !ts.isIfStatement(stmt) &&
                !ts.isSwitchStatement(stmt) &&
                hasUpdateSessionCall(stmt)
              ) {
                hasUnconditionalUpdateSession = true;
              }
            }
          }
        }
        ts.forEachChild(node, inspectProxyNode);
      }
      inspectProxyNode(sfProxy);
      if (!hasUnconditionalUpdateSession) {
        violations.push({
          rule: "proxy-and-middleware-purity",
          file: rel,
          detail: `"${rel}" must unconditionally invoke updateSession(request) on every request.`,
        });
      }
    }

    // 5c-bis. no-root-files-in-lib & explicit src/lib/ category allowlist + no-zod-schemas-in-lib
    if (rel.startsWith("src/lib/")) {
      const ALLOWED_LIB_CATEGORIES = new Set([
        "supabase",
        "errors",
        "security",
        "auth",
        "api",
        "validation",
        "transform",
        "llm",
      ]);
      if (/^src\/lib\/[^/]+\.(ts|tsx|mts|cts|js|jsx)$/.test(rel)) {
        violations.push({
          rule: "no-root-files-in-lib",
          file: rel,
          detail: `Loose root-level file "${rel}" is forbidden in src/lib/; move into an allowed category subfolder (${Array.from(ALLOWED_LIB_CATEGORIES).join(", ")}) or src/utils/.`,
        });
      } else {
        const libCategory = rel.slice("src/lib/".length).split("/")[0];
        if (!ALLOWED_LIB_CATEGORIES.has(libCategory)) {
          violations.push({
            rule: "no-root-files-in-lib",
            file: rel,
            detail: `Disallowed src/lib/ category folder "src/lib/${libCategory}/" in "${rel}"; allowed src/lib/ categories are: ${Array.from(ALLOWED_LIB_CATEGORIES).join(", ")}. Move shared pure helpers to src/utils/.`,
          });
        }
      }
      for (const spec of specifiers) {
        if (
          spec === "@/services" ||
          spec.startsWith("@/services/") ||
          spec === "@/controllers" ||
          spec.startsWith("@/controllers/")
        ) {
          violations.push({
            rule: "no-lib-to-services-or-controllers",
            file: rel,
            detail: `src/lib/ module "${rel}" must not import or re-export "${spec}".`,
          });
        }
      }
      const allowZodTypeImport =
        rel === "src/lib/validation/index.ts" ||
        rel.startsWith("src/lib/validation/") ||
        rel === "src/lib/errors/http.ts";
      const zodUsage = inspectZodUsage(rel, content);
      if (!allowZodTypeImport) {
        for (const imp of zodUsage.imports) {
          violations.push({
            rule: "no-zod-schemas-in-lib",
            file: rel,
            detail: `Forbidden zod import "${imp.specifier}" in "${rel}"; Zod schemas must be declared inline inside src/controllers/*.controller.ts.`,
          });
        }
      }
      if (zodUsage.schemaCalls.length > 0) {
        violations.push({
          rule: "no-zod-schemas-in-lib",
          file: rel,
          detail: `Zod schema definition in "${rel}" is forbidden; declare unique request schemas inline inside src/controllers/*.controller.ts.`,
        });
      }
    }

    // 5d. no-validation-in-api-entrypoint & no-manual-error-json-in-catchall
    if (rel === "src/app/api/[[...route]]/route.ts") {
      const zodUsage = inspectZodUsage(rel, content);
      for (const imp of zodUsage.imports) {
        violations.push({
          rule: "no-validation-in-api-entrypoint",
          file: rel,
          detail: `API entrypoint must not import "${imp.specifier}"; Zod validation belongs in src/controllers/*.controller.ts.`,
        });
      }
      if (
        zodUsage.schemaCalls.length > 0 ||
        zodUsage.hasZodValidationDefaultHook
      ) {
        violations.push({
          rule: "no-validation-in-api-entrypoint",
          file: rel,
          detail:
            "API entrypoint must not define Zod schemas or zodValidationDefaultHook; validate inputs inside controllers.",
        });
      }

      const allowedErrorHandlers = extractBalancedParenBlocks(
        cleanContent,
        /\bapp\.(?:onError|notFound)\s*\(/g,
      );
      const manualErrJsonRe =
        /(?:\bc\.json\s*\(\s*\{|\bnew\s+Response\s*\(\s*JSON\.stringify\s*\(\s*\{)[^}]*\berror\s*:/g;
      let errJsonMatch;
      while ((errJsonMatch = manualErrJsonRe.exec(cleanContent)) !== null) {
        const idx = errJsonMatch.index;
        const insideGlobalHandler = allowedErrorHandlers.some(
          (b) => idx >= b.start && idx < b.end,
        );
        if (!insideGlobalHandler) {
          violations.push({
            rule: "no-manual-error-json-in-catchall",
            file: rel,
            detail:
              "Catch-all route must not return manual `c.json({ error: ... })` outside `app.onError`/`app.notFound`; throw typed `AppError` instead.",
          });
        }
      }
    }

    // 5e. Controller hygiene & Zod validation
    if (/^src\/controllers\/[^/]+\.controller\.ts$/.test(rel)) {
      // no-cross-controller-imports
      for (const spec of specifiers) {
        if (/^(?:\.\/|@\/controllers\/)[^/]+\.controller$/.test(spec)) {
          violations.push({
            rule: "no-cross-controller-imports",
            file: rel,
            detail: `Controller must not import sibling controller "${spec}".`,
          });
        }
      }

      const ctrlSf = ts.createSourceFile(
        rel,
        content,
        ts.ScriptTarget.Latest,
        true,
      );
      const localCtrlFns = new Map();
      for (const stmt of ctrlSf.statements) {
        if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
          localCtrlFns.set(stmt.name.text, stmt);
        } else if (ts.isVariableStatement(stmt)) {
          for (const d of stmt.declarationList.declarations) {
            if (
              ts.isIdentifier(d.name) &&
              d.initializer &&
              (ts.isArrowFunction(d.initializer) ||
                ts.isFunctionExpression(d.initializer))
            ) {
              localCtrlFns.set(d.name.text, d.initializer);
            }
          }
        }
      }

      // no-controller-manual-mapper (SCN-188: name OR AST object-literal mapper helper)
      let manualMapperFlagged = false;
      if (
        /\b(?:function\s+(?:to[A-Z][A-Za-z0-9_]*Resource|map[A-Z][A-Za-z0-9_]*ToResource)\b|(?:const|let)\s+(?:to[A-Z][A-Za-z0-9_]*Resource|map[A-Z][A-Za-z0-9_]*ToResource)\s*=)/.test(
          cleanContent,
        )
      ) {
        manualMapperFlagged = true;
        violations.push({
          rule: "no-controller-manual-mapper",
          file: rel,
          detail:
            "Controller defines ad-hoc `to*Resource` / `map*ToResource` helper; use co-located `TargetResource.from(...)` in `src/dto/*`.",
        });
      }
      const exportedCtrlMembers = extractControllerMemberNames(cleanContent);
      if (!manualMapperFlagged) {
        for (const [fnName, fnNode] of localCtrlFns.entries()) {
          if (exportedCtrlMembers.has(fnName)) continue;
          const isExported = fnNode.modifiers?.some(
            (m) => m.kind === ts.SyntaxKind.ExportKeyword,
          );
          if (isExported) continue;
          if (!fnNode.parameters || fnNode.parameters.length === 0) continue;
          const firstParam = ts.isIdentifier(fnNode.parameters[0].name)
            ? fnNode.parameters[0].name.text
            : null;
          if (!firstParam) continue;
          let returnsMappedObj = false;
          const scanRet = (n) => {
            if (returnsMappedObj) return;
            const retObj = ts.isReturnStatement(n)
              ? n.expression
              : ts.isArrowFunction(n) && ts.isParenthesizedExpression(n.body)
                ? n.body.expression
                : ts.isArrowFunction(n) && ts.isObjectLiteralExpression(n.body)
                  ? n.body
                  : null;
            if (
              retObj &&
              ts.isObjectLiteralExpression(retObj) &&
              retObj.properties.length >= 3
            ) {
              const propRe = new RegExp(`\\b${firstParam}\\.`);
              const mappedCount = retObj.properties.filter((p) =>
                propRe.test(p.getText(ctrlSf)),
              ).length;
              if (mappedCount >= 3) returnsMappedObj = true;
            }
            ts.forEachChild(n, scanRet);
          };
          scanRet(fnNode);
          if (returnsMappedObj) {
            violations.push({
              rule: "no-controller-manual-mapper",
              file: rel,
              detail: `Local helper "${fnName}()" manually maps object fields inside controller; use co-located \`TargetResource.from(...)\` in \`src/dto/*\`.`,
            });
            break;
          }
        }
      }

      // no-duplicate-controller-parse-helper (SCN-189: any local wrapper calling .safeParse/.parse)
      for (const [fnName, fnNode] of localCtrlFns.entries()) {
        if (exportedCtrlMembers.has(fnName)) continue;
        const isExported = fnNode.modifiers?.some(
          (m) => m.kind === ts.SyntaxKind.ExportKeyword,
        );
        if (isExported) continue;
        const bodyTxt = fnNode.getText(ctrlSf);
        if (
          /^(?:parseInput|parseOrThrow|validateInput)$/.test(fnName) ||
          /\.(?:safeParse|parse)\s*\(/.test(bodyTxt)
        ) {
          violations.push({
            rule: "no-duplicate-controller-parse-helper",
            file: rel,
            detail: `Local parse helper "${fnName}()" in controller wraps Zod parsing; import \`parseInput\` from \`@/lib/validation\` instead.`,
          });
        }
      }

      // no-hoisted-controller-schemas (SCN-178: ANY top-level zod schema builder regardless of variable or alias name)
      const ctrlZod = inspectZodUsage(rel, content, ctrlSf);
      const zodAliases = new Set(["z", ...ctrlZod.namespaceAliases]);
      const isHoistedZodCall = (expr) => {
        if (!expr) return false;
        let curr = expr;
        while (ts.isCallExpression(curr)) {
          if (
            ts.isIdentifier(curr.expression) &&
            ctrlZod.directBuilderAliases.has(curr.expression.text)
          ) {
            return true;
          }
          if (ts.isPropertyAccessExpression(curr.expression)) {
            const recv = curr.expression.expression;
            if (ts.isIdentifier(recv) && zodAliases.has(recv.text)) return true;
            if (
              ts.isPropertyAccessExpression(recv) &&
              ts.isIdentifier(recv.expression) &&
              zodAliases.has(recv.expression.text) &&
              (recv.name.text === "z" || recv.name.text === "coerce")
            ) {
              return true;
            }
            curr = recv;
            continue;
          }
          break;
        }
        return false;
      };
      for (const stmt of ctrlSf.statements) {
        if (!ts.isVariableStatement(stmt)) continue;
        for (const decl of stmt.declarationList.declarations) {
          if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
          if (isHoistedZodCall(decl.initializer)) {
            violations.push({
              rule: "no-hoisted-controller-schemas",
              file: rel,
              detail: `Hoisted Zod schema "${decl.name.text}" at module top level is forbidden; declare unique request schemas inline inside controller functions.`,
            });
          }
        }
      }

      // no-controller-alias-fallbacks (SCN-190: AST obj.a ?? obj.b or obj.a || obj.b where a !== b)
      const scanAliasFallbacks = (n) => {
        if (
          ts.isBinaryExpression(n) &&
          (n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
            n.operatorToken.kind === ts.SyntaxKind.BarBarToken) &&
          ts.isPropertyAccessExpression(n.left) &&
          ts.isPropertyAccessExpression(n.right)
        ) {
          const leftObj = n.left.expression.getText(ctrlSf);
          const rightObj = n.right.expression.getText(ctrlSf);
          const leftProp = n.left.name.text;
          const rightProp = n.right.name.text;
          if (leftObj === rightObj && leftProp !== rightProp) {
            violations.push({
              rule: "no-controller-alias-fallbacks",
              file: rel,
              detail: `Forbidden alias fallback "${n.getText(ctrlSf)}" in controller; accept canonical DTO field names only.`,
            });
          }
        }
        ts.forEachChild(n, scanAliasFallbacks);
      };
      scanAliasFallbacks(ctrlSf);

      // no-controller-returning-output & no-controller-returning-entity
      const importedEntityTypes = extractNamedImportsFromModule(
        cleanContent,
        "@/types(?:/[^\"']*)?",
      ).filter((name) => /^[A-Z][A-Za-z0-9_]*$/.test(name));
      const entityTypeRe =
        importedEntityTypes.length > 0
          ? new RegExp(`\\b(?:${importedEntityTypes.join("|")})\\b`)
          : null;

      const checkControllerReturnType = (fnName, retType) => {
        const outputRef = retType.match(/\b[A-Z][A-Za-z0-9_]*Output\b/);
        if (outputRef) {
          violations.push({
            rule: "no-controller-returning-output",
            file: rel,
            detail: `Controller function "${fnName}" returns "${outputRef[0]}"; controllers must return *Resource or *Response.`,
          });
        }
        if (entityTypeRe) {
          const entityRef = retType.match(entityTypeRe);
          if (entityRef) {
            violations.push({
              rule: "no-controller-returning-entity",
              file: rel,
              detail: `Controller function "${fnName}" returns raw domain entity "${entityRef[0]}" from @/types; map to *Resource or *Response.`,
            });
          }
        }
      };

      for (const fn of extractControllerFunctions(cleanContent)) {
        if (fn.returnType) {
          checkControllerReturnType(fn.name, fn.returnType);
        }
      }

      const exportedDtoInCtrlRe =
        /\bexport\s+(?:interface|type)\s+([A-Z][A-Za-z0-9_]*(?:Resource|Response))\b/g;
      let ctrlDtoMatch;
      while ((ctrlDtoMatch = exportedDtoInCtrlRe.exec(cleanContent)) !== null) {
        violations.push({
          rule: "no-controller-returning-output",
          file: rel,
          detail: `Controller exports DTO type "${ctrlDtoMatch[1]}"; *Resource and *Response types must live strictly in src/dto/*.ts.`,
        });
      }

      // controller-zod-validation (SCN-179: AST-check EVERY exported parameterized controller function)
      const importsZod = specifiers.some(
        (spec) => spec === "zod" || spec.startsWith("zod/"),
      );
      const importsParseInput = specifiers.some(
        (spec) =>
          spec === "@/lib/validation" || spec.startsWith("@/lib/validation/"),
      );
      const exportedParamFns = [];
      for (const stmt of ctrlSf.statements) {
        const isExp = stmt.modifiers?.some(
          (m) => m.kind === ts.SyntaxKind.ExportKeyword,
        );
        if (
          ts.isFunctionDeclaration(stmt) &&
          stmt.name &&
          stmt.body &&
          isExp &&
          stmt.parameters.length > 0
        ) {
          exportedParamFns.push({ name: stmt.name.text, node: stmt });
        } else if (ts.isVariableStatement(stmt) && isExp) {
          for (const decl of stmt.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
            if (
              (ts.isArrowFunction(decl.initializer) ||
                ts.isFunctionExpression(decl.initializer)) &&
              decl.initializer.parameters.length > 0
            ) {
              exportedParamFns.push({
                name: decl.name.text,
                node: decl.initializer,
              });
            } else if (ts.isObjectLiteralExpression(decl.initializer)) {
              for (const prop of decl.initializer.properties) {
                let mName = null;
                let fnNode = null;
                if (ts.isShorthandPropertyAssignment(prop)) {
                  mName = prop.name.text;
                  fnNode = localCtrlFns.get(mName);
                } else if (
                  ts.isPropertyAssignment(prop) &&
                  ts.isIdentifier(prop.name)
                ) {
                  mName = prop.name.text;
                  fnNode = ts.isIdentifier(prop.initializer)
                    ? localCtrlFns.get(prop.initializer.text)
                    : prop.initializer;
                } else if (
                  ts.isMethodDeclaration(prop) &&
                  ts.isIdentifier(prop.name)
                ) {
                  mName = prop.name.text;
                  fnNode = prop;
                }
                if (
                  mName &&
                  fnNode &&
                  fnNode.parameters &&
                  fnNode.parameters.length > 0
                ) {
                  exportedParamFns.push({ name: mName, node: fnNode });
                }
              }
            }
          }
        }
      }
      if (exportedParamFns.length > 0 && !importsZod) {
        violations.push({
          rule: "controller-zod-validation",
          file: rel,
          detail:
            "Controller with parameterized exports must import `zod` and validate every parameterized handler via `parseInput(z.object(...), ...)` from `@/lib/validation`.",
        });
      } else {
        for (const fn of exportedParamFns) {
          const fnBodyText = fn.node.getText(ctrlSf);
          const hasValidation =
            /\.safeParse\s*\(/.test(fnBodyText) ||
            (importsParseInput && /\bparseInput\s*\(/.test(fnBodyText));
          if (!hasValidation) {
            violations.push({
              rule: "controller-zod-validation",
              file: rel,
              detail: `Parameterized controller handler "${fn.name}" must validate its input inline via \`parseInput(z.object(...), ...)\` or \`.safeParse(...)\`.`,
            });
          }
        }
      }
    }

    // 5f. no-http-json-in-services-or-lib (incl. custom error envelopes)
    if (rel.startsWith("src/services/") || rel.startsWith("src/lib/")) {
      if (
        /\b(?:NextResponse|Response)\s*\.\s*json\s*\(/.test(cleanContent) ||
        /\bnew\s+Response\s*\(/.test(cleanContent) ||
        /\{\s*(?:ok|success)\s*:\s*false\s*,\s*(?:[^}]*\b)?status\s*:/.test(
          cleanContent,
        ) ||
        /\{\s*error\s*:[^}]*\bstatus\s*:\s*(?:4\d\d|5\d\d)\b/.test(cleanContent)
      ) {
        violations.push({
          rule: "no-http-json-in-services-or-lib",
          file: rel,
          detail:
            "Services and lib modules must not construct HTTP Response/NextResponse.json or return `{ ok/success: false, status }` envelopes; throw typed AppError instead.",
        });
      }
    }

    // 5h. no-console-log-in-services-or-controllers (all non-error console methods + bracket notation)
    if (rel.startsWith("src/services/") || rel.startsWith("src/controllers/")) {
      if (
        /\bconsole\s*(?:\.\s*(?:log|warn|info|debug|dir|table|trace)|\[\s*["'`](?:log|warn|info|debug|dir|table|trace)["'`]\s*\])\s*\(/.test(
          cleanContent,
        )
      ) {
        violations.push({
          rule: "no-console-log-in-services-or-controllers",
          file: rel,
          detail:
            "Use structured logging or omit `console.*` calls in services and controllers.",
        });
      }
    }

    // 5i. no-dto-types-in-services & no-service-returning-error-object
    if (/^src\/services\/[^/]+\.service\.ts$/.test(rel)) {
      const localDtoMatch = cleanContent.match(
        /\bexport\s+(?:interface|type)\s+([A-Z][A-Za-z0-9_]*(?:Output|Request))\b/,
      );
      if (localDtoMatch) {
        violations.push({
          rule: "no-dto-types-in-services",
          file: rel,
          detail: `Service declares DTO type "${localDtoMatch[1]}"; *Output and *Request types must live strictly in src/dto/*.ts.`,
        });
      }

      if (/\breturn\s*\{\s*error\s*:/.test(cleanContent)) {
        violations.push({
          rule: "no-service-returning-error-object",
          file: rel,
          detail:
            "Services must not return `{ error: ... }` objects; throw a typed `AppError` instead.",
        });
      }
    }

    // 6. Zero createBrowserClient anywhere in src/
    if (/\bcreateBrowserClient\b/.test(cleanContent)) {
      violations.push({
        rule: "no-browser-supabase-client",
        file: rel,
        detail: "Forbidden reference to createBrowserClient in src/.",
      });
    }

    // 6b. no-database-entity-reexport: src/types/database.ts must not re-export *
    if (
      rel === "src/types/database.ts" &&
      /\bexport\s+(?:type\s+)?\*\s+from\b/.test(cleanContent)
    ) {
      violations.push({
        rule: "no-database-entity-reexport",
        file: rel,
        detail:
          "src/types/database.ts must not contain `export * from` or `export type * from` backward-compatibility shims.",
      });
    }

    // 6c. no-legacy-nested-api-urls: zero legacy nested v1 API URLs in src/
    //     ADR-0010 flattened expenses, settlements, members, invites, audit-logs,
    //     reminders, and recurring-rules to top-level resources (e.g. /api/group-members,
    //     /api/group-invites, /api/audit-logs) and removed legacy /export endpoints.
    const legacyUrlMatch =
      cleanContent.match(
        /\/api\/groups\/[^"'\s`]+\/(?:expenses|settlements|members|invites|audit-logs?|reminders|recurring-rules)\b/,
      ) || cleanContent.match(/\/api\/(?:expenses|settings)\/export\b/);
    if (legacyUrlMatch) {
      violations.push({
        rule: "no-legacy-nested-api-urls",
        file: rel,
        detail: `Legacy nested or export API URL "${legacyUrlMatch[0]}" found; use flattened ADR-0010 URLs.`,
      });
    }

    // 7. no-service-god-files: zero src/services/**/{service,queries,types}.ts and zero 1-line utils shims
    if (/^src\/services\/.+\/(?:service|queries|types)\.ts$/.test(rel)) {
      violations.push({
        rule: "no-service-god-files",
        file: rel,
        detail: `Forbidden nested service god-file "${rel}"; use flat src/services/<domain>.service.ts.`,
      });
    }
    if (
      /^\s*export\s+\*\s+from\s+["']@\/utils\/[^"']+["'];?\s*$/.test(content)
    ) {
      violations.push({
        rule: "no-service-god-files",
        file: rel,
        detail: `Forbidden 1-line utils re-export shim in "${rel}".`,
      });
    }

    // 8. no-server-export-attachments (evaluated on comment-stripped cleanContent)
    if (
      rel.startsWith("src/controllers/") ||
      rel.startsWith("src/services/") ||
      rel.startsWith("src/app/api/")
    ) {
      if (/Content-Disposition[\s\S]{0,60}attachment/i.test(cleanContent)) {
        violations.push({
          rule: "no-server-export-attachments",
          file: rel,
          detail:
            "Server-side Content-Disposition attachment download is forbidden; return JSON reports and serialize on the client.",
        });
      }
      if (
        rel.startsWith("src/app/api/") &&
        /["'][^"']*\/export["']/.test(cleanContent)
      ) {
        violations.push({
          rule: "no-server-export-attachments",
          file: rel,
          detail:
            'Forbidden "/export" API route; use "/report" JSON endpoints instead.',
        });
      }
    }

    // 9. Client isolation & utils purity
    const isClientModule =
      isUseClientFile(content) || isColocatedClientPath(rel);
    const isUtilsModule =
      rel.startsWith("src/utils/") || rel.startsWith("src/lib/utils/");

    if (isClientModule) {
      for (const spec of specifiers) {
        if (
          spec === "@supabase" ||
          spec.startsWith("@supabase/") ||
          spec === "@/lib/supabase" ||
          spec.startsWith("@/lib/supabase/") ||
          spec === "@/lib/auth" ||
          spec.startsWith("@/lib/auth/") ||
          spec === "@/lib/security" ||
          spec.startsWith("@/lib/security/")
        ) {
          violations.push({
            rule: "no-client-to-supabase",
            file: rel,
            detail: `Forbidden client import "${spec}".`,
          });
        } else if (spec === "@/services" || spec.startsWith("@/services/")) {
          violations.push({
            rule: "no-client-to-services",
            file: rel,
            detail: `Forbidden client import "${spec}".`,
          });
        } else if (
          spec === "@/types/database" ||
          spec.startsWith("@/types/database/")
        ) {
          violations.push({
            rule: "database-types-boundary",
            file: rel,
            detail: `Forbidden client import "${spec}".`,
          });
        } else if (
          spec === "@/types" ||
          spec.startsWith("@/types/") ||
          spec === "@/controllers" ||
          spec.startsWith("@/controllers/")
        ) {
          violations.push({
            rule: "no-client-to-entities-or-controllers",
            file: rel,
            detail: `Forbidden client import "${spec}"; client UI must import DTOs from @/dto/* only.`,
          });
        }
      }

      // no-client-to-output-dto
      const clientDtoImports = extractNamedDtoImports(cleanContent);
      for (const sym of clientDtoImports) {
        if (sym.endsWith("Output")) {
          violations.push({
            rule: "no-client-to-output-dto",
            file: rel,
            detail: `Client UI imports service output type "${sym}"; client UI may only import *Request, *Resource, or *Response.`,
          });
        }
      }
    }

    if (isUtilsModule) {
      for (const spec of specifiers) {
        if (
          spec === "@/types/database" ||
          spec.startsWith("@/types/database/")
        ) {
          violations.push({
            rule: "database-types-boundary",
            file: rel,
            detail: `Forbidden utils import "${spec}".`,
          });
        } else if (
          spec === "@/services" ||
          spec.startsWith("@/services/") ||
          spec === "@/controllers" ||
          spec.startsWith("@/controllers/") ||
          spec === "@/lib" ||
          spec.startsWith("@/lib/") ||
          spec === "@/components" ||
          spec.startsWith("@/components/") ||
          spec === "@/app" ||
          spec.startsWith("@/app/") ||
          spec === "@supabase" ||
          spec.startsWith("@supabase/")
        ) {
          violations.push({
            rule: "no-utils-to-dto-or-types",
            file: rel,
            detail: `Forbidden utils import "${spec}"; src/utils/ must remain pure and independent of runtime layers.`,
          });
        }
      }
    }

    // 10. database-types-boundary: ONLY src/lib/supabase/ and src/types/database.ts may import database.ts
    const isAllowedDbTypesFile =
      rel.startsWith("src/lib/supabase/") || rel === "src/types/database.ts";
    if (!isAllowedDbTypesFile && !isClientModule && !isUtilsModule) {
      for (const spec of specifiers) {
        if (
          spec === "@/types/database" ||
          spec.startsWith("@/types/database/") ||
          (rel.startsWith("src/types/") &&
            (spec === "./database" || spec === "./database.ts"))
        ) {
          violations.push({
            rule: "database-types-boundary",
            file: rel,
            detail: `Forbidden import "${spec}"; ONLY src/lib/supabase/ may import src/types/database.ts.`,
          });
        }
      }
    }

    // 11. no-app-to-supabase & no-app-direct-services
    if (rel.startsWith("src/app/") || rel.startsWith("src/controllers/")) {
      for (const spec of specifiers) {
        if (
          spec === "@/lib/supabase" ||
          spec.startsWith("@/lib/supabase/") ||
          spec === "@supabase" ||
          spec.startsWith("@supabase/")
        ) {
          violations.push({
            rule: "no-app-to-supabase",
            file: rel,
            detail: `Forbidden Supabase import "${spec}" in ${rel}.`,
          });
        }
      }
    }

    if (rel.startsWith("src/app/")) {
      for (const spec of specifiers) {
        if (spec === "@/services" || spec.startsWith("@/services/")) {
          violations.push({
            rule: "no-app-direct-services",
            file: rel,
            detail: `Forbidden direct service import "${spec}"; call src/controllers/** instead.`,
          });
        }
      }
    }

    // 12. no-cross-service-imports: src/services/<domain>.service.ts cannot import sibling domain services
    if (/^src\/services\/[^/]+\.service\.ts$/.test(rel)) {
      for (const spec of specifiers) {
        const matchSibling =
          spec.match(/^@\/services\/([^/]+\.service)$/) ||
          spec.match(/^\.\/([^/]+\.service)$/);
        if (matchSibling) {
          violations.push({
            rule: "no-cross-service-imports",
            file: rel,
            detail: `Forbidden cross-service import "${spec}"; orchestrate multi-table flows in src/controllers/**.`,
          });
        }
      }
    }

    // 13. no-types-to-runtime & entity-naming-contract
    if (
      rel.startsWith("src/types/") &&
      rel !== "src/types/database.ts" &&
      rel !== "src/types/index.ts"
    ) {
      for (const spec of specifiers) {
        const isSiblingType =
          (spec.startsWith("./") &&
            spec !== "./database" &&
            spec !== "./database.ts") ||
          (spec.startsWith("@/types/") &&
            spec !== "@/types/database" &&
            !spec.startsWith("@/types/database/"));
        if (!isSiblingType) {
          violations.push({
            rule: "no-types-to-runtime",
            file: rel,
            detail: `Forbidden import "${spec}" in domain entity file ${rel}.`,
          });
        }
      }

      if (
        /\bexport\s+(?:async\s+)?function\s+[A-Za-z0-9_]+\s*\(/.test(
          cleanContent,
        ) ||
        /\bexport\s+(?:const|let)\s+[A-Za-z0-9_]+\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>/.test(
          cleanContent,
        ) ||
        /^\s*(?:async\s+)?function\s+[A-Za-z0-9_]+\s*\(/m.test(cleanContent)
      ) {
        violations.push({
          rule: "no-types-to-runtime",
          file: rel,
          detail: `Runtime function declaration is forbidden in domain entity file ${rel}; only types, interfaces, and pure \`as const\` domain constant objects are allowed.`,
        });
      }

      const entityExportRe =
        /\bexport\s+(?:interface|type)\s+([A-Z][A-Za-z0-9_]*)\b/g;
      let entityMatch;
      while ((entityMatch = entityExportRe.exec(cleanContent)) !== null) {
        if (
          /(?:Entity|Row|DTO|Dto|Output|Resource|Response)$/.test(
            entityMatch[1],
          )
        ) {
          violations.push({
            rule: "entity-naming-contract",
            file: rel,
            detail: `Forbidden entity type name "${entityMatch[1]}"; domain entities in src/types/ must use unsuffixed names.`,
          });
        }
      }
    }

    // 14. supabase-from-boundary: zero .from / .rpc / .storage.from outside src/services/** and src/lib/security/**
    //     Detects both known client variable names AND arbitrary client aliases calling
    //     PostgREST query chains (.from("table").select/insert/update/delete/upsert),
    //     .storage.from(...), or .rpc("fn", ...).
    const ALLOWED_SECURITY_SUPABASE_FILES = new Set([
      "src/lib/security/rate-limit.ts",
    ]);
    const isAllowedSupabaseQuery =
      rel.startsWith("src/services/") ||
      ALLOWED_SECURITY_SUPABASE_FILES.has(rel);
    const hasDirectSupabaseCall =
      /\b(?:supabase|admin|adminClient|serviceClient)\s*(?:\.\s*storage|\[\s*["'`]storage["'`]\s*\])?\s*(?:\.\s*(?:from|rpc)|\[\s*["'`](?:from|rpc)["'`]\s*\])\s*\(/.test(
        cleanContent,
      ) ||
      /\.\s*storage\s*\.\s*from\s*\(\s*["'`]/.test(cleanContent) ||
      /\.\s*rpc\s*\(\s*["'`][a-z0-9_]+["'`]/i.test(cleanContent) ||
      /(?<!\b(?:Array|Buffer|Object|Set|Map|Uint8Array))\.\s*from\s*\(\s*["'`][a-z0-9_]+["'`]\s*\)\s*\.\s*(?:select|insert|update|delete|upsert)\s*\(/i.test(
        cleanContent,
      );
    if (!isAllowedSupabaseQuery && hasDirectSupabaseCall) {
      violations.push({
        rule: "supabase-from-boundary",
        file: rel,
        detail:
          "Direct Supabase query (.from/.rpc/.storage.from) outside src/services/** and allowlisted security infra (src/lib/security/rate-limit.ts).",
      });
    }

    // 15. API routes must not leak raw Database[...]["Row"] types
    if (
      rel.startsWith("src/app/api/") &&
      /\bDatabase\s*\[[^\n]*\[["']Row["']\]/.test(cleanContent)
    ) {
      violations.push({
        rule: "api-no-raw-db-row",
        file: rel,
        detail:
          'API route references raw Database[...]["Row"] type instead of DTO.',
      });
    }

    // 16. Services must not import *Resource or *Response from @/dto
    if (rel.startsWith("src/services/")) {
      const importedDtoSymbols = extractNamedDtoImports(cleanContent);
      for (const sym of importedDtoSymbols) {
        if (/(?:Resource|Response)$/.test(sym)) {
          violations.push({
            rule: "dto-tier-separation",
            file: rel,
            detail: `Service imports "${sym}" (*Resource/*Response); services must return *Output only.`,
          });
        }
      }
    }

    // 18. Strict src/dto/** audit
    if (rel.startsWith("src/dto/") && rel !== "src/dto/index.ts") {
      // 18z. dto-no-zod & no-dto-to-runtime
      for (const spec of specifiers) {
        if (spec === "zod" || spec.startsWith("zod/")) {
          violations.push({
            rule: "dto-no-zod",
            file: rel,
            detail: `DTO file ${rel} must not import "${spec}"; Zod schemas belong in controllers.`,
          });
          continue;
        }
        const isAllowedDtoImport =
          spec.startsWith("./") ||
          spec === "@/dto" ||
          spec.startsWith("@/dto/") ||
          spec === "@/types" ||
          (spec.startsWith("@/types/") &&
            spec !== "@/types/database" &&
            !spec.startsWith("@/types/database/")) ||
          spec === "@/lib/transform" ||
          spec.startsWith("@/lib/transform/");
        if (!isAllowedDtoImport) {
          violations.push({
            rule: "no-dto-to-runtime",
            file: rel,
            detail: `Forbidden import "${spec}" in DTO file ${rel}; src/dto/ may only import sibling DTOs, canonical entities in src/types/ (excluding database.ts), or @/lib/transform.`,
          });
        }
      }

      // no-silent-fallback-in-transformers: full-file AST walk across src/dto/**
      {
        const sfDto = ts.createSourceFile(
          rel,
          content,
          ts.ScriptTarget.Latest,
          true,
          getTsScriptKind(rel),
        );
        function isFallbackLiteral(expr) {
          if (!expr) return false;
          if (ts.isParenthesizedExpression(expr))
            return isFallbackLiteral(expr.expression);
          if (
            ts.isStringLiteral(expr) ||
            ts.isNoSubstitutionTemplateLiteral(expr)
          )
            return true;
          if (ts.isNumericLiteral(expr)) return true;
          if (
            ts.isPrefixUnaryExpression(expr) &&
            expr.operator === ts.SyntaxKind.MinusToken &&
            ts.isNumericLiteral(expr.operand)
          ) {
            return true;
          }
          if (
            expr.kind === ts.SyntaxKind.TrueKeyword ||
            expr.kind === ts.SyntaxKind.FalseKeyword
          ) {
            return true;
          }
          if (ts.isArrayLiteralExpression(expr) && expr.elements.length === 0)
            return true;
          if (
            ts.isObjectLiteralExpression(expr) &&
            expr.properties.length === 0
          )
            return true;
          return false;
        }
        function isNullishLiteral(expr) {
          if (!expr) return false;
          if (expr.kind === ts.SyntaxKind.NullKeyword) return true;
          if (ts.isIdentifier(expr) && expr.text === "undefined") return true;
          return false;
        }
        function walkDtoFallbacks(node) {
          if (
            ts.isBinaryExpression(node) &&
            (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
              node.operatorToken.kind === ts.SyntaxKind.BarBarToken) &&
            isFallbackLiteral(node.right)
          ) {
            violations.push({
              rule: "no-silent-fallback-in-transformers",
              file: rel,
              detail: `Silent fallback "${node.getText(sfDto)}" in DTO file "${rel}" is forbidden; throw AppError or map explicitly.`,
            });
          } else if (ts.isConditionalExpression(node)) {
            if (
              isFallbackLiteral(node.whenFalse) &&
              !isFallbackLiteral(node.whenTrue)
            ) {
              violations.push({
                rule: "no-silent-fallback-in-transformers",
                file: rel,
                detail: `Silent ternary fallback "${node.getText(sfDto).slice(0, 80)}" in "${rel}" is forbidden.`,
              });
            } else if (
              isFallbackLiteral(node.whenTrue) &&
              !isFallbackLiteral(node.whenFalse)
            ) {
              violations.push({
                rule: "no-silent-fallback-in-transformers",
                file: rel,
                detail: `Silent ternary fallback "${node.getText(sfDto).slice(0, 80)}" in "${rel}" is forbidden.`,
              });
            }
          }
          if (
            false &&
            ts.isConditionalExpression(node) &&
            ts.isBinaryExpression(node.condition)
          ) {
            const op = node.condition.operatorToken.kind;
            const isEq =
              op === ts.SyntaxKind.EqualsEqualsToken ||
              op === ts.SyntaxKind.EqualsEqualsEqualsToken;
            const isNeq =
              op === ts.SyntaxKind.ExclamationEqualsToken ||
              op === ts.SyntaxKind.ExclamationEqualsEqualsToken;
            const checksNullish =
              isNullishLiteral(node.condition.left) ||
              isNullishLiteral(node.condition.right);
            if (checksNullish && isEq && isFallbackLiteral(node.whenTrue)) {
              violations.push({
                rule: "no-silent-fallback-in-transformers",
                file: rel,
                detail: `Silent nullish ternary fallback "${node.getText(sfDto)}" in DTO file "${rel}" is forbidden; throw AppError or map explicitly.`,
              });
            } else if (
              checksNullish &&
              isNeq &&
              isFallbackLiteral(node.whenFalse)
            ) {
              violations.push({
                rule: "no-silent-fallback-in-transformers",
                file: rel,
                detail: `Silent nullish ternary fallback "${node.getText(sfDto)}" in DTO file "${rel}" is forbidden; throw AppError or map explicitly.`,
              });
            }
          }
          ts.forEachChild(node, walkDtoFallbacks);
        }
        walkDtoFallbacks(sfDto);
      }

      // dto-no-const-enums: domain `as const` objects/enums belong in src/types/, not src/dto/
      const dtoConstEnumRe =
        /\bexport\s+const\s+([A-Z][A-Z0-9_]*)\s*=\s*\{[\s\S]*?\}\s*as\s+const\b/g;
      let constEnumMatch;
      while ((constEnumMatch = dtoConstEnumRe.exec(cleanContent)) !== null) {
        violations.push({
          rule: "dto-no-const-enums",
          file: rel,
          detail: `Domain constant "${constEnumMatch[1]}" must live in src/types/, not src/dto/.`,
        });
      }

      // 18a. Naming contract: zero *Entity, *Input, *Params, *Payload, *Body, *Query
      const exportTypeRe =
        /\bexport\s+(?:interface|type)\s+([A-Z][A-Za-z0-9_]*)\b/g;
      let match;
      while ((match = exportTypeRe.exec(cleanContent)) !== null) {
        const symName = match[1];
        dtoExports.push({ file: rel, name: symName });

        if (/(?:Entity|Input|Params|Payload|Body|Query)$/.test(symName)) {
          violations.push({
            rule: "dto-naming-contract",
            file: rel,
            detail: `Forbidden DTO type name "${symName}"; use *Request, *Output, *Resource, or *Response (unsuffixed entities belong in src/types/).`,
          });
        }

        // 18b. *Output must never reference *Resource or *Response
        if (symName.endsWith("Output")) {
          const body = extractTypeBlockBody(
            cleanContent,
            match.index + match[0].length,
          );
          const refMatch = body.match(
            /\b[A-Z][A-Za-z0-9_]*(?:Resource|Response)\b/,
          );
          if (refMatch) {
            violations.push({
              rule: "dto-tier-separation",
              file: rel,
              detail: `Service output "${symName}" references "${refMatch[0]}"; *Output must never reference *Resource or *Response.`,
            });
          }
        }

        // 18c. *Resource and *Response must never reference *Output
        if (symName.endsWith("Response") || symName.endsWith("Resource")) {
          const body = extractTypeBlockBody(
            cleanContent,
            match.index + match[0].length,
          );
          const refMatch = body.match(/\b[A-Z][A-Za-z0-9_]*Output\b/);
          if (refMatch) {
            violations.push({
              rule: "dto-tier-separation",
              file: rel,
              detail: `API DTO "${symName}" references "${refMatch[0]}"; *Resource and *Response must never reference *Output.`,
            });
          }
        }
      }
    }
  }

  // 19. dto-no-orphan-exports (only when src/dto/ is populated alongside consumer layers)
  const hasNonDtoFiles = Array.from(fileContents.keys()).some(
    (rel) => !rel.startsWith("src/dto/") && !rel.startsWith("src/types/"),
  );
  if (dtoExports.length > 0 && hasNonDtoFiles) {
    for (const exp of dtoExports) {
      const symRe = new RegExp(`\\b${exp.name}\\b`);
      const symGlobalRe = new RegExp(`\\b${exp.name}\\b`, "g");
      let referenced = false;

      for (const [otherRel, otherContent] of fileContents.entries()) {
        if (otherRel === "src/dto/index.ts") continue;
        if (otherRel === exp.file) {
          const matches = stripComments(otherContent).match(symGlobalRe);
          if (matches && matches.length >= 2) {
            referenced = true;
            break;
          }
          continue;
        }
        if (symRe.test(otherContent)) {
          referenced = true;
          break;
        }
      }

      if (!referenced) {
        violations.push({
          rule: "dto-no-orphan-exports",
          file: exp.file,
          detail: `Exported DTO symbol "${exp.name}" is unreferenced across src/.`,
        });
      }
    }
  }

  // 20. Test structural & layer-isolation checks in tests/
  if (fs.existsSync(testsDir)) {
    const testFiles = walkSourceFiles(testsDir);
    for (const fullPath of testFiles) {
      const rel = toPosixRel(resolvedRoot, fullPath);
      const content = fs.readFileSync(fullPath, "utf8");

      const specifiers = extractImportSpecifiers(content);
      const testLayers = new Set();
      if (rel.endsWith(".test.tsx")) {
        testLayers.add("ui");
      }
      for (const spec of specifiers) {
        if (
          spec === "@/app/api/[[...route]]/route" ||
          spec.startsWith("@/app/api/") ||
          /(?:^|\/)src\/app\/api\//.test(spec)
        ) {
          testLayers.add("api-route");
        } else if (
          spec.startsWith("@/controllers/") ||
          /(?:^|\/)src\/controllers\//.test(spec)
        ) {
          testLayers.add("controller");
        } else if (
          spec.startsWith("@/services/") ||
          /(?:^|\/)src\/services\//.test(spec)
        ) {
          testLayers.add("service");
        } else if (
          spec.startsWith("@/components/") ||
          /^@\/app\/(?:.*\/)?components\//.test(spec) ||
          /(?:^|\/)src\/(?:components|app\/.*\/components)\//.test(spec)
        ) {
          testLayers.add("ui");
        }

        if (spec === "@/routes" || spec.startsWith("@/routes/")) {
          violations.push({
            rule: "no-routes-directory",
            file: rel,
            detail: `Test imports removed module "${spec}".`,
          });
          continue;
        }

        if (
          spec.startsWith("@/app/api/") &&
          spec !== "@/app/api/[[...route]]/route"
        ) {
          violations.push({
            rule: "single-api-catchall",
            file: rel,
            detail: `Test imports non-catchall API route "${spec}"; all API routes must go through "@/app/api/[[...route]]/route".`,
          });
        }
      }

      if (testLayers.size > 1) {
        violations.push({
          rule: "no-mixed-layer-tests",
          file: rel,
          detail: `Test mixes multiple architectural layers (${Array.from(testLayers).join(" + ")}); keep controller, service, API route, and UI (.tsx) tests separated.`,
        });
      }

      if (testLayers.has("ui") && rel.endsWith(".test.ts")) {
        violations.push({
          rule: "ui-test-tsx-extension",
          file: rel,
          detail: `UI test file "${rel}" imports from UI components and must use the .test.tsx extension.`,
        });
      }
    }
  }

  const paths = Array.isArray(options.paths) ? options.paths : [];
  const rule = options.rule ?? null;
  const scopedViolations = violations.filter((v) => {
    if (rule && v.rule !== rule) return false;
    if (paths.length > 0 && !matchesPathPrefix(v.file, paths)) return false;
    return true;
  });

  return {
    ok: scopedViolations.length === 0,
    violations: scopedViolations,
  };
}

function parseCliArgs(argv) {
  const args = {
    root: process.cwd(),
    json: false,
    rule: null,
    paths: [],
  };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg.startsWith("--root=")) args.root = arg.slice("--root=".length);
    else if (arg.startsWith("--rule=")) args.rule = arg.slice("--rule=".length);
    else if (arg.startsWith("--path=")) {
      const raw = arg.slice("--path=".length);
      for (const p of raw.split(",")) {
        const norm = p.trim().replace(/\\/g, "/").replace(/^\.\//, "");
        if (norm) args.paths.push(norm);
      }
    }
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const result = auditLayerBoundaries(args.root, {
    paths: args.paths,
    rule: args.rule,
  });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(
      "[verify-layer-boundaries] PASS: Zero layer-boundary violations found.",
    );
  } else {
    console.error(
      `[verify-layer-boundaries] FAIL: ${result.violations.length} layer-boundary violation(s) found:`,
    );
    for (const v of result.violations) {
      console.error(`  - [${v.rule}] ${v.file}: ${v.detail}`);
    }
  }

  process.exit(result.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
