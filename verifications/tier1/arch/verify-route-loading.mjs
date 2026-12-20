#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-route-loading.mjs
 *
 * Tier 1 architectural gate ensuring every authenticated App Router page under
 * `src/app/(app)/**` provides a sibling `loading.tsx` skeleton with proper
 * accessibility attributes (`role="status"` and `aria-busy="true"`).
 *
 * Usage:
 *   node verifications/tier1/arch/verify-route-loading.mjs [--root=.] [--json] [--verbose]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Recursively finds all `page.tsx` files under `dir`.
 *
 * @param {string} dir
 * @returns {string[]}
 */
function findPageFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findPageFiles(full));
    } else if (entry.isFile() && /^page\.(tsx|ts|jsx|js)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

/**
 * Verifies every `src/app/(app)/**` route with a `page.tsx` has an accessible
 * sibling `loading.tsx`.
 *
 * @param {{ rootDir?: string }} [options]
 * @returns {{
 *   ok: boolean,
 *   routesScanned: number,
 *   violationCount: number,
 *   violations: Array<{ route: string, file: string, rule: string, message: string }>
 * }}
 */
export function verifyRouteLoading({ rootDir = process.cwd() } = {}) {
  const absRoot = path.resolve(rootDir);
  const appGroupDir = path.join(absRoot, "src", "app", "(app)");
  const pageFiles = findPageFiles(appGroupDir);
  const violations = [];

  for (const pageFile of pageFiles) {
    const routeDir = path.dirname(pageFile);
    const relRoute = path.relative(absRoot, routeDir).replace(/\\/g, "/");
    const loadingCandidates = [
      path.join(routeDir, "loading.tsx"),
      path.join(routeDir, "loading.ts"),
      path.join(routeDir, "loading.jsx"),
      path.join(routeDir, "loading.js"),
    ];
    const loadingFile = loadingCandidates.find((candidate) =>
      fs.existsSync(candidate),
    );

    if (!loadingFile) {
      violations.push({
        route: relRoute,
        file: path.relative(absRoot, pageFile).replace(/\\/g, "/"),
        rule: "missing-route-loading-skeleton",
        message: `Route "${relRoute}" has a page.tsx but is missing a sibling loading.tsx skeleton.`,
      });
      continue;
    }

    const source = fs.readFileSync(loadingFile, "utf8");
    const relLoading = path.relative(absRoot, loadingFile).replace(/\\/g, "/");

    if (!/\bexport\s+default\b/.test(source)) {
      violations.push({
        route: relRoute,
        file: relLoading,
        rule: "loading-missing-default-export",
        message: `"${relLoading}" must default-export a loading skeleton component.`,
      });
    }

    if (!/role\s*=\s*["']status["']/.test(source)) {
      violations.push({
        route: relRoute,
        file: relLoading,
        rule: "loading-missing-role-status",
        message: `"${relLoading}" must include role="status" for accessible loading announcements.`,
      });
    }

    if (!/aria-busy\s*=\s*["']true["']/.test(source)) {
      violations.push({
        route: relRoute,
        file: relLoading,
        rule: "loading-missing-aria-busy",
        message: `"${relLoading}" must include aria-busy="true".`,
      });
    }
  }

  return {
    ok: violations.length === 0,
    routesScanned: pageFiles.length,
    violationCount: violations.length,
    violations,
  };
}

function main() {
  const args = process.argv.slice(2);
  let rootDir = process.cwd();
  let jsonOutput = false;

  for (const arg of args) {
    if (arg.startsWith("--root=")) {
      rootDir = arg.slice("--root=".length);
    } else if (arg === "--json") {
      jsonOutput = true;
    }
  }

  const result = verifyRouteLoading({ rootDir });

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (result.ok) {
    process.stdout.write(
      `[verify-route-loading] PASS: All ${result.routesScanned} app route(s) have accessible loading.tsx skeletons.\n`,
    );
  } else {
    process.stderr.write(
      `[verify-route-loading] FAIL: ${result.violationCount} route loading violation(s) across ${result.routesScanned} app route(s):\n`,
    );
    for (const v of result.violations) {
      process.stderr.write(`  - [${v.rule}] ${v.file}: ${v.message}\n`);
    }
  }

  process.exit(result.ok ? 0 : 1);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main();
}
