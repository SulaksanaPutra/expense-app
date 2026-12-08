#!/usr/bin/env node
/**
 * verifications/tier1/api/openapi-contract-check.mjs
 *
 * Zero-dependency deterministic OpenAPI contract auditor verifying
 * `docs/architecture/openapi.json` against `src/app/api/**\/route.ts`.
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

function asciiCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Recursively collects all `route.ts` files under `src/app/api`.
 * @param {string} dir
 * @returns {string[]}
 */
function collectRouteFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => asciiCompare(a.name, b.name));

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectRouteFiles(fullPath));
    } else if (entry.isFile() && entry.name === "route.ts") {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Maps a Next.js App Router `route.ts` path to its OpenAPI path template.
 * @param {string} apiDir
 * @param {string} filePath
 * @returns {string}
 */
function toOpenApiPath(apiDir, filePath) {
  const relToApi = path.relative(apiDir, path.dirname(filePath));
  const rawSegments = relToApi ? relToApi.split(path.sep) : [];
  const urlSegments = [];

  for (const seg of rawSegments) {
    // Skip Next.js route groups like (internal)
    if (/^\([^)]+\)$/.test(seg)) continue;

    const optCatchAll = seg.match(/^\[\[\.\.\.(.+)\]\]$/);
    if (optCatchAll) {
      urlSegments.push(`{${optCatchAll[1]}}`);
      continue;
    }

    const catchAll = seg.match(/^\[\.\.\.(.+)\]$/);
    if (catchAll) {
      urlSegments.push(`{${catchAll[1]}}`);
      continue;
    }

    const dynamic = seg.match(/^\[(.+)\]$/);
    if (dynamic) {
      urlSegments.push(`{${dynamic[1]}}`);
      continue;
    }

    urlSegments.push(seg);
  }

  return `/api${urlSegments.length ? "/" + urlSegments.join("/") : ""}`;
}

/**
 * Extracts exported HTTP handler names (GET/POST/PUT/PATCH/DELETE) using
 * deterministic regex matching (zero third-party parser dependencies).
 * @param {string} sourceText
 * @returns {string[]}
 */
function extractExportedMethods(sourceText) {
  const found = new Set();

  // export async function GET(...) / export function POST(...)
  const fnRe = /\bexport\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g;
  let match;
  while ((match = fnRe.exec(sourceText)) !== null) {
    found.add(match[1]);
  }

  // export const GET = ... / export let POST = ...
  const varRe = /\bexport\s+(?:const|let|var)\s+(GET|POST|PUT|PATCH|DELETE)\b/g;
  while ((match = varRe.exec(sourceText)) !== null) {
    found.add(match[1]);
  }

  return HTTP_METHODS.filter((m) => found.has(m));
}

/**
 * Audits `docs/architecture/openapi.json` against `src/app/api/**\/route.ts`.
 *
 * @param {string} [rootDir]
 * @param {{ strict?: boolean }} [options]
 */
export function auditOpenApiContract(rootDir = process.cwd(), options = {}) {
  const root = path.resolve(rootDir);
  const specPath = path.join(root, "docs", "architecture", "openapi.json");
  const apiDir = path.join(root, "src", "app", "api");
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

  // 1. Verify every src/app/api/**/route.ts handler is documented in openapi.json
  const routeFiles = collectRouteFiles(apiDir);
  for (const filePath of routeFiles) {
    const openApiPath = toOpenApiPath(apiDir, filePath);
    const sourceText = fs.readFileSync(filePath, "utf8");
    const methods = extractExportedMethods(sourceText);
    const relSource = path.relative(root, filePath).replace(/\\/g, "/");

    if (methods.length === 0) continue;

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

    for (const method of methods) {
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
  }

  // 2. Verify every documented operation has responses, and mutating routes document 4xx responses
  let documentedOperations = 0;
  for (const [routePath, pathItem] of Object.entries(spec.paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;

    for (const method of HTTP_METHODS) {
      const op = pathItem[method.toLowerCase()];
      if (!op || typeof op !== "object") continue;

      documentedOperations += 1;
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
        const isNotImplementedStub =
          statusCodes.length === 1 && statusCodes[0] === "501";
        const has4xx = statusCodes.some((code) => /^4\d\d$/.test(code));
        if (!has4xx && !isNotImplementedStub) {
          const isInternalCron = routePath.startsWith("/api/cron/");
          findings.push({
            severity: isInternalCron && !options.strict ? "warn" : "error",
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
    routeFilesChecked: routeFiles.length,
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
