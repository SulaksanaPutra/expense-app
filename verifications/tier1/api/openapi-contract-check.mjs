#!/usr/bin/env node
/**
 * verifications/tier1/api/openapi-contract-check.mjs
 *
 * Zero-dependency deterministic OpenAPI contract auditor verifying
 * `docs/architecture/openapi.json` against `src/app/api/[[...route]]/route.ts`
 * (including mounted Hono sub-routers via `.route(...)` and chained handlers).
 *
 * Exports:
 *   - auditOpenApiContract(rootDir, options)
 *
 * CLI usage:
 *   node verifications/tier1/api/openapi-contract-check.mjs [--root=.] [--json] [--strict]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function joinRoutePaths(prefix, subPath) {
  const cleanPrefix = (prefix || "").replace(/\/+$/, "");
  const cleanSub = subPath.startsWith("/") ? subPath : `/${subPath}`;
  if (!cleanPrefix) return cleanSub;
  if (cleanSub === "/") return cleanPrefix || "/";
  if (cleanSub === cleanPrefix || cleanSub.startsWith(`${cleanPrefix}/`)) {
    return cleanSub;
  }
  return `${cleanPrefix}${cleanSub}`;
}

function toOpenApiPath(rawPath, basePath) {
  const fullPath = joinRoutePaths(basePath, rawPath);
  return fullPath.replace(/:([A-Za-z0-9_]+)(?:\{[^}]+\})?/g, "{$1}");
}

function stripTsComments(sourceText) {
  let out = "";
  let i = 0;
  const len = sourceText.length;
  while (i < len) {
    const ch = sourceText[i];
    const next = sourceText[i + 1];
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        if (sourceText[i] === "\\" && i + 1 < len) {
          out += sourceText[i] + sourceText[i + 1];
          i += 2;
          continue;
        }
        out += sourceText[i];
        const ended = sourceText[i] === quote;
        i += 1;
        if (ended) break;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < len && sourceText[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < len && !(sourceText[i] === "*" && sourceText[i + 1] === "/")) {
        out += sourceText[i] === "\n" ? "\n" : " ";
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

function resolveImportFile(root, fromFile, spec) {
  let candidateBase = null;
  if (spec.startsWith("./") || spec.startsWith("../")) {
    candidateBase = path.resolve(path.dirname(fromFile), spec);
  } else if (spec.startsWith("@/")) {
    candidateBase = path.join(root, "src", spec.slice(2));
  } else {
    return null;
  }

  const candidates = [
    candidateBase,
    `${candidateBase}.ts`,
    `${candidateBase}.tsx`,
    path.join(candidateBase, "index.ts"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      return c;
    }
  }
  return null;
}

function collectImports(cleanSource) {
  const imports = new Map();
  // default import: import foo from "..."
  const defaultRe = /\bimport\s+([A-Za-z_$][A-Za-z0-9_$]*)\s+from\s+["']([^"']+)["']/g;
  let m;
  while ((m = defaultRe.exec(cleanSource)) !== null) {
    imports.set(m[1], m[2]);
  }
  // named imports: import { a, b as c } from "..."
  const namedRe = /\bimport\s*\{([^}]+)\}\s*from\s+["']([^"']+)["']/g;
  while ((m = namedRe.exec(cleanSource)) !== null) {
    const spec = m[2];
    for (const part of m[1].split(",")) {
      const cleaned = part.replace(/\btype\s+/, "").trim();
      if (!cleaned) continue;
      const asMatch = cleaned.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/);
      const localName = asMatch ? asMatch[2] : cleaned;
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(localName)) {
        imports.set(localName, spec);
      }
    }
  }
  return imports;
}

/**
 * Extracts Hono routes from an entrypoint file, handling:
 * - arbitrary router variable names (any `new Hono(...)` or `.basePath(...)`)
 * - chained `.get(...).post(...)` registrations
 * - single/double-quoted and static template literal paths
 * - mounted sub-routers via `.route("/prefix", subRouter)` (in-file or imported)
 */
