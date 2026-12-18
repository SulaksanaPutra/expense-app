#!/usr/bin/env node
/**
 * verifications/tier1/api/openapi-contract-check.mjs
 *
 * Deterministic AST-based OpenAPI contract auditor verifying
 * `docs/architecture/openapi.json` against `src/app/api/[[...route]]/route.ts`
 * (including mounted Hono sub-routers, factory routers, `.on()`, `.all()`,
 * bracket notation, per-router `.basePath()`, and strict security/4xx contracts).
 *
 * Exports:
 *   - auditOpenApiContract(rootDir, options)
 *
 * CLI usage:
 *   node verifications/tier1/api/openapi-contract-check.mjs [--root=.] [--json] [--strict] [--public-allowlist=<path>]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const HTTP_METHOD_SET = new Set(HTTP_METHODS);
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const STANDARD_4XX_CODES = new Set(["400", "401", "403", "422"]);
const AUTH_ERROR_CODES = new Set(["401", "403"]);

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

function walkAst(node, visitor) {
  visitor(node);
  ts.forEachChild(node, (child) => walkAst(child, visitor));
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
    `${candidateBase}.mts`,
    path.join(candidateBase, "index.ts"),
    path.join(candidateBase, "index.tsx"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      return c;
    }
  }
  return null;
}

function collectImportsAst(sourceFile) {
  const imports = new Map();
  for (const stmt of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(stmt) ||
      !ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      continue;
    }
    const spec = stmt.moduleSpecifier.text;
    const clause = stmt.importClause;
    if (!clause) continue;
    if (clause.name) {
      imports.set(clause.name.text, { spec, importedName: "default" });
    }
    if (clause.namedBindings) {
      if (ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          imports.set(el.name.text, {
            spec,
            importedName: el.propertyName ? el.propertyName.text : el.name.text,
          });
        }
      } else if (ts.isNamespaceImport(clause.namedBindings)) {
        imports.set(clause.namedBindings.name.text, {
          spec,
          importedName: "*",
        });
      }
    }
  }
  return imports;
}

function resolveStringExpr(node, constStrings) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isIdentifier(node) && constStrings.has(node.text)) {
    return constStrings.get(node.text);
  }
  if (ts.isTemplateExpression(node)) {
    let acc = node.head.text;
    for (const span of node.templateSpans) {
      const part = resolveStringExpr(span.expression, constStrings);
      if (part === null) return null;
      acc += part + span.literal.text;
    }
    return acc;
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const left = resolveStringExpr(node.left, constStrings);
    const right = resolveStringExpr(node.right, constStrings);
    if (left !== null && right !== null) return left + right;
  }
  return null;
}

function getRootReceiverIdentifier(expr) {
  let cur = expr;
  while (cur) {
    if (ts.isIdentifier(cur)) return cur.text;
    if (ts.isCallExpression(cur)) {
      cur = cur.expression;
    } else if (
      ts.isPropertyAccessExpression(cur) ||
      ts.isElementAccessExpression(cur)
    ) {
      cur = cur.expression;
    } else if (ts.isParenthesizedExpression(cur)) {
      cur = cur.expression;
    } else {
      return null;
    }
  }
  return null;
}

function collectChainedBasePaths(expr, constStrings) {
  const paths = [];
  let cur = expr;
  while (cur) {
    if (ts.isCallExpression(cur)) {
      if (
        ts.isPropertyAccessExpression(cur.expression) &&
        cur.expression.name.text === "basePath" &&
        cur.arguments.length >= 1
      ) {
        const bp = resolveStringExpr(cur.arguments[0], constStrings);
        if (bp) paths.unshift(bp);
      }
      cur =
        ts.isPropertyAccessExpression(cur.expression) ||
        ts.isElementAccessExpression(cur.expression)
          ? cur.expression.expression
          : null;
    } else if (ts.isParenthesizedExpression(cur)) {
      cur = cur.expression;
    } else {
      break;
    }
  }
  return paths;
}

function isNewHonoExpr(expr, honoCtors = new Set(["Hono"])) {
  let cur = expr;
  while (cur) {
    if (
      ts.isNewExpression(cur) &&
      ts.isIdentifier(cur.expression) &&
      honoCtors.has(cur.expression.text)
    ) {
      return true;
    }
    if (ts.isCallExpression(cur)) {
      if (
        ts.isPropertyAccessExpression(cur.expression) ||
        ts.isElementAccessExpression(cur.expression)
      ) {
        cur = cur.expression.expression;
        continue;
      }
    }
    if (ts.isParenthesizedExpression(cur)) {
      cur = cur.expression;
      continue;
    }
    break;
  }
  return false;
}

function isEffectivePublicSecurity(effectiveSecurity) {
  if (!Array.isArray(effectiveSecurity) || effectiveSecurity.length === 0) {
    return true;
  }
  return effectiveSecurity.some(
    (entry) =>
      !entry || typeof entry !== "object" || Object.keys(entry).length === 0,
  );
}

/**
 * Extracts Hono routes from a TS file using the TypeScript AST:
 * - per-router variable `.basePath(...)` scoping
 * - `.get/post/put/patch/delete(...)`, `.all(...)`, `.on(method | methods[], path, ...)`
 * - bracket calls `app["get"](...)` and dynamic `app[m](...)` detection
 * - variable/template path resolution and unresolvable dynamic path flagging
 * - mounted sub-routers via `.route("/prefix", subRouter)` and factory `.route("/prefix", createSubRouter())`
 */
