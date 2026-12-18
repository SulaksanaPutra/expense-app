#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-client-http-contracts.mjs
 *
 * Deterministic Tier 1 AST guard enforcing the client 404-for-empty & error-handling
 * contract documented in CODING_STYLE.md under `src/app/(app)/**` and `src/components/**`:
 *
 *  1. `no-unsafe-res-ok-null-fallback`:
 *     Client code must NEVER swallow non-404 errors via `res.ok ? res.json() : null`
 *     (or `!res.ok ? null : res.json()`). Use `fetchJsonOrNull` / `fetchJsonOrEmptyList`
 *     from `@/utils/http` instead.
 *  2. `no-collection-fetch-json`:
 *     GET requests to 404-for-empty collection/report/search endpoints (`/api/expenses`,
 *     `/api/settlements`, `/api/reminders`, `/api/search`, `/api/groups/.../balances`,
 *     `/debts`, `/audit-logs`, `/billing-cycles`, `/invites`, `/summary`) must use
 *     `fetchJsonOrEmptyList` (not raw `fetchJson`) so HTTP 404 `RECORD_NOT_FOUND`
 *     renders clean empty states instead of error banners.
 *  3. `no-silent-fetch-catch`:
 *     Empty `catch {}` blocks (or `catch { return null; }`) wrapping `fetch` / `fetchJson*`
 *     calls are forbidden because they mask 401/403/500 failures.
 *
 * Exports:
 *   - auditClientHttpContracts(rootDir)
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-client-http-contracts.mjs [--root=.] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([".ts", ".tsx"]);

const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/**
 * Regex matching 404-for-empty collection, report, and search API endpoints.
 * Entity-by-ID lookups (e.g. `/api/expenses/${id}` or `/api/groups/${id}`) are excluded.
 */
const DEFAULT_COLLECTION_ENDPOINT_PATTERNS = [
  /\/api\/expenses(?:\?|$)/,
  /\/api\/expenses\/[^/?#]+\/(?:revisions|adjustments)(?:\?|$)/,
  /\/api\/reports\/expenses(?:\?|$)/,
  /\/api\/settlements(?:\?|$)/,
  /\/api\/reminders(?:\?|$)/,
  /\/api\/notifications(?:\?|$)/,
  /\/api\/search(?:\?|$)/,
  /\/api\/groups(?:\?|$)/,
  /\/api\/groups\/[^/?#]+\/(?:members|balances|debts|audit-logs|billing-cycles|cycle-summaries|invites|summary)(?:\?|$)/,
];

/**
 * Fallback regex matching optional singleton GET endpoints that return 404 RECORD_NOT_FOUND
 * when no row exists and must use `fetchJsonOrNull`.
 */
const DEFAULT_OPTIONAL_SINGLETON_ENDPOINT_PATTERNS = [
  /\/api\/groups\/[^/?#]+\/settings(?:\?|$)/,
  /\/api\/realtime\/events(?:\?|$)/,
  /\/api\/fx(?:\?|$)/,
];

function openApiPathToRegex(routePath) {
  const escaped = routePath
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\\\{[^}]+\\\}/g, "[^/?#]+");
  return new RegExp(`${escaped}(?:\\?|$)`);
}

function isCollectionOpenApiGet(routePath, getOp) {
  // Entity-by-ID paths like /api/groups/{id} are not collections
  if (/\{[^}]+\}$/.test(routePath)) return false;
  const schema200 =
    getOp?.responses?.["200"]?.content?.["application/json"]?.schema;
  if (schema200) {
    if (schema200.type === "array") return true;
    const props = schema200.properties;
    if (props && typeof props === "object") {
      for (const val of Object.values(props)) {
        if (val && typeof val === "object" && val.type === "array") {
          return true;
        }
      }
    }
    return false;
  }
  return /\/(?:expenses|revisions|adjustments|settlements|reminders|notifications|search|groups|members|balances|debts|audit-logs|billing-cycles|cycle-summaries|invites|summary)$/.test(
    routePath,
  );
}