function extractHonoRoutesFromFile(root, filePath, inheritedBasePath, visitedFiles, filesChecked) {
  const absPath = path.resolve(filePath);
  if (visitedFiles.has(absPath) || !fs.existsSync(absPath)) {
    return [];
  }
  visitedFiles.add(absPath);
  filesChecked.add(absPath);

  const sourceText = fs.readFileSync(absPath, "utf8");
  const cleanSource = stripTsComments(sourceText);

  const basePathMatch = cleanSource.match(/\.basePath\(\s*["'`]([^"'`${}]+)["'`]\s*\)/);
  const localBasePath = basePathMatch
    ? joinRoutePaths(inheritedBasePath, basePathMatch[1])
    : inheritedBasePath;

  const imports = collectImports(cleanSource);
  const routes = [];

  // 1. Identify local Hono router variable names (e.g. `const app = new Hono()`, `const sub = new Hono().basePath(...)`)
  const honoVars = new Set(["app"]);
  const varRe =
    /\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:new\s+Hono\b|[A-Za-z_$][A-Za-z0-9_$]*\.basePath\s*\()/g;
  let vm;
  while ((vm = varRe.exec(cleanSource)) !== null) {
    honoVars.add(vm[1]);
  }

  // 2. Match `.get/post/put/patch/delete("path", ...)` on Hono instances or chained calls
  //    (avoids matching `searchParams.get(...)` or `headers.get(...)` by requiring path to start with `/`)
  const routeRe =
    /\.(get|post|put|patch|delete)\s*\(\s*["'`](\/[^"'`${}]*)["'`]\s*,/gi;
  let match;
  while ((match = routeRe.exec(cleanSource)) !== null) {
    const method = match[1].toUpperCase();
    const rawPath = match[2];
    const openApiPath = toOpenApiPath(rawPath, localBasePath);
    routes.push({
      method,
      openApiPath,
      source: path.relative(root, absPath).replace(/\\/g, "/"),
    });
  }

  // 3. Follow `.route("/prefix", subRouter)` mounts to imported sub-router files
  const mountRe =
    /\.route\s*\(\s*["'`](\/[^"'`${}]*)["'`]\s*,\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\)/g;
  let mm;
  while ((mm = mountRe.exec(cleanSource)) !== null) {
    const mountPrefix = joinRoutePaths(localBasePath, mm[1]);
    const subRouterVar = mm[2];
    const importSpec = imports.get(subRouterVar);
    if (importSpec) {
      const targetFile = resolveImportFile(root, absPath, importSpec);
      if (targetFile) {
        routes.push(
          ...extractHonoRoutesFromFile(
            root,
            targetFile,
            mountPrefix,
            visitedFiles,
            filesChecked,
          ),
        );
      }
    }
  }

  return routes;
}

/**
 * Audits `docs/architecture/openapi.json` against `src/app/api/[[...route]]/route.ts`.
 *
 * @param {string} [rootDir]
 * @param {{ strict?: boolean, publicAllowlistPath?: string }} [options]
 */
export function auditOpenApiContract(rootDir = process.cwd(), options = {}) {
  const strict = Boolean(options?.strict);
  const root = path.resolve(rootDir);
  const specPath = path.join(root, "docs", "architecture", "openapi.json");
  const defaultPublicAllowlistPath = path.join(
    root,
    "verifications",
    "tier1",
    "api",
    "public-endpoints-allowlist.json",
  );
  const publicAllowlistPath = options?.publicAllowlistPath
    ? path.resolve(root, options.publicAllowlistPath)
    : fs.existsSync(defaultPublicAllowlistPath)
      ? defaultPublicAllowlistPath
      : null;
  const catchAllPath = path.join(
    root,
    "src",
    "app",
    "api",
    "[[...route]]",
    "route.ts",
  );
  const findings = [];

  if (!fs.existsSync(specPath)) {
    findings.push({
      severity: "error",
      rule: "openapi-spec-exists",
      path: "docs/architecture/openapi.json",
      message: "OpenAPI specification file docs/architecture/openapi.json is missing.",
    });
    return {
      ok: false,
      strict,
      specPath,
      routeFilesChecked: 0,
      documentedOperations: 0,
      errors: 1,
      warnings: 0,
      findings,
    };
  }

  if (!fs.existsSync(catchAllPath)) {
    findings.push({
      severity: "error",
      rule: "catchall-route-exists",
      path: "src/app/api/[[...route]]/route.ts",
      message: "Missing Hono catch-all entrypoint src/app/api/[[...route]]/route.ts.",
    });
    return {
      ok: false,
      strict,
      specPath,
      routeFilesChecked: 0,
      documentedOperations: 0,
      errors: 1,
      warnings: 0,
      findings,
    };
  }

  let spec;
  try {
    spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  } catch (err) {
    findings.push({
      severity: "error",
      rule: "openapi-valid-json",
      path: "docs/architecture/openapi.json",
      message: `Invalid JSON in docs/architecture/openapi.json: ${err instanceof Error ? err.message : String(err)}`,
    });
    return {
      ok: false,
      strict,
      specPath,
      routeFilesChecked: 0,
      documentedOperations: 0,
      errors: 1,
      warnings: 0,
      findings,
    };
  }

  if (
    typeof spec !== "object" ||
    spec === null ||
    typeof spec.openapi !== "string" ||
    !spec.openapi.startsWith("3.") ||
    typeof spec.paths !== "object" ||
    spec.paths === null
  ) {
    findings.push({
      severity: "error",
      rule: "openapi-valid-structure",
      path: "docs/architecture/openapi.json",
      message: "OpenAPI document must define a 3.x `openapi` version string and a `paths` object.",
    });
    return {
      ok: false,
      strict,
      specPath,
      routeFilesChecked: 0,
      documentedOperations: 0,
      errors: 1,
      warnings: 0,
      findings,
    };
  }

  const visitedFiles = new Set();
  const filesChecked = new Set();
  const declaredRoutes = extractHonoRoutesFromFile(
    root,
    catchAllPath,
    "/api",
    visitedFiles,
    filesChecked,
  );
  const relSource = "src/app/api/[[...route]]/route.ts";

  const seenDeclared = new Set();
  for (const { method, openApiPath, source } of declaredRoutes) {
    const key = `${method} ${openApiPath}`;
    if (seenDeclared.has(key)) continue;
    seenDeclared.add(key);

    const pathItem = spec.paths[openApiPath];
    if (!pathItem || typeof pathItem !== "object") {
      findings.push({
        severity: "error",
        rule: "route-documented-in-openapi",
        path: openApiPath,
        source,
        message: `Route "${openApiPath}" (${source}) is not documented in docs/architecture/openapi.json. Run "npm run docs:api".`,
      });
      continue;
    }
    if (!pathItem[method.toLowerCase()]) {
      findings.push({
        severity: "error",
        rule: "method-documented-in-openapi",
        path: openApiPath,
        method,
        source,
        message: `Handler ${method} ${openApiPath} (${source}) is missing from docs/architecture/openapi.json. Run "npm run docs:api".`,
      });
    }
  }

  let approvedPublicOps = null;
  if (publicAllowlistPath) {
    if (!fs.existsSync(publicAllowlistPath)) {
      findings.push({
        severity: "error",
        rule: "public-allowlist-exists",
        path: publicAllowlistPath,
        message: `Public endpoints allowlist not found at "${publicAllowlistPath}".`,
      });
      approvedPublicOps = new Set();
    } else {
      try {
        const rawAllowlist = JSON.parse(fs.readFileSync(publicAllowlistPath, "utf8"));
        const entries = Array.isArray(rawAllowlist?.operations)
          ? rawAllowlist.operations
          : null;
        approvedPublicOps = new Set();
        if (!entries) {
          findings.push({
            severity: "error",
            rule: "public-allowlist-valid",
            path: publicAllowlistPath,
            message: `Public endpoints allowlist must contain an "operations" array.`,
          });
        } else {
          for (const entry of entries) {
            const m = typeof entry?.method === "string" ? entry.method.toUpperCase() : "";
            const p = typeof entry?.path === "string" ? entry.path : "";
            const r = typeof entry?.reason === "string" ? entry.reason.trim() : "";
            if (
              !HTTP_METHODS.includes(m) ||
              !p.startsWith("/api/") ||
              p.includes("*") ||
              !r
            ) {
              findings.push({
                severity: "error",
                rule: "public-allowlist-valid",
                path: p || publicAllowlistPath,
                method: m || undefined,
                message: `Invalid public-endpoints-allowlist entry (${m} ${p}): wildcards are forbidden and method, /api/* path, and non-empty reason are required.`,
              });
              continue;
            }
            approvedPublicOps.add(`${m} ${p}`);
          }
        }
      } catch (err) {
        findings.push({
          severity: "error",
          rule: "public-allowlist-valid",
          path: publicAllowlistPath,
          message: `Failed to parse public-endpoints-allowlist.json: ${err instanceof Error ? err.message : String(err)}`,
        });
        approvedPublicOps = new Set();
      }
    }
  }

  let documentedOperations = 0;
  const hasGlobalSecurity =
    Array.isArray(spec.security) && spec.security.length > 0;
  for (const [routePath, pathItem] of Object.entries(spec.paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;

    const pathLevelParams = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];
    const requiredPathParams = [...routePath.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);

    for (const method of HTTP_METHODS) {
      const op = pathItem[method.toLowerCase()];
      if (!op || typeof op !== "object") continue;

      documentedOperations += 1;
      if (!seenDeclared.has(`${method} ${routePath}`)) {
        findings.push({
          severity: "error",
          rule: "openapi-no-stale-route",
          path: routePath,
          method,
          message: `OpenAPI documents ${method} ${routePath}, which is not declared in ${relSource} (or its mounted sub-routers). Run "npm run docs:api".`,
        });
      }
      const responses = op.responses;
      const statusCodes =
        responses && typeof responses === "object" ? Object.keys(responses) : [];

      if (statusCodes.length === 0) {
        findings.push({
          severity: "error",
          rule: "operation-has-responses",
          path: routePath,
          method,
          message: `Documented operation ${method} ${routePath} has no response definitions.`,
        });
        continue;
      }

      if (MUTATING_METHODS.has(method)) {
        const has4xx = statusCodes.some((code) => /^4\d\d$/.test(code));
        if (!has4xx) {
          findings.push({
            severity: "error",
            rule: "mutating-route-documents-4xx",
            path: routePath,
            method,
            message: `Mutating operation ${method} ${routePath} does not document any 4xx error response (found: ${statusCodes.join(", ")}).`,
          });
        }
      }

      if (approvedPublicOps !== null) {
        const effectiveSecurity = Array.isArray(op.security)
          ? op.security
          : hasGlobalSecurity
            ? spec.security
            : [];
        const isPublicInSpec = effectiveSecurity.length === 0;
        if (isPublicInSpec && !approvedPublicOps.has(`${method} ${routePath}`)) {
          findings.push({
            severity: "error",
            rule: "unapproved-public-route",
            path: routePath,
            method,
            message: `Operation ${method} ${routePath} is unauthenticated (security: []) in docs/architecture/openapi.json without approval in public-endpoints-allowlist.json.`,
          });
        }
      }

      // Strict-mode contract checks (warn in default mode, fail in --strict mode)
      if (!op.operationId && !op.summary) {
        findings.push({
          severity: strict ? "error" : "warn",
          rule: "operation-has-metadata",
          path: routePath,
          method,
          message: `Operation ${method} ${routePath} is missing both operationId and summary.`,
        });
      }

      if (requiredPathParams.length > 0) {
        const opParams = Array.isArray(op.parameters) ? op.parameters : [];
        const declaredPathParams = new Set(
          [...pathLevelParams, ...opParams]
            .filter((p) => p && typeof p === "object" && p.in === "path" && typeof p.name === "string")
            .map((p) => p.name),
        );
        for (const paramName of requiredPathParams) {
          if (!declaredPathParams.has(paramName)) {
            findings.push({
              severity: strict ? "error" : "warn",
              rule: "path-param-declared",
              path: routePath,
              method,
              message: `Path parameter "{${paramName}}" in ${method} ${routePath} is not declared in OpenAPI parameters.`,
            });
          }
        }
      }
    }
  }

  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warn").length;

  return {
    ok: errors === 0 && (!strict || warnings === 0),
    strict,
    specPath,
    routeFilesChecked: filesChecked.size,
    documentedOperations,
    errors,
    warnings,
    findings,
  };
}

function main() {
  const argv = process.argv.slice(2);
  let rootDir = process.cwd();
  let json = false;
  let strict = false;
  let publicAllowlistPath;

  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg === "--strict") strict = true;
    else if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
    else if (arg.startsWith("--public-allowlist=")) {
      publicAllowlistPath = arg.slice("--public-allowlist=".length);
    }
  }

  const report = auditOpenApiContract(rootDir, { strict, publicAllowlistPath });

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[tier1:api] Checked ${report.routeFilesChecked} route file(s) and ${report.documentedOperations} documented operation(s): ${report.errors} error(s), ${report.warnings} warning(s).`,
    );
    for (const f of report.findings) {
      const level = f.severity.toUpperCase();
      const target = f.method ? `${f.method} ${f.path}` : f.path;
      console.log(`  [${level}] ${target} (${f.rule}) ${f.message}`);
    }
  }

  process.exit(report.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