function extractHonoRoutesFromFile(
  root,
  filePath,
  inheritedBasePath,
  visitedKeys,
  filesChecked,
  extractionFindings,
) {
  const absPath = path.resolve(filePath);
  const visitKey = `${absPath}::${inheritedBasePath}`;
  if (visitedKeys.has(visitKey) || !fs.existsSync(absPath)) {
    return [];
  }
  visitedKeys.add(visitKey);
  filesChecked.add(absPath);

  const relSource = path.relative(root, absPath).replace(/\\/g, "/");
  const sourceText = fs.readFileSync(absPath, "utf8");
  const sourceFile = ts.createSourceFile(
    absPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
  );

  const imports = collectImportsAst(sourceFile);
  const constStrings = new Map();
  const routerBasePaths = new Map();
  const localRouterVars = new Set();
  const localFunctions = new Map();

  // First pass: collect const string bindings, local functions, and router variables with their scoped basePaths
  walkAst(sourceFile, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      localFunctions.set(node.name.text, node);
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      const name = node.name.text;
      if (
        ts.isArrowFunction(node.initializer) ||
        ts.isFunctionExpression(node.initializer)
      ) {
        localFunctions.set(name, node.initializer);
      }
      const strVal = resolveStringExpr(node.initializer, constStrings);
      if (strVal !== null) {
        constStrings.set(name, strVal);
      }
      const honoCtors = new Set(["Hono"]);
      for (const imp of imports) {
        if (
          imp.spec === "hono" &&
          imp.importedName === "Hono" &&
          imp.localName
        ) {
          honoCtors.add(imp.localName);
        }
      }
      if (isNewHonoExpr(node.initializer, honoCtors)) {
        localRouterVars.add(name);
        const bps = collectChainedBasePaths(node.initializer, constStrings);
        let scoped = inheritedBasePath;
        for (const bp of bps) {
          scoped = joinRoutePaths(scoped, bp);
        }
        routerBasePaths.set(name, scoped);
      } else if (
        ts.isCallExpression(node.initializer) &&
        ts.isPropertyAccessExpression(node.initializer.expression) &&
        node.initializer.expression.name.text === "basePath"
      ) {
        const rootVar = getRootReceiverIdentifier(
          node.initializer.expression.expression,
        );
        const parentBase =
          (rootVar && routerBasePaths.get(rootVar)) || inheritedBasePath;
        const bps = collectChainedBasePaths(node.initializer, constStrings);
        let scoped = parentBase;
        for (const bp of bps) {
          scoped = joinRoutePaths(scoped, bp);
        }
        localRouterVars.add(name);
        routerBasePaths.set(name, scoped);
      } else if (
        ts.isIdentifier(node.initializer) &&
        localRouterVars.has(node.initializer.text)
      ) {
        localRouterVars.add(name);
        routerBasePaths.set(
          name,
          routerBasePaths.get(node.initializer.text) ?? inheritedBasePath,
        );
      }
    }
  });

  if (localRouterVars.size === 0) {
    localRouterVars.add("app");
    routerBasePaths.set("app", inheritedBasePath);
  }

  const routes = [];
  const inspectedLocalRouters = new Set();

  function getScopedBasePathForCall(callNode) {
    const callee = callNode.expression;
    const recv =
      ts.isPropertyAccessExpression(callee) ||
      ts.isElementAccessExpression(callee)
        ? callee.expression
        : null;
    if (!recv) return inheritedBasePath;
    const rootVar = getRootReceiverIdentifier(recv);
    let base = (rootVar && routerBasePaths.get(rootVar)) || inheritedBasePath;
    const inlineBps = collectChainedBasePaths(recv, constStrings);
    for (const bp of inlineBps) {
      base = joinRoutePaths(base, bp);
    }
    return base;
  }

  function extractMethodsFromOnArg(argNode) {
    if (!argNode) return [];
    const single = resolveStringExpr(argNode, constStrings);
    if (single) {
      const upper = single.toUpperCase();
      return HTTP_METHOD_SET.has(upper) ? [upper] : [];
    }
    if (ts.isArrayLiteralExpression(argNode)) {
      const out = [];
      for (const el of argNode.elements) {
        const s = resolveStringExpr(el, constStrings);
        if (s && HTTP_METHOD_SET.has(s.toUpperCase())) {
          out.push(s.toUpperCase());
        }
      }
      return out;
    }
    return null;
  }

  function scanNode(rootNode, overrideBasePath = null) {
    walkAst(rootNode, (node) => {
      if (!ts.isCallExpression(node)) return;
      const callee = node.expression;
      let methodName = null;
      let isDynamicMethod = false;

      if (ts.isPropertyAccessExpression(callee)) {
        methodName = callee.name.text;
      } else if (ts.isElementAccessExpression(callee)) {
        const recvVar = getRootReceiverIdentifier(callee.expression);
        const resolvedProp = resolveStringExpr(
          callee.argumentExpression,
          constStrings,
        );
        if (resolvedProp) {
          methodName = resolvedProp;
        } else if (
          recvVar &&
          localRouterVars.has(recvVar) &&
          node.arguments.length >= 2
        ) {
          isDynamicMethod = true;
        }
      }

      const recvVar =
        ts.isPropertyAccessExpression(callee) ||
        ts.isElementAccessExpression(callee)
          ? getRootReceiverIdentifier(callee.expression)
          : null;
      const isKnownRouter =
        (recvVar && localRouterVars.has(recvVar)) ||
        (ts.isPropertyAccessExpression(callee) &&
          isNewHonoExpr(callee.expression));

      const base = overrideBasePath ?? getScopedBasePathForCall(node);

      if (isDynamicMethod) {
        const line =
          sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
            .line + 1;
        extractionFindings.push({
          severity: "error",
          rule: "no-dynamic-route-registration",
          path: `${relSource}:${line}`,
          source: relSource,
          message: `Dynamic bracket HTTP method registration on router "${recvVar}" at ${relSource}:${line} cannot be statically verified against OpenAPI.`,
        });
        return;
      }

      if (!methodName) return;
      const lowerMethod = methodName.toLowerCase();

      // Standard `.get/post/put/patch/delete(path, ...handlers)`
      if (
        HTTP_METHOD_SET.has(methodName.toUpperCase()) &&
        node.arguments.length >= 2
      ) {
        const pathArg = node.arguments[0];
        const rawPath = resolveStringExpr(pathArg, constStrings);
        if (rawPath !== null) {
          if (rawPath.startsWith("/")) {
            const fullOpenApiPath = toOpenApiPath(rawPath, base);
            routes.push({
              method: methodName.toUpperCase(),
              openApiPath: fullOpenApiPath,
              source: relSource,
            });
            // Forbid inline non-controller route handlers in src/app/api/[[...route]]/route.ts outside /api/health
            if (
              relSource === "src/app/api/[[...route]]/route.ts" &&
              fullOpenApiPath !== "/api/health" &&
              fullOpenApiPath !== "/health"
            ) {
              const handlerArg = node.arguments[node.arguments.length - 1];
              const handlerText = handlerArg.getText(sourceFile);
              const delegatesToController =
                /Controller\s*\./.test(handlerText) ||
                /Controller\b/.test(handlerText) ||
                ts.isIdentifier(handlerArg);
              if (!delegatesToController) {
                const line =
                  sourceFile.getLineAndCharacterOfPosition(
                    node.getStart(sourceFile),
                  ).line + 1;
                extractionFindings.push({
                  severity: "error",
                  rule: "no-inline-non-controller-route-handler",
                  path: fullOpenApiPath,
                  method: methodName.toUpperCase(),
                  source: relSource,
                  message: `Inline non-controller handler on ${methodName.toUpperCase()} ${fullOpenApiPath} at ${relSource}:${line} is forbidden; delegate to a src/controllers/*.controller.ts method.`,
                });
              }
            }
          } else if (isKnownRouter) {
            const line =
              sourceFile.getLineAndCharacterOfPosition(
                node.getStart(sourceFile),
              ).line + 1;
            extractionFindings.push({
              severity: "error",
              rule: "no-relative-route-path",
              path: `${relSource}:${line}`,
              method: methodName.toUpperCase(),
              source: relSource,
              message: `Relative route path "${rawPath}" in ${recvVar}.${methodName}(...) at ${relSource}:${line} must start with "/" so it can be verified against OpenAPI.`,
            });
          }
        } else if (isKnownRouter) {
          const line =
            sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
              .line + 1;
          extractionFindings.push({
            severity: "error",
            rule: "no-dynamic-route-path",
            path: `${relSource}:${line}`,
            method: methodName.toUpperCase(),
            source: relSource,
            message: `Dynamic/non-static route path in ${recvVar}.${methodName}(...) at ${relSource}:${line} cannot be verified against OpenAPI.`,
          });
        }
        return;
      }

      // `.all(path, ...handlers)`
      if (
        lowerMethod === "all" &&
        isKnownRouter &&
        node.arguments.length >= 2
      ) {
        const rawPath = resolveStringExpr(node.arguments[0], constStrings);
        if (rawPath && rawPath.startsWith("/")) {
          for (const m of HTTP_METHODS) {
            routes.push({
              method: m,
              openApiPath: toOpenApiPath(rawPath, base),
              source: relSource,
            });
          }
        } else {
          const line =
            sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
              .line + 1;
          extractionFindings.push({
            severity: "error",
            rule: "no-dynamic-route-path",
            path: `${relSource}:${line}`,
            source: relSource,
            message: `Dynamic/non-static route path in ${recvVar}.all(...) at ${relSource}:${line} cannot be verified against OpenAPI.`,
          });
        }
        return;
      }

      // `.on(method | methods[], path, ...handlers)`
      if (lowerMethod === "on" && isKnownRouter && node.arguments.length >= 3) {
        const methods = extractMethodsFromOnArg(node.arguments[0]);
        const rawPath = resolveStringExpr(node.arguments[1], constStrings);
        if (
          !methods ||
          methods.length === 0 ||
          !rawPath ||
          !rawPath.startsWith("/")
        ) {
          const line =
            sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
              .line + 1;
          extractionFindings.push({
            severity: "error",
            rule: "no-dynamic-route-registration",
            path: `${relSource}:${line}`,
            source: relSource,
            message: `Dynamic/non-static .on(...) route registration at ${relSource}:${line} cannot be verified against OpenAPI.`,
          });
          return;
        }
        for (const m of methods) {
          routes.push({
            method: m,
            openApiPath: toOpenApiPath(rawPath, base),
            source: relSource,
          });
        }
        return;
      }

      // `.route("/prefix", subRouter | createSubRouter() | new Hono()...)`
      if (lowerMethod === "route" && node.arguments.length >= 2) {
        const prefixStr = resolveStringExpr(node.arguments[0], constStrings);
        if (!prefixStr || !prefixStr.startsWith("/")) {
          if (isKnownRouter) {
            const line =
              sourceFile.getLineAndCharacterOfPosition(
                node.getStart(sourceFile),
              ).line + 1;
            extractionFindings.push({
              severity: "error",
              rule: "no-dynamic-route-path",
              path: `${relSource}:${line}`,
              source: relSource,
              message: `Dynamic mount prefix in .route(...) at ${relSource}:${line} cannot be verified against OpenAPI.`,
            });
          }
          return;
        }
        const mountPrefix = joinRoutePaths(base, prefixStr);
        const targetArg = node.arguments[1];

        if (ts.isIdentifier(targetArg)) {
          const imp = imports.get(targetArg.text);
          if (imp) {
            const targetFile = resolveImportFile(root, absPath, imp.spec);
            if (targetFile) {
              routes.push(
                ...extractHonoRoutesFromFile(
                  root,
                  targetFile,
                  mountPrefix,
                  visitedKeys,
                  filesChecked,
                  extractionFindings,
                ),
              );
            }
          } else if (
            localRouterVars.has(targetArg.text) &&
            !inspectedLocalRouters.has(`${targetArg.text}::${mountPrefix}`)
          ) {
            inspectedLocalRouters.add(`${targetArg.text}::${mountPrefix}`);
            routerBasePaths.set(targetArg.text, mountPrefix);
          }
        } else if (
          ts.isCallExpression(targetArg) &&
          ts.isIdentifier(targetArg.expression)
        ) {
          // Factory sub-router: `.route("/p", createSubRouter())`
          const factoryName = targetArg.expression.text;
          const imp = imports.get(factoryName);
          if (imp) {
            const targetFile = resolveImportFile(root, absPath, imp.spec);
            if (targetFile) {
              routes.push(
                ...extractHonoRoutesFromFile(
                  root,
                  targetFile,
                  mountPrefix,
                  visitedKeys,
                  filesChecked,
                  extractionFindings,
                ),
              );
            }
          } else if (localFunctions.has(factoryName)) {
            scanNode(localFunctions.get(factoryName), mountPrefix);
          } else if (isKnownRouter) {
            const line =
              sourceFile.getLineAndCharacterOfPosition(
                node.getStart(sourceFile),
              ).line + 1;
            extractionFindings.push({
              severity: "error",
              rule: "no-unresolvable-subrouter-mount",
              path: `${relSource}:${line}`,
              source: relSource,
              message: `Unresolvable sub-router factory call "${targetArg.getText(sourceFile)}" in .route("${prefixStr}", ...) at ${relSource}:${line}.`,
            });
          }
        } else if (isNewHonoExpr(targetArg)) {
          scanNode(targetArg, mountPrefix);
        } else if (isKnownRouter) {
          const line =
            sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
              .line + 1;
          extractionFindings.push({
            severity: "error",
            rule: "no-unresolvable-subrouter-mount",
            path: `${relSource}:${line}`,
            source: relSource,
            message: `Unresolvable sub-router mount target "${targetArg.getText(sourceFile)}" in .route("${prefixStr}", ...) at ${relSource}:${line}; mount a statically imported router, local Hono identifier, factory call, or inline new Hono().`,
          });
        }
      }
    });
  }

  scanNode(sourceFile);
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
    : defaultPublicAllowlistPath;
  const catchAllPath = path.join(
    root,
    "src",
    "app",
    "api",
    "[[...route]]",
    "route.ts",
  );
  const findings = [];
  const apiRootDir = path.join(root, "src", "app", "api");
  if (fs.existsSync(apiRootDir)) {
    const findSiblingRoutes = (dir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name.startsWith(".") || ent.name === "node_modules") continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          findSiblingRoutes(full);
        } else if (
          ent.isFile() &&
          /^route\.(?:ts|tsx|mts|js)$/.test(ent.name)
        ) {
          const relApi = path.relative(root, full).split(path.sep).join("/");
          if (relApi !== "src/app/api/[[...route]]/route.ts") {
            findings.push({
              severity: "error",
              rule: "no-shadow-nextjs-api-route",
              path: relApi,
              message: `Shadow Next.js App Router API file "${relApi}" bypasses the canonical Hono OpenAPI gateway (src/app/api/[[...route]]/route.ts).`,
            });
          }
        }
      }
    };
    findSiblingRoutes(apiRootDir);
  }

  if (!fs.existsSync(specPath)) {
    findings.push({
      severity: "error",
      rule: "openapi-spec-exists",
      path: "docs/architecture/openapi.json",
      message:
        "OpenAPI specification file docs/architecture/openapi.json is missing.",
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
      message:
        "Missing Hono catch-all entrypoint src/app/api/[[...route]]/route.ts.",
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
      message:
        "OpenAPI document must define a 3.x `openapi` version string and a `paths` object.",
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

  const visitedKeys = new Set();
  const filesChecked = new Set();
  const declaredRoutes = extractHonoRoutesFromFile(
    root,
    catchAllPath,
    "/api",
    visitedKeys,
    filesChecked,
    findings,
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

  // Fail closed when public-endpoints-allowlist.json is missing or invalid
  const approvedPublicOps = new Set();
  if (!fs.existsSync(publicAllowlistPath)) {
    findings.push({
      severity: "error",
      rule: "public-allowlist-exists",
      path: publicAllowlistPath,
      message: `Public endpoints allowlist not found at "${publicAllowlistPath}". Failing closed — unauthenticated routes cannot be verified.`,
    });
  } else {
    try {
      const rawAllowlist = JSON.parse(
        fs.readFileSync(publicAllowlistPath, "utf8"),
      );
      const entries = Array.isArray(rawAllowlist?.operations)
        ? rawAllowlist.operations
        : null;
      if (!entries) {
        findings.push({
          severity: "error",
          rule: "public-allowlist-valid",
          path: publicAllowlistPath,
          message: `Public endpoints allowlist must contain an "operations" array.`,
        });
      } else {
        for (const entry of entries) {
          const m =
            typeof entry?.method === "string" ? entry.method.toUpperCase() : "";
          const p = typeof entry?.path === "string" ? entry.path : "";
          const r =
            typeof entry?.reason === "string" ? entry.reason.trim() : "";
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
    }
  }

  let documentedOperations = 0;
  const hasGlobalSecurity =
    Array.isArray(spec.security) && spec.security.length > 0;
  for (const [routePath, pathItem] of Object.entries(spec.paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;

    const pathLevelParams = Array.isArray(pathItem.parameters)
      ? pathItem.parameters
      : [];
    const requiredPathParams = [...routePath.matchAll(/\{([^}]+)\}/g)].map(
      (m) => m[1],
    );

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
        responses && typeof responses === "object"
          ? Object.keys(responses)
          : [];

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

      const effectiveSecurity = Array.isArray(op.security)
        ? op.security
        : hasGlobalSecurity
          ? spec.security
          : [];
      const isPublicInSpec = isEffectivePublicSecurity(effectiveSecurity);

      if (isPublicInSpec && !approvedPublicOps.has(`${method} ${routePath}`)) {
        findings.push({
          severity: "error",
          rule: "unapproved-public-route",
          path: routePath,
          method,
          message: `Operation ${method} ${routePath} is unauthenticated (empty security or security: [{}]) in docs/architecture/openapi.json without approval in public-endpoints-allowlist.json.`,
        });
      }

      if (MUTATING_METHODS.has(method)) {
        const hasStandard4xx = statusCodes.some((code) =>
          STANDARD_4XX_CODES.has(code),
        );
        if (!hasStandard4xx) {
          findings.push({
            severity: "error",
            rule: "mutating-route-documents-4xx",
            path: routePath,
            method,
            message: `Mutating operation ${method} ${routePath} must document a standard 4xx error response (400, 401, 403, or 422; found: ${statusCodes.join(", ")}).`,
          });
        }
      }

      // Authenticated operations (including GET) must document 401 or 403
      if (!isPublicInSpec) {
        const hasAuthError = statusCodes.some((code) =>
          AUTH_ERROR_CODES.has(code),
        );
        if (!hasAuthError) {
          findings.push({
            severity: "error",
            rule: "authenticated-route-documents-401-403",
            path: routePath,
            method,
            message: `Authenticated operation ${method} ${routePath} must document a 401 or 403 response (found: ${statusCodes.join(", ")}).`,
          });
        }
      }

      // POST/PUT/PATCH requestBody schema validation
      if (method === "POST" || method === "PUT" || method === "PATCH") {
        const rb = op.requestBody;
        if (rb && typeof rb === "object") {
          const content =
            rb.content && typeof rb.content === "object" ? rb.content : {};
          const mediaEntries = Object.values(content);
          const hasSchema = mediaEntries.some(
            (m) =>
              m &&
              typeof m === "object" &&
              m.schema &&
              typeof m.schema === "object" &&
              Object.keys(m.schema).length > 0,
          );
          if (!hasSchema) {
            findings.push({
              severity: "error",
              rule: "mutating-route-request-schema",
              path: routePath,
              method,
              message: `Operation ${method} ${routePath} defines requestBody without a non-empty schema.`,
            });
          }
        } else if (method === "PUT" || method === "PATCH") {
          findings.push({
            severity: "error",
            rule: "mutating-route-request-schema",
            path: routePath,
            method,
            message: `Operation ${method} ${routePath} is missing a requestBody schema definition.`,
          });
        } else if (strict && !approvedPublicOps.has(`${method} ${routePath}`)) {
          findings.push({
            severity: "warn",
            rule: "mutating-route-request-schema",
            path: routePath,
            method,
            message: `Operation ${method} ${routePath} has no requestBody schema definition.`,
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
            .filter(
              (p) =>
                p &&
                typeof p === "object" &&
                p.in === "path" &&
                typeof p.name === "string",
            )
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
  let strict = process.env.CI === "true";
  let publicAllowlistPath;

  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg === "--strict") strict = true;
    else if (arg === "--no-strict") strict = false;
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