/**
 * Dynamically derives 404-for-empty collection and optional-singleton GET endpoint
 * patterns from `docs/architecture/openapi.json` when available, falling back to
 * the canonical defaults when the spec is absent.
 */
function resolveEndpointPatterns(rootDir) {
  const specPath = path.join(rootDir, "docs", "architecture", "openapi.json");
  if (!fs.existsSync(specPath)) {
    return {
      collectionPatterns: DEFAULT_COLLECTION_ENDPOINT_PATTERNS,
      singletonPatterns: DEFAULT_OPTIONAL_SINGLETON_ENDPOINT_PATTERNS,
      source: "defaults",
    };
  }
  try {
    const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
    const paths = spec?.paths;
    if (!paths || typeof paths !== "object") {
      return {
        collectionPatterns: DEFAULT_COLLECTION_ENDPOINT_PATTERNS,
        singletonPatterns: DEFAULT_OPTIONAL_SINGLETON_ENDPOINT_PATTERNS,
        source: "defaults",
      };
    }
    const collectionPatterns = [];
    const singletonPatterns = [];
    for (const [routePath, pathItem] of Object.entries(paths)) {
      if (!pathItem || typeof pathItem !== "object") continue;
      const getOp = pathItem.get;
      if (!getOp || typeof getOp !== "object") continue;
      const has404 = Boolean(getOp.responses && getOp.responses["404"]);
      if (!has404) continue;
      // Skip entity-by-ID routes (e.g. /api/expenses/{id})
      if (/\{[^}]+\}$/.test(routePath)) continue;
      const re = openApiPathToRegex(routePath);
      if (isCollectionOpenApiGet(routePath, getOp)) {
        collectionPatterns.push(re);
      } else {
        singletonPatterns.push(re);
      }
    }
    if (collectionPatterns.length === 0 && singletonPatterns.length === 0) {
      return {
        collectionPatterns: DEFAULT_COLLECTION_ENDPOINT_PATTERNS,
        singletonPatterns: DEFAULT_OPTIONAL_SINGLETON_ENDPOINT_PATTERNS,
        source: "defaults",
      };
    }
    return { collectionPatterns, singletonPatterns, source: "openapi.json" };
  } catch {
    return {
      collectionPatterns: DEFAULT_COLLECTION_ENDPOINT_PATTERNS,
      singletonPatterns: DEFAULT_OPTIONAL_SINGLETON_ENDPOINT_PATTERNS,
      source: "defaults",
    };
  }
}

function walkTsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".next" ||
      entry.name === "coverage"
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, out);
    } else if (
      entry.isFile() &&
      CODE_EXTENSIONS.has(path.extname(entry.name)) &&
      !entry.name.endsWith(".d.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).replace(/\\/g, "/");
}

function getLine(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function unwrapExpr(node) {
  let cur = node;
  while (cur) {
    if (ts.isParenthesizedExpression(cur)) {
      cur = cur.expression;
    } else if (ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur)) {
      cur = cur.expression;
    } else if (ts.isNonNullExpression(cur)) {
      cur = cur.expression;
    } else {
      break;
    }
  }
  return cur;
}

function extractUrlSample(expr) {
  const node = unwrapExpr(expr);
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text;
    for (const span of node.templateSpans) {
      // If the dynamic expression sits right after a path segment with no `/` or `?`
      // (e.g. `/api/expenses${qs}`), treat it as an optional query suffix instead of gluing `__PARAM__` onto the segment.
      const prevChar = text[text.length - 1] ?? "";
      const placeholder =
        prevChar &&
        prevChar !== "/" &&
        prevChar !== "?" &&
        prevChar !== "=" &&
        prevChar !== "&"
          ? "?__QUERY__"
          : "__PARAM__";
      text += placeholder + span.literal.text;
    }
    return text;
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const left = extractUrlSample(node.left);
    const right = extractUrlSample(node.right);
    if (left !== null && right !== null) return left + right;
    if (left !== null) return left + "__PARAM__";
  }
  return null;
}

function isCollectionEndpointUrl(
  urlSample,
  patterns = DEFAULT_COLLECTION_ENDPOINT_PATTERNS,
) {
  if (!urlSample) return false;
  return patterns.some((re) => re.test(urlSample));
}

