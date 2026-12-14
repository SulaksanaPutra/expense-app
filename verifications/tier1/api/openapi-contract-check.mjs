#!/usr/bin/env node
/**
 * verifications/tier1/api/openapi-contract-check.mjs
 *
 * Zero-dependency deterministic OpenAPI contract auditor verifying
 * `docs/architecture/openapi.json` against `src/app/api/[[...route]]/route.ts`.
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

function toOpenApiPath(rawPath, basePath) {
  const withLeadingSlash = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const fullPath =
    basePath && !withLeadingSlash.startsWith(`${basePath}/`) && withLeadingSlash !== basePath
      ? `${basePath}${withLeadingSlash === "/" ? "" : withLeadingSlash}`
      : withLeadingSlash;
  return fullPath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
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

function extractCatchAllRoutes(sourceText) {
  const cleanSource = stripTsComments(sourceText);
  const basePathMatch = cleanSource.match(/\.basePath\(\s*["']([^"']+)["']\s*\)/);
  const basePath = basePathMatch ? basePathMatch[1].replace(/\/+$/, "") : "/api";

  const routes = [];
  const routeRe =
    /\bapp\.(get|post|put|patch|delete)\s*\(\s*["']([^"']+)["']/gi;
  let match;
  while ((match = routeRe.exec(cleanSource)) !== null) {
    const method = match[1].toUpperCase();
    const openApiPath = toOpenApiPath(match[2], basePath);
    routes.push({ method, openApiPath });
  }
  return routes;
}

/**
 * Audits `docs/architecture/openapi.json` against `src/app/api/[[...route]]/route.ts`.
 *
 * @param {string} [rootDir]
 * @param {{ strict?: boolean }} [options]
 */
export function auditOpenApiContract(rootDir = process.cwd(), options = {}) {
  const root = path.resolve(rootDir);
  const specPath = path.join(root, "docs", "architecture", "openapi.json");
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
      specPath,
      routeFilesChecked: 0,
      documentedOperations: 0,
      errors: 1,
      warnings: 0,
      findings,
    };
  }

  const catchAllSource = fs.readFileSync(catchAllPath, "utf8");
  const declaredRoutes = extractCatchAllRoutes(catchAllSource);
  const relSource = "src/app/api/[[...route]]/route.ts";

  for (const { method, openApiPath } of declaredRoutes) {
    const pathItem = spec.paths[openApiPath];
    if (!pathItem || typeof pathItem !== "object") {
      findings.push({
        severity: "error",
        rule: "route-documented-in-openapi",
        path: openApiPath,
        source: relSource,
        message: `Route "${openApiPath}" (${relSource}) is not documented in docs/architecture/openapi.json. Run "npm run docs:api".`,
      });
      continue;
    }
    if (!pathItem[method.toLowerCase()]) {
      findings.push({
        severity: "error",
        rule: "method-documented-in-openapi",
        path: openApiPath,
        method,
        source: relSource,
        message: `Handler ${method} ${openApiPath} (${relSource}) is missing from docs/architecture/openapi.json. Run "npm run docs:api".`,
      });
    }
  }

  const declaredSet = new Set(
    declaredRoutes.map(({ method, openApiPath }) => `${method} ${openApiPath}`),
  );

  let documentedOperations = 0;
  for (const [routePath, pathItem] of Object.entries(spec.paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;

    for (const method of HTTP_METHODS) {
      const op = pathItem[method.toLowerCase()];
      if (!op || typeof op !== "object") continue;

      documentedOperations += 1;
      if (!declaredSet.has(`${method} ${routePath}`)) {
        findings.push({
          severity: "error",
          rule: "openapi-no-stale-route",
          path: routePath,
          method,
          message: `OpenAPI documents ${method} ${routePath}, which is not declared in ${relSource}. Run "npm run docs:api".`,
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
    }
  }

  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warn").length;

  return {
    ok: errors === 0,
    specPath,
    routeFilesChecked: 1,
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

  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg === "--strict") strict = true;
    else if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
  }

  const report = auditOpenApiContract(rootDir, { strict });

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