function isOptionalSingletonEndpointUrl(
  urlSample,
  patterns = DEFAULT_OPTIONAL_SINGLETON_ENDPOINT_PATTERNS,
) {
  if (!urlSample) return false;
  return patterns.some((re) => re.test(urlSample));
}

function hasMutatingMethodOption(initArg) {
  const node = unwrapExpr(initArg);
  if (!node || !ts.isObjectLiteralExpression(node)) return false;
  for (const prop of node.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key =
      ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
        ? prop.name.text
        : null;
    if (key !== "method") continue;
    const val = unwrapExpr(prop.initializer);
    if (
      val &&
      (ts.isStringLiteral(val) || ts.isNoSubstitutionTemplateLiteral(val))
    ) {
      return MUTATING_METHODS.has(val.text.toUpperCase());
    }
  }
  return false;
}

function isResOkAccess(expr) {
  const node = unwrapExpr(expr);
  if (!node || !ts.isPropertyAccessExpression(node)) return false;
  return node.name.text === "ok";
}

function isNegatedResOkAccess(expr) {
  const node = unwrapExpr(expr);
  if (
    !node ||
    !ts.isPrefixUnaryExpression(node) ||
    node.operator !== ts.SyntaxKind.ExclamationToken
  ) {
    return false;
  }
  return isResOkAccess(node.operand);
}

function isResJsonCall(expr) {
  let node = unwrapExpr(expr);
  if (node && ts.isAwaitExpression(node)) {
    node = unwrapExpr(node.expression);
  }
  if (!node || !ts.isCallExpression(node)) return false;
  if (!ts.isPropertyAccessExpression(node.expression)) return false;
  return node.expression.name.text === "json";
}

function isNullishLiteral(expr) {
  const node = unwrapExpr(expr);
  if (!node) return false;
  if (
    node.kind === ts.SyntaxKind.NullKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword
  )
    return true;
  if (ts.isIdentifier(node) && node.text === "undefined") return true;
  if (ts.isArrayLiteralExpression(node) && node.elements.length === 0)
    return true;
  if (ts.isObjectLiteralExpression(node) && node.properties.length === 0)
    return true;
  return false;
}

function containsFetchCall(node, fetchAliases = new Set()) {
  let found = false;
  function walk(n) {
    if (found) return;
    if (ts.isCallExpression(n)) {
      const callee = unwrapExpr(n.expression);
      if (
        callee &&
        ts.isIdentifier(callee) &&
        (callee.text === "fetch" ||
          callee.text === "fetchJson" ||
          callee.text === "fetchJsonOrEmptyList" ||
          callee.text === "fetchJsonOrNull" ||
          callee.text === "axios" ||
          fetchAliases.has(callee.text))
      ) {
        found = true;
        return;
      }
      if (
        callee &&
        ts.isPropertyAccessExpression(callee) &&
        ((ts.isIdentifier(callee.expression) &&
          (callee.expression.text === "axios" ||
            callee.expression.text === "window" ||
            callee.expression.text === "globalThis") &&
          (callee.name.text === "fetch" ||
            callee.name.text === "get" ||
            callee.name.text === "post" ||
            callee.name.text === "put" ||
            callee.name.text === "patch" ||
            callee.name.text === "delete" ||
            callee.name.text === "request")) ||
          (ts.isIdentifier(callee.expression) &&
            callee.expression.text === "navigator" &&
            callee.name.text === "sendBeacon"))
      ) {
        found = true;
        return;
      }
    }
    if (
      ts.isNewExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === "XMLHttpRequest"
    ) {
      found = true;
      return;
    }
    ts.forEachChild(n, walk);
  }
  walk(node);
  return found;
}

function isSilentCatchBlock(block) {
  if (!block || !ts.isBlock(block)) return false;
  if (block.statements.length === 0) return true;
  if (block.statements.length === 1) {
    const stmt = block.statements[0];
    if (ts.isReturnStatement(stmt)) {
      if (!stmt.expression || isNullishLiteral(stmt.expression)) {
        return true;
      }
    }
  }
  return false;
}

function inspectFile(sf, rel, add, endpointPatterns) {
  // Collect local const URL variables and aliased fetch references
  const localUrlSamples = new Map();
  const fetchAliases = new Set();

  function collectUrls(node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      const init = unwrapExpr(node.initializer);
      if (
        init &&
        ((ts.isIdentifier(init) &&
          (init.text === "fetch" || init.text === "fetchJson")) ||
          (ts.isPropertyAccessExpression(init) && init.name.text === "fetch"))
      ) {
        fetchAliases.add(node.name.text);
      }
      const sample = extractUrlSample(node.initializer);
      if (sample && sample.includes("/api/")) {
        localUrlSamples.set(node.name.text, sample);
      }
    }
    ts.forEachChild(node, collectUrls);
  }
  collectUrls(sf);

  function resolveUrlSample(expr) {
    const direct = extractUrlSample(expr);
    if (direct) return direct;
    const node = unwrapExpr(expr);
    if (node && ts.isIdentifier(node) && localUrlSamples.has(node.text)) {
      return localUrlSamples.get(node.text);
    }
    return null;
  }

  function visit(node) {
    // Rule 1: `res.ok ? res.json() : null` or `!res.ok ? null : res.json()`
    if (ts.isConditionalExpression(node)) {
      const cond = unwrapExpr(node.condition);
      if (
        isResOkAccess(cond) &&
        isResJsonCall(node.whenTrue) &&
        isNullishLiteral(node.whenFalse)
      ) {
        add(
          "no-unsafe-res-ok-null-fallback",
          rel,
          getLine(sf, node),
          `Unsafe "res.ok ? res.json() : null" silently swallows 401/403/500 errors; use fetchJsonOrNull() or fetchJsonOrEmptyList() from @/utils/http.`,
        );
      } else if (
        isNegatedResOkAccess(cond) &&
        isNullishLiteral(node.whenTrue) &&
        isResJsonCall(node.whenFalse)
      ) {
        add(
          "no-unsafe-res-ok-null-fallback",
          rel,
          getLine(sf, node),
          `Unsafe "!res.ok ? null : res.json()" silently swallows 401/403/500 errors; use fetchJsonOrNull() or fetchJsonOrEmptyList() from @/utils/http.`,
        );
      }
    }

    // Rule 1b: `if (!res.ok) return null/undefined` or `if (res.status >= 400) return null/undefined`
    if (ts.isIfStatement(node)) {
      const cond = unwrapExpr(node.expression);
      const isStatusFailureCheck =
        isNegatedResOkAccess(cond) ||
        (cond &&
          ts.isBinaryExpression(cond) &&
          (cond.operatorToken.kind === ts.SyntaxKind.GreaterThanEqualsToken ||
            cond.operatorToken.kind === ts.SyntaxKind.GreaterThanToken) &&
          ts.isPropertyAccessExpression(unwrapExpr(cond.left)) &&
          unwrapExpr(cond.left).name.text === "status" &&
          ts.isNumericLiteral(unwrapExpr(cond.right)) &&
          Number(unwrapExpr(cond.right).text) >= 400);
      if (isStatusFailureCheck) {
        const thenStmt = node.thenStatement;
        const returnsNullish =
          (ts.isReturnStatement(thenStmt) &&
            (!thenStmt.expression || isNullishLiteral(thenStmt.expression))) ||
          (ts.isBlock(thenStmt) && isSilentCatchBlock(thenStmt));
        if (returnsNullish) {
          add(
            "no-unsafe-res-ok-null-fallback",
            rel,
            getLine(sf, node),
            `Unsafe "if (!res.ok / res.status >= 400) return null" silently swallows 401/403/500 errors; use fetchJsonOrNull() or fetchJsonOrEmptyList() from @/utils/http.`,
          );
        }
      }
    }

    // Rule 2: `fetch(...)` or `fetchJson(...)` called on 404-for-empty collection/report/search
    //         or optional-singleton GET endpoints instead of `fetchJsonOrEmptyList` / `fetchJsonOrNull`
    if (ts.isCallExpression(node)) {
      const callee = unwrapExpr(node.expression);
      if (
        callee &&
        ts.isIdentifier(callee) &&
        (callee.text === "fetchJson" ||
          callee.text === "fetch" ||
          fetchAliases.has(callee.text))
      ) {
        const urlArg = node.arguments[0];
        const initArg = node.arguments[1];
        if (urlArg && !hasMutatingMethodOption(initArg)) {
          const sample = resolveUrlSample(urlArg);
          if (
            isCollectionEndpointUrl(sample, endpointPatterns.collectionPatterns)
          ) {
            add(
              "no-collection-fetch-json",
              rel,
              getLine(sf, node),
              `Collection/report/search GET "${sample}" uses ${callee.text}() instead of fetchJsonOrEmptyList(); empty 404 RECORD_NOT_FOUND responses will surface error banners or mask failures.`,
            );
          } else if (
            isOptionalSingletonEndpointUrl(
              sample,
              endpointPatterns.singletonPatterns,
            )
          ) {
            add(
              "no-raw-singleton-get-fetch",
              rel,
              getLine(sf, node),
              `Optional singleton GET "${sample}" uses ${callee.text}() instead of fetchJsonOrNull(); empty 404 RECORD_NOT_FOUND responses or 401/403/500 errors will not be handled canonically.`,
            );
          }
        }
      }
    }

    // Rule 3: Empty catch {} or `catch { return null; }` wrapping fetch/fetchJson*, `.catch(() => null/{})`, or `.then(ok, () => null)`
    if (ts.isTryStatement(node) && node.catchClause) {
      if (
        containsFetchCall(node.tryBlock, fetchAliases) &&
        isSilentCatchBlock(node.catchClause.block)
      ) {
        add(
          "no-silent-fetch-catch",
          rel,
          getLine(sf, node.catchClause),
          `Silent catch block around fetch/fetchJson masks HTTP 401/403/500 errors; handle errors explicitly or use fetchJsonOrEmptyList()/fetchJsonOrNull().`,
        );
      }
    }

    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "then" &&
      node.arguments.length >= 2 &&
      containsFetchCall(node.expression.expression, fetchAliases)
    ) {
      const rejectHandler = unwrapExpr(node.arguments[1]);
      if (
        rejectHandler &&
        (ts.isArrowFunction(rejectHandler) ||
          ts.isFunctionExpression(rejectHandler))
      ) {
        const isSilentHandler = ts.isBlock(rejectHandler.body)
          ? isSilentCatchBlock(rejectHandler.body)
          : isNullishLiteral(rejectHandler.body);
        if (isSilentHandler) {
          add(
            "no-silent-fetch-catch",
            rel,
            getLine(sf, node),
            `Silent .then(onFulfilled, () => null) rejection handler on fetch/fetchJson masks HTTP 401/403/500 errors; handle errors explicitly.`,
          );
        }
      }
    }

    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "catch" &&
      node.arguments.length >= 1 &&
      containsFetchCall(node.expression.expression, fetchAliases)
    ) {
      const handler = unwrapExpr(node.arguments[0]);
      if (
        handler &&
        (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler))
      ) {
        const isSilentHandler = ts.isBlock(handler.body)
          ? isSilentCatchBlock(handler.body)
          : isNullishLiteral(handler.body);
        if (isSilentHandler) {
          add(
            "no-silent-fetch-catch",
            rel,
            getLine(sf, node),
            `Silent .catch() handler on fetch/fetchJson masks HTTP 401/403/500 errors; handle errors explicitly or use fetchJsonOrEmptyList()/fetchJsonOrNull().`,
          );
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  if (rel.startsWith("src/utils/") && rel !== "src/utils/http.ts") {
    const checkUtilsNetwork = (node) => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        if (
          ts.isIdentifier(callee) &&
          (callee.text === "fetch" || callee.text === "axios")
        ) {
          add(
            "no-network-io-outside-http-util",
            rel,
            getLine(sf, node),
            `Direct network call "${callee.text}()" is forbidden in "${rel}"; route all client HTTP calls through src/utils/http.ts.`,
          );
        } else if (
          ts.isPropertyAccessExpression(callee) &&
          ((ts.isIdentifier(callee.expression) &&
            callee.expression.text === "axios") ||
            callee.name.text === "fetch")
        ) {
          add(
            "no-network-io-outside-http-util",
            rel,
            getLine(sf, node),
            `Direct network call "${callee.getText(sf)}()" is forbidden in "${rel}"; route all client HTTP calls through src/utils/http.ts.`,
          );
        } else if (
          ts.isElementAccessExpression(callee) &&
          (ts.isStringLiteral(callee.argumentExpression) ||
            ts.isNoSubstitutionTemplateLiteral(callee.argumentExpression)) &&
          ["fetch", "axios", "sendBeacon"].includes(
            callee.argumentExpression.text,
          )
        ) {
          add(
            "no-network-io-outside-http-util",
            rel,
            getLine(sf, node),
            `Direct bracket network call "${callee.getText(sf)}()" is forbidden in "${rel}"; route all client HTTP calls through src/utils/http.ts.`,
          );
        }
      } else if (
        ts.isNewExpression(node) &&
        ts.isIdentifier(node.expression) &&
        (node.expression.text === "XMLHttpRequest" ||
          node.expression.text === "EventSource" ||
          node.expression.text === "WebSocket")
      ) {
        add(
          "no-network-io-outside-http-util",
          rel,
          getLine(sf, node),
          `Direct network primitive "new ${node.expression.text}()" is forbidden in "${rel}"; route all client HTTP calls through src/utils/http.ts.`,
        );
      } else if (
        ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        (node.moduleSpecifier.text === "axios" ||
          node.moduleSpecifier.text.startsWith("axios/"))
      ) {
        add(
          "no-network-io-outside-http-util",
          rel,
          getLine(sf, node),
          `Importing "axios" is forbidden in "${rel}"; route all client HTTP calls through src/utils/http.ts.`,
        );
      }
      ts.forEachChild(node, checkUtilsNetwork);
    };
    checkUtilsNetwork(sf);
  }

  visit(sf);
}

/**
 * Audits client HTTP contract adherence under `src/app/(app)` and `src/components`.
 *
 * @param {string} [rootDir]
 */
export function auditClientHttpContracts(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const targetDirs = [
    path.join(root, "src", "app"),
    path.join(root, "src", "components"),
    path.join(root, "src", "hooks"),
    path.join(root, "src", "stores"),
    path.join(root, "src", "lib", "api"),
    path.join(root, "src", "utils"),
  ];

  const files = [];
  for (const dir of targetDirs) {
    walkTsFiles(dir, files);
  }
  const clientFiles = files.filter((f) => {
    const rel = toPosixRel(root, f);
    if (rel.startsWith("src/app/api/")) return false;
    if (rel === "src/utils/http.ts") return false;
    return true;
  });

  const violations = [];
  const add = (rule, file, line, message) => {
    violations.push({ rule, file, line, severity: "error", message });
  };

  const endpointPatterns = resolveEndpointPatterns(root);

  for (const fullPath of clientFiles) {
    const rel = toPosixRel(root, fullPath);
    const text = fs.readFileSync(fullPath, "utf8");
    const scriptKind = fullPath.endsWith(".tsx")
      ? ts.ScriptKind.TSX
      : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(
      fullPath,
      text,
      ts.ScriptTarget.Latest,
      true,
      scriptKind,
    );
    inspectFile(sf, rel, add, endpointPatterns);
  }

  return {
    ok: violations.length === 0,
    rootDir: root,
    endpointSource: endpointPatterns.source,
    filesChecked: clientFiles.length,
    errors: violations.length,
    violations,
  };
}

function main() {
  const argv = process.argv.slice(2);
  let rootDir = process.cwd();
  let json = false;

  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
  }

  const report = auditClientHttpContracts(rootDir);

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[tier1:client-http-contracts] Audited ${report.filesChecked} client file(s): ${report.errors} error(s).`,
    );
    for (const v of report.violations) {
      console.log(`  [ERROR] ${v.file}:${v.line} (${v.rule}) ${v.message}`);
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
