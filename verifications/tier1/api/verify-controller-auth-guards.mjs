#!/usr/bin/env node
/**
 * verifications/tier1/api/verify-controller-auth-guards.mjs
 *
 * Deterministic Tier 1 AST security guard for `src/controllers/**\/*.controller.ts`
 * (and any `*.ts` handlers under `src/controllers/`).
 * Dynamically derives group-scoped services, token-lookup services, and genuinely
 * user-ownership-filtered service methods from `src/types/` + `src/services/*.service.ts`.
 *
 * Enforces:
 * - Recursive controller discovery + object, class, default, named, and re-exported handlers
 * - Aliased import resolution & prohibition of local shadowing of auth/membership services
 * - Strict `await` on async auth/membership calls, no optional chaining, no swallowed try/catch
 * - No discarded `groupMembersService.getByGroupAndUser` results
 * - Dead-branch elimination (`if (false)`, `false && ...`)
 * - Ordering: auth & group guard must execute BEFORE group-scoped service calls
 * - Group ID correlation between guard and service call
 * - Renamed `groupId`/`userId` input detection and throwing `userId` ownership check
 *
 * Exports:
 *   - auditControllerAuthGuards(rootDir, options)
 *
 * CLI usage:
 *   node verifications/tier1/api/verify-controller-auth-guards.mjs [--root=.] [--json] [--verbose] [--public-allowlist=<path>]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const NON_CHILD_ID_FIELDS = new Set([
  "groupId",
  "group_id",
  "userId",
  "user_id",
  "actorId",
  "payerId",
  "recipientId",
  "createdBy",
  "updatedBy",
  "memberId",
]);

const GROUP_ID_FIELD_RE =
  /^(?:[a-z0-9_]*group_?id|groupId|[a-z][a-zA-Z0-9]*GroupId)$/;
const USER_ID_FIELD_RE =
  /^(?:[a-z0-9_]*user_?id|userId|[a-z][a-zA-Z0-9]*UserId)$/;

const OWNER_COLUMN_RE =
  /\.eq\(\s*["'](?:user_id|creditor_id|owner_id|recipient_id)["']\s*,/;

const RESERVED_AUTH_NAMES = new Set([
  "authSession",
  "groupMembersService",
  "assertActiveGroupMember",
  "assertActiveGroupAdmin",
  "safeCompareSecret",
  "verifyCronSecret",
]);

const ALLOWED_CRON_CONTROLLERS = new Set([
  "src/controllers/cron.controller.ts",
  "src/controllers/scheduled.controller.ts",
  "src/controllers/report-outbox.controller.ts",
]);

function unwrapServiceContainer(expr) {
  let cur = expr;
  while (cur) {
    if (
      ts.isParenthesizedExpression(cur) ||
      ts.isAsExpression(cur) ||
      ts.isSatisfiesExpression(cur) ||
      ts.isNonNullExpression(cur)
    ) {
      cur = cur.expression;
      continue;
    }
    if (
      ts.isCallExpression(cur) &&
      ts.isPropertyAccessExpression(cur.expression) &&
      ts.isIdentifier(cur.expression.expression) &&
      cur.expression.expression.text === "Object" &&
      (cur.expression.name.text === "freeze" ||
        cur.expression.name.text === "seal") &&
      cur.arguments.length >= 1
    ) {
      cur = cur.arguments[0];
      continue;
    }
    break;
  }
  return cur;
}

function isNegatedExpr(cond, targetPredicate) {
  let cur = cond;
  while (cur && ts.isParenthesizedExpression(cur)) cur = cur.expression;
  if (!cur) return false;
  if (
    ts.isPrefixUnaryExpression(cur) &&
    cur.operator === ts.SyntaxKind.ExclamationToken
  ) {
    let matched = false;
    walkAst(cur.operand, (n) => {
      if (targetPredicate(n)) matched = true;
    });
    return matched;
  }
  if (ts.isBinaryExpression(cur)) {
    const op = cur.operatorToken.kind;
    if (
      op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      op === ts.SyntaxKind.EqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsToken
    ) {
      const txt = cur.getText();
      let matched = false;
      walkAst(cur, (n) => {
        if (targetPredicate(n)) matched = true;
      });
      if (!matched) return false;
      if (
        op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        op === ts.SyntaxKind.EqualsEqualsToken
      ) {
        return /(?:===|==)\s*(?:false|null|undefined)\b|\b(?:false|null|undefined)\s*(?:===|==)/.test(
          txt,
        );
      }
      return /(?:!==|!=)\s*(?:true|["']active["'])|\b(?:true|["']active["'])\s*(?:!==|!=)/.test(
        txt,
      );
    }
    if (
      op === ts.SyntaxKind.BarBarToken ||
      op === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      return (
        isNegatedExpr(cur.left, targetPredicate) ||
        isNegatedExpr(cur.right, targetPredicate)
      );
    }
  }
  return false;
}

function isInsideThrowingIfGuard(callNode) {
  let cur = callNode.parent;
  while (cur) {
    if (ts.isIfStatement(cur)) {
      const isNegated = isNegatedExpr(cur.expression, (n) => n === callNode);
      if (isNegated) {
        let throwsOrErrors = false;
        walkAst(cur.thenStatement, (n) => {
          if (ts.isThrowStatement(n)) throwsOrErrors = true;
          else if (ts.isReturnStatement(n) && n.expression) {
            const retText = n.expression.getText();
            if (
              /(?:401|403|unauthorized|forbidden|error|invalid)/i.test(retText)
            ) {
              throwsOrErrors = true;
            }
          }
        });
        if (throwsOrErrors) return true;
      }
    }
    cur = cur.parent;
  }
  return false;
}

function isCapturedVarGuardedByThrowingIf(callNode, enclosingFn) {
  // Find `const m = await groupMembersService.getByGroupAndUser(...)`
  // or `m = await groupMembersService.getByGroupAndUser(...)`
  let cur = callNode.parent;
  while (
    cur &&
    (ts.isAwaitExpression(cur) || ts.isParenthesizedExpression(cur))
  ) {
    cur = cur.parent;
  }
  let varName = null;
  if (cur && ts.isVariableDeclaration(cur) && ts.isIdentifier(cur.name)) {
    varName = cur.name.text;
  } else if (
    cur &&
    ts.isBinaryExpression(cur) &&
    cur.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isIdentifier(cur.left)
  ) {
    varName = cur.left.text;
  }
  if (!varName) {
    return false;
  }
  const callEnd = callNode.getEnd();
  let guarded = false;
  walkAst(enclosingFn, (n) => {
    if (guarded) return;
    if (ts.isIfStatement(n) && n.getStart() >= callEnd) {
      const isFalsyCheck = isNegatedExpr(
        n.expression,
        (e) =>
          (ts.isIdentifier(e) && e.text === varName) ||
          (ts.isPropertyAccessExpression(e) &&
            ts.isIdentifier(e.expression) &&
            e.expression.text === varName),
      );
      const isInequalityCheck =
        !isFalsyCheck &&
        new RegExp(`\\b${varName}(?:\\.[A-Za-z0-9_]+)?\\s*!==?\\s*`).test(
          n.expression.getText(),
        );
      if (isFalsyCheck || isInequalityCheck) {
        let throwsErr = false;
        walkAst(n.thenStatement, (t) => {
          if (ts.isThrowStatement(t)) throwsErr = true;
        });
        if (throwsErr) guarded = true;
      }
    }
  });
  return guarded;
}

function isCallbackArgToAwaitedCall(
  callNode,
  requireGuardCallee = false,
  importAliases = new Map(),
) {
  let cur = callNode.parent;
  while (cur && ts.isParenthesizedExpression(cur)) cur = cur.parent;
  if (cur && ts.isReturnStatement(cur)) {
    cur = cur.parent;
    while (cur && ts.isBlock(cur)) cur = cur.parent;
  }
  if (!cur || (!ts.isArrowFunction(cur) && !ts.isFunctionExpression(cur))) {
    return false;
  }
  const fnParent = cur.parent;
  if (!fnParent || !ts.isCallExpression(fnParent)) return false;
  if (!fnParent.arguments.includes(cur)) return false;
  if (requireGuardCallee) {
    if (!ts.isIdentifier(fnParent.expression)) return false;
    const canon = canonicalName(fnParent.expression.text, importAliases);
    if (
      canon !== "assertActiveGroupMember" &&
      canon !== "assertActiveGroupAdmin"
    ) {
      return false;
    }
  }
  return isAwaitedCall(fnParent);
}

function isInsideThrowingTryCatch(callNode) {
  let cur = callNode.parent;
  while (cur) {
    if (ts.isTryStatement(cur) && cur.catchClause) {
      if (
        callNode.getStart() >= cur.tryBlock.getStart() &&
        callNode.getEnd() <= cur.tryBlock.getEnd() &&
        catchBlockAlwaysExitsWithError(cur.catchClause)
      ) {
        return true;
      }
    }
    cur = cur.parent;
  }
  return false;
}

function walkAst(node, visitor) {
  visitor(node);
  ts.forEachChild(node, (child) => walkAst(child, visitor));
}

function getLine(sourceFile, node) {
  return (
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
  );
}

function kebabToCamel(slug) {
  return slug.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

function collectControllerFilesRecursive(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectControllerFilesRecursive(full));
    } else if (
      entry.isFile() &&
      entry.name.endsWith(".ts") &&
      !entry.name.endsWith(".d.ts") &&
      !entry.name.endsWith(".test.ts") &&
      !entry.name.endsWith(".spec.ts") &&
      entry.name !== "index.ts"
    ) {
      results.push(full);
    }
  }
  return results.sort();
}

function isStaticFalsyExpr(expr) {
  if (!expr) return false;
  if (ts.isParenthesizedExpression(expr))
    return isStaticFalsyExpr(expr.expression);
  if (
    expr.kind === ts.SyntaxKind.FalseKeyword ||
    expr.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(expr) && expr.text === "undefined") ||
    (ts.isNumericLiteral(expr) && Number(expr.text) === 0) ||
    (ts.isStringLiteral(expr) && expr.text === "")
  ) {
    return true;
  }
  if (
    ts.isPrefixUnaryExpression(expr) &&
    expr.operator === ts.SyntaxKind.ExclamationToken
  ) {
    return isStaticTruthyExpr(expr.operand);
  }
  return false;
}

function isStaticTruthyExpr(expr) {
  if (!expr) return false;
  if (ts.isParenthesizedExpression(expr))
    return isStaticTruthyExpr(expr.expression);
  if (
    expr.kind === ts.SyntaxKind.TrueKeyword ||
    (ts.isNumericLiteral(expr) && Number(expr.text) !== 0) ||
    (ts.isStringLiteral(expr) && expr.text.length > 0)
  ) {
    return true;
  }
  if (
    ts.isPrefixUnaryExpression(expr) &&
    expr.operator === ts.SyntaxKind.ExclamationToken
  ) {
    return isStaticFalsyExpr(expr.operand);
  }
  return false;
}

function isAwaitedCall(callNode) {
  let parent = callNode.parent;
  while (
    parent &&
    (ts.isParenthesizedExpression(parent) ||
      (ts.isConditionalExpression(parent) &&
        (parent.whenTrue === callNode || parent.whenFalse === callNode)))
  ) {
    parent = parent.parent;
  }
  if (!parent) return false;
  if (ts.isAwaitExpression(parent)) return true;

  // `await Promise.all([call(), ...])` / `Promise.allSettled` / `Promise.race` / `Promise.any`
  if (ts.isArrayLiteralExpression(parent)) {
    const arrParent = parent.parent;
    if (
      arrParent &&
      ts.isCallExpression(arrParent) &&
      ts.isPropertyAccessExpression(arrParent.expression) &&
      ts.isIdentifier(arrParent.expression.expression) &&
      arrParent.expression.expression.text === "Promise" &&
      (arrParent.expression.name.text === "all" ||
        arrParent.expression.name.text === "allSettled" ||
        arrParent.expression.name.text === "race" ||
        arrParent.expression.name.text === "any")
    ) {
      return isAwaitedCall(arrParent);
    }
  }

  // Returned from a callback passed to an awaited call (e.g. `await assertActiveGroupMember(() => authSession.getUserId(), ...)`)
  if (isCallbackArgToAwaitedCall(callNode)) {
    return true;
  }

  // Returned from a helper/arrow whose enclosing call chains `.then(...)` and returns/assigns the promise
  if (ts.isArrowFunction(parent) || ts.isFunctionExpression(parent)) {
    const fnParent = parent.parent;
    if (
      fnParent &&
      ts.isCallExpression(fnParent) &&
      fnParent.arguments.includes(parent)
    ) {
      let gp = fnParent.parent;
      while (gp && ts.isParenthesizedExpression(gp)) gp = gp.parent;
      if (
        gp &&
        ts.isPropertyAccessExpression(gp) &&
        gp.name.text === "then" &&
        gp.parent &&
        ts.isCallExpression(gp.parent)
      ) {
        return true;
      }
    }
  }

  return false;
}

function hasOptionalChain(node) {
  let found = false;
  walkAst(node, (n) => {
    if (
      (ts.isCallExpression(n) ||
        ts.isPropertyAccessExpression(n) ||
        ts.isElementAccessExpression(n)) &&
      n.questionDotToken
    ) {
      found = true;
    }
  });
  return found;
}

function catchBlockAlwaysExitsWithError(catchClause) {
  if (!catchClause || !catchClause.block) return false;
  const stmts = catchClause.block.statements;
  if (stmts.length === 0) return false;
  const last = stmts[stmts.length - 1];
  if (ts.isThrowStatement(last)) return true;
  if (ts.isReturnStatement(last) && last.expression) {
    const txt = last.expression.getText();
    if (/\b(?:401|403|AppError|Unauthorized|Forbidden)\b/.test(txt)) {
      return true;
    }
  }
  return false;
}

function isInsideSwallowedTry(node, enclosingFn = null) {
  let cur = node.parent;
  while (cur) {
    if (ts.isTryStatement(cur) && cur.catchClause) {
      // Check if `node` is inside cur.tryBlock
      if (
        node.getStart() >= cur.tryBlock.getStart() &&
        node.getEnd() <= cur.tryBlock.getEnd()
      ) {
        if (!catchBlockAlwaysExitsWithError(cur.catchClause)) {
          // Allow `try { m = await ... } catch (err) { if (!(err instanceof RecordNotFoundError)) throw err; }`
          // when `m` is immediately guarded by a throwing `if (!m ...)` after the try/catch.
          if (
            enclosingFn &&
            isCapturedVarGuardedByThrowingIf(node, enclosingFn)
          ) {
            cur = cur.parent;
            continue;
          }
          return true;
        }
      }
    }
    cur = cur.parent;
  }
  return false;
}

function isDiscardedExpression(callNode) {
  let cur = callNode.parent;
  while (
    cur &&
    (ts.isParenthesizedExpression(cur) || ts.isAwaitExpression(cur))
  ) {
    cur = cur.parent;
  }
  return Boolean(cur && ts.isExpressionStatement(cur));
}

function blockContainsThrowOrErrorReturn(stmt) {
  if (!stmt) return false;
  let exits = false;
  walkAst(stmt, (n) => {
    if (ts.isThrowStatement(n)) exits = true;
    if (ts.isReturnStatement(n) && n.expression) {
      const txt = n.expression.getText();
      if (/\b(?:401|403|Forbidden|Unauthorized|AppError|error)\b/i.test(txt)) {
        exits = true;
      }
    }
  });
  return exits;
}

function discoverServiceMetadata(rootDir) {
  const groupTables = new Set(["groups"]);
  const tokenTables = new Set();
  const typesDir = path.join(rootDir, "src", "types");
  const dbPath = path.join(typesDir, "database.ts");

  if (fs.existsSync(dbPath)) {
    const dbSrc = fs.readFileSync(dbPath, "utf8");
    const dbSf = ts.createSourceFile(
      dbPath,
      dbSrc,
      ts.ScriptTarget.Latest,
      true,
    );
    const entityHasGroupId = new Set();
    const entityHasTokenOrSlug = new Set();

    if (fs.existsSync(typesDir)) {
      for (const entry of fs.readdirSync(typesDir)) {
        if (
          !entry.endsWith(".ts") ||
          entry === "database.ts" ||
          entry === "index.ts"
        ) {
          continue;
        }
        const fPath = path.join(typesDir, entry);
        const sf = ts.createSourceFile(
          fPath,
          fs.readFileSync(fPath, "utf8"),
          ts.ScriptTarget.Latest,
          true,
        );
        for (const stmt of sf.statements) {
          if (ts.isInterfaceDeclaration(stmt)) {
            const propNames = new Set(
              stmt.members
                .filter(
                  (m) => ts.isPropertySignature(m) && ts.isIdentifier(m.name),
                )
                .map((m) => m.name.text),
            );
            if (propNames.has("group_id")) entityHasGroupId.add(stmt.name.text);
            if (propNames.has("token") || propNames.has("slug")) {
              entityHasTokenOrSlug.add(stmt.name.text);
            }
          }
        }
      }
    }

    walkAst(dbSf, (node) => {
      if (
        ts.isPropertySignature(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "Tables" &&
        node.type &&
        ts.isTypeLiteralNode(node.type)
      ) {
        for (const tblMember of node.type.members) {
          if (
            ts.isPropertySignature(tblMember) &&
            ts.isIdentifier(tblMember.name) &&
            tblMember.type &&
            ts.isTypeLiteralNode(tblMember.type)
          ) {
            const tableName = tblMember.name.text;
            const tableText = tblMember.type.getText(dbSf);
            const asRowMatch = tableText.match(
              /\bAsRow<\s*([A-Za-z0-9_]+)\s*>/,
            );
            if (
              /\bgroup_id\b/.test(tableText) ||
              (asRowMatch && entityHasGroupId.has(asRowMatch[1]))
            ) {
              groupTables.add(tableName);
            }
            if (
              /\b(?:token|slug)\b/.test(tableText) ||
              (asRowMatch && entityHasTokenOrSlug.has(asRowMatch[1]))
            ) {
              tokenTables.add(tableName);
            }
          }
        }
      }
    });
  }

  const servicesDir = path.join(rootDir, "src", "services");
  const groupScopedServices = new Set();
  const tokenLookupServices = new Set();
  const userScopedServiceMethods = new Set();
  const rootTenantCreateServiceMethods = new Set();

  if (fs.existsSync(servicesDir)) {
    for (const fileName of fs.readdirSync(servicesDir)) {
      if (!fileName.endsWith(".service.ts")) continue;
      const slug = fileName.slice(0, -".service.ts".length);
      const serviceVar = `${kebabToCamel(slug)}Service`;
      const absPath = path.join(servicesDir, fileName);
      const content = fs.readFileSync(absPath, "utf8");
      const sf = ts.createSourceFile(
        absPath,
        content,
        ts.ScriptTarget.Latest,
        true,
      );

      const fromRe = /\.from\(\s*["']([a-z0-9_]+)["']\s*\)/g;
      let match;
      while ((match = fromRe.exec(content)) !== null) {
        if (groupTables.has(match[1])) groupScopedServices.add(serviceVar);
        if (tokenTables.has(match[1])) tokenLookupServices.add(serviceVar);
      }
      if (
        !groupScopedServices.has(serviceVar) &&
        /\.rpc\(\s*["'][a-z0-9_]+["']/i.test(content) &&
        /\bp_group_id\b|\bgroup_id\b/i.test(content)
      ) {
        groupScopedServices.add(serviceVar);
      }

      const localFns = collectLocalFunctions(sf);
      for (const stmt of sf.statements) {
        if (!ts.isVariableStatement(stmt)) continue;
        const isExported = stmt.modifiers?.some(
          (m) => m.kind === ts.SyntaxKind.ExportKeyword,
        );
        if (!isExported) continue;
        for (const decl of stmt.declarationList.declarations) {
          if (
            ts.isIdentifier(decl.name) &&
            decl.name.text === serviceVar &&
            decl.initializer &&
            ts.isObjectLiteralExpression(
              unwrapServiceContainer(decl.initializer),
            )
          ) {
            for (const prop of unwrapServiceContainer(decl.initializer)
              .properties) {
              let exportMethodName = null;
              let fnNode = null;
              if (ts.isShorthandPropertyAssignment(prop)) {
                exportMethodName = prop.name.text;
                fnNode = localFns.get(prop.name.text);
              } else if (
                ts.isPropertyAssignment(prop) &&
                ts.isIdentifier(prop.name)
              ) {
                exportMethodName = prop.name.text;
                fnNode = ts.isIdentifier(prop.initializer)
                  ? localFns.get(prop.initializer.text)
                  : prop.initializer;
              } else if (
                ts.isMethodDeclaration(prop) &&
                ts.isIdentifier(prop.name)
              ) {
                exportMethodName = prop.name.text;
                fnNode = prop;
              }
              if (exportMethodName && fnNode) {
                const bodyText = fnNode.getText(sf);
                const queryChains = bodyText.split(/\.from\s*\(/).slice(1);
                const allQueriesOwnerScoped =
                  queryChains.length > 0 &&
                  queryChains.every((chain) => OWNER_COLUMN_RE.test(chain));
                if (allQueriesOwnerScoped) {
                  userScopedServiceMethods.add(
                    `${serviceVar}.${exportMethodName}`,
                  );
                }
                const isDirectRootGroupInsert =
                  queryChains.length > 0 &&
                  queryChains.every((chain) =>
                    /^\s*["']groups["']\s*\)\s*\.insert\s*\(/.test(chain),
                  ) &&
                  !/\.(?:update|delete)\s*\(/.test(bodyText);
                const isAtomicRootGroupCreateRpc =
                  queryChains.length === 0 &&
                  /\.rpc\s*\(/.test(bodyText) &&
                  /\bp_created_by\s*:/.test(bodyText) &&
                  !/\bp_group_id\b/.test(bodyText) &&
                  !/\bgroupId\s*\./.test(bodyText);
                if (isDirectRootGroupInsert || isAtomicRootGroupCreateRpc) {
                  rootTenantCreateServiceMethods.add(
                    `${serviceVar}.${exportMethodName}`,
                  );
                }
              }
            }
          }
        }
      }
    }
  }

  return {
    groupScopedServices,
    tokenLookupServices,
    userScopedServiceMethods,
    rootTenantCreateServiceMethods,
  };
}

function discoverPublicControllerMethods(rootDir, options = {}) {
  const publicControllerMethods = new Set();
  const defaultAllowlistPath = path.join(
    rootDir,
    "verifications",
    "tier1",
    "api",
    "public-endpoints-allowlist.json",
  );
  const allowlistPath = options?.publicAllowlistPath
    ? path.resolve(rootDir, options.publicAllowlistPath)
    : fs.existsSync(defaultAllowlistPath)
      ? defaultAllowlistPath
      : null;

  if (!allowlistPath || !fs.existsSync(allowlistPath)) {
    return publicControllerMethods;
  }

  let approvedPublicOps = new Set();
  try {
    const raw = JSON.parse(fs.readFileSync(allowlistPath, "utf8"));
    const entries = Array.isArray(raw?.operations) ? raw.operations : [];
    for (const entry of entries) {
      if (
        entry &&
        typeof entry.method === "string" &&
        typeof entry.path === "string" &&
        !entry.path.includes("*")
      ) {
        approvedPublicOps.add(`${entry.method.toUpperCase()} ${entry.path}`);
      }
    }
  } catch {
    return publicControllerMethods;
  }

  const specPath = path.join(rootDir, "docs", "architecture", "openapi.json");
  if (fs.existsSync(specPath)) {
    try {
      const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
      const hasGlobalSecurity =
        Array.isArray(spec?.security) && spec.security.length > 0;
      const specPublicOps = new Set();
      for (const [routePath, pathItem] of Object.entries(spec?.paths ?? {})) {
        if (!pathItem || typeof pathItem !== "object") continue;
        for (const m of ["get", "post", "put", "patch", "delete"]) {
          const op = pathItem[m];
          if (!op || typeof op !== "object") continue;
          const effSec = Array.isArray(op.security)
            ? op.security
            : hasGlobalSecurity
              ? spec.security
              : [];
          const isPublic =
            effSec.length === 0 ||
            effSec.some(
              (entry) =>
                !entry ||
                typeof entry !== "object" ||
                Object.keys(entry).length === 0,
            );
          if (isPublic) {
            specPublicOps.add(`${m.toUpperCase()} ${routePath}`);
          }
        }
      }
      approvedPublicOps = new Set(
        [...approvedPublicOps].filter((op) => specPublicOps.has(op)),
      );
    } catch {
      return publicControllerMethods;
    }
  }

  const routePath = path.join(
    rootDir,
    "src",
    "app",
    "api",
    "[[...route]]",
    "route.ts",
  );
  if (!fs.existsSync(routePath)) {
    return publicControllerMethods;
  }

  const routeSrc = fs.readFileSync(routePath, "utf8");
  const routeSf = ts.createSourceFile(
    routePath,
    routeSrc,
    ts.ScriptTarget.Latest,
    true,
  );
  const basePathMatch = routeSrc.match(/\.basePath\(\s*["']([^"']+)["']\s*\)/);
  const basePath = basePathMatch
    ? basePathMatch[1].replace(/\/+$/, "")
    : "/api";
  const methodSet = new Set(["get", "post", "put", "patch", "delete"]);
  const routesByControllerMethod = new Map();

  walkAst(routeSf, (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      methodSet.has(node.expression.name.text.toLowerCase()) &&
      node.arguments.length >= 2
    ) {
      const pathArg = node.arguments[0];
      if (
        !ts.isStringLiteral(pathArg) &&
        !ts.isNoSubstitutionTemplateLiteral(pathArg)
      ) {
        return;
      }
      const rawSub = pathArg.text;
      if (!rawSub.startsWith("/")) return;
      const full =
        basePath && !rawSub.startsWith(`${basePath}/`) && rawSub !== basePath
          ? `${basePath}${rawSub === "/" ? "" : rawSub}`
          : rawSub;
      const openApiPath = full.replace(
        /:([A-Za-z0-9_]+)(?:\{[^}]+\})?/g,
        "{$1}",
      );
      const opKey = `${node.expression.name.text.toUpperCase()} ${openApiPath}`;
      const handlerNode = node.arguments[node.arguments.length - 1];
      const handlerText = handlerNode.getText(routeSf);
      const refRe = /\b([a-zA-Z0-9_$]+Controller)\.([a-zA-Z0-9_$]+)\b/g;
      let m;
      while ((m = refRe.exec(handlerText)) !== null) {
        const fq = `${m[1]}.${m[2]}`;
        if (!routesByControllerMethod.has(fq)) {
          routesByControllerMethod.set(fq, new Set());
        }
        routesByControllerMethod.get(fq).add(opKey);
      }
    }
  });

  for (const [fqMethod, boundOps] of routesByControllerMethod.entries()) {
    if (
      boundOps.size > 0 &&
      [...boundOps].every((opKey) => approvedPublicOps.has(opKey))
    ) {
      publicControllerMethods.add(fqMethod);
    }
  }

  return publicControllerMethods;
}

function collectImportAliases(sourceFile) {
  const aliases = new Map();
  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt) || !stmt.importClause?.namedBindings) {
      continue;
    }
    const spec = ts.isStringLiteral(stmt.moduleSpecifier)
      ? stmt.moduleSpecifier.text
      : "";
    const isCanonicalAuthModule =
      spec.startsWith("@/services/") ||
      spec.startsWith("@/lib/auth") ||
      spec.startsWith("@/lib/security") ||
      spec.includes("/services/") ||
      spec.includes("/lib/auth") ||
      spec.includes("/lib/security") ||
      spec.startsWith("./") ||
      spec.startsWith("../");
    const bindings = stmt.importClause.namedBindings;
    if (ts.isNamedImports(bindings)) {
      for (const el of bindings.elements) {
        const canonical = el.propertyName ? el.propertyName.text : el.name.text;
        if (RESERVED_AUTH_NAMES.has(canonical) && !isCanonicalAuthModule) {
          continue; // Reject non-canonical auth imports like `@/utils/fake-auth`
        }
        aliases.set(el.name.text, canonical);
      }
    }
  }
  return aliases;
}

function detectShadowedAuthSymbols(sourceFile) {
  const shadowed = [];
  for (const stmt of sourceFile.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          RESERVED_AUTH_NAMES.has(decl.name.text)
        ) {
          shadowed.push({ name: decl.name.text, node: decl });
        }
      }
    } else if (
      ts.isFunctionDeclaration(stmt) &&
      stmt.name &&
      RESERVED_AUTH_NAMES.has(stmt.name.text)
    ) {
      shadowed.push({ name: stmt.name.text, node: stmt });
    }
  }
  return shadowed;
}

function collectLocalSchemas(sourceFile) {
  const schemas = new Map();
  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.initializer) {
        schemas.set(decl.name.text, decl.initializer);
      }
    }
  }
  return schemas;
}

function collectLocalFunctions(sourceFile) {
  const functions = new Map();

  for (const stmt of sourceFile.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
      functions.set(stmt.name.text, stmt);
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          decl.initializer &&
          (ts.isArrowFunction(decl.initializer) ||
            ts.isFunctionExpression(decl.initializer))
        ) {
          functions.set(decl.name.text, decl.initializer);
        }
      }
    }
  }

  return functions;
}

function collectExportedControllerMethods(sourceFile, localFunctions) {
  const methods = [];
  const seen = new Set();

  function addMethod(exportName, node) {
    if (!node) return;
    const key = `${exportName}:${node.getStart(sourceFile)}`;
    if (seen.has(key)) return;
    seen.add(key);
    methods.push({ exportName, node });
  }

  function extractFromObjectLiteral(objLit) {
    for (const prop of objLit.properties) {
      if (ts.isShorthandPropertyAssignment(prop)) {
        const fnNode = localFunctions.get(prop.name.text);
        if (fnNode) addMethod(prop.name.text, fnNode);
      } else if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
        const init = prop.initializer;
        if (ts.isIdentifier(init)) {
          const fnNode = localFunctions.get(init.text);
          if (fnNode) addMethod(prop.name.text, fnNode);
        } else if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
          addMethod(prop.name.text, init);
        }
      } else if (ts.isMethodDeclaration(prop) && ts.isIdentifier(prop.name)) {
        addMethod(prop.name.text, prop);
      }
    }
  }

  for (const stmt of sourceFile.statements) {
    const isExported = stmt.modifiers?.some(
      (m) => m.kind === ts.SyntaxKind.ExportKeyword,
    );

    if (ts.isVariableStatement(stmt) && isExported) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
        const unwrapped = unwrapServiceContainer(decl.initializer);
        if (unwrapped && ts.isObjectLiteralExpression(unwrapped)) {
          extractFromObjectLiteral(unwrapped);
        } else if (
          unwrapped &&
          (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped))
        ) {
          addMethod(decl.name.text, unwrapped);
        }
      }
    } else if (ts.isFunctionDeclaration(stmt) && isExported && stmt.body) {
      addMethod(stmt.name ? stmt.name.text : "default", stmt);
    } else if (ts.isClassDeclaration(stmt) && isExported) {
      for (const member of stmt.members) {
        if (
          ts.isMethodDeclaration(member) &&
          member.body &&
          ts.isIdentifier(member.name)
        ) {
          const isPrivate = member.modifiers?.some(
            (m) => m.kind === ts.SyntaxKind.PrivateKeyword,
          );
          if (!isPrivate) addMethod(member.name.text, member);
        } else if (
          ts.isPropertyDeclaration(member) &&
          ts.isIdentifier(member.name) &&
          member.initializer &&
          (ts.isArrowFunction(member.initializer) ||
            ts.isFunctionExpression(member.initializer))
        ) {
          addMethod(member.name.text, member.initializer);
        }
      }
    } else if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
      const expr = unwrapServiceContainer(stmt.expression);
      if (ts.isObjectLiteralExpression(expr)) {
        extractFromObjectLiteral(expr);
      } else if (ts.isIdentifier(expr) && localFunctions.has(expr.text)) {
        addMethod(expr.text, localFunctions.get(expr.text));
      } else if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
        addMethod("default", expr);
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.exportClause &&
      ts.isNamedExports(stmt.exportClause) &&
      !stmt.moduleSpecifier
    ) {
      for (const el of stmt.exportClause.elements) {
        const localName = el.propertyName ? el.propertyName.text : el.name.text;
        const fnNode = localFunctions.get(localName);
        if (fnNode) addMethod(el.name.text, fnNode);
      }
    }
  }

  return methods;
}

function canonicalName(name, importAliases) {
  return importAliases.get(name) || name;
}

function isGroupGuardCall(node, importAliases) {
  if (!ts.isCallExpression(node)) return false;
  if (
    hasOptionalChain(node) ||
    !isAwaitedCall(node) ||
    isInsideSwallowedTry(node)
  ) {
    return false;
  }
  const expr = node.expression;
  if (ts.isIdentifier(expr)) {
    const canon = canonicalName(expr.text, importAliases);
    return (
      canon === "assertActiveGroupMember" || canon === "assertActiveGroupAdmin"
    );
  }
  if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
    const canonObj = canonicalName(expr.expression.text, importAliases);
    if (
      canonObj === "groupMembersService" &&
      (expr.name.text === "getByGroupAndUser" ||
        expr.name.text === "listByUser" ||
        expr.name.text === "listByUserAndGroups")
    ) {
      if (
        expr.name.text === "getByGroupAndUser" &&
        isDiscardedExpression(node)
      ) {
        return false;
      }
      return true;
    }
  }
  return false;
}

function isSyntheticMembershipGuardCall(node, importAliases) {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) {
    return false;
  }
  const canon = canonicalName(node.expression.text, importAliases);
  if (
    canon !== "assertActiveGroupMember" &&
    canon !== "assertActiveGroupAdmin"
  ) {
    return false;
  }
  const secondArg = node.arguments[1];
  if (!secondArg) return false;
  return /\bPromise\.resolve\s*\(/.test(secondArg.getText());
}

function subtreeHasGroupGuard(node, importAliases) {
  if (!node) return false;
  let found = false;
  walkAst(node, (n) => {
    if (
      isGroupGuardCall(n, importAliases) &&
      !isSyntheticMembershipGuardCall(n, importAliases)
    ) {
      found = true;
    }
  });
  return found;
}

function extractGroupIdArgText(argNode) {
  if (!argNode) return null;
  if (
    ts.isStringLiteral(argNode) ||
    ts.isNoSubstitutionTemplateLiteral(argNode)
  ) {
    return JSON.stringify(argNode.text);
  }
  if (ts.isIdentifier(argNode)) return argNode.text;
  if (ts.isPropertyAccessExpression(argNode)) return argNode.getText();
  if (ts.isObjectLiteralExpression(argNode)) {
    for (const p of argNode.properties) {
      if (
        ts.isShorthandPropertyAssignment(p) &&
        GROUP_ID_FIELD_RE.test(p.name.text)
      ) {
        return p.name.text;
      }
      if (
        ts.isPropertyAssignment(p) &&
        ts.isIdentifier(p.name) &&
        GROUP_ID_FIELD_RE.test(p.name.text)
      ) {
        return p.initializer.getText();
      }
    }
  }
  return null;
}

function analyzeFunctionTree(
  fnNode,
  localFunctions,
  serviceMeta,
  importAliases,
  localSchemas = new Map(),
  visited = new Set(),
) {
  const summary = {
    hasSessionAuth: false,
    hasCronSecretCheck: false,
    hasGroupGuard: false,
    hasUnconditionalGroupGuard: false,
    hasUserMembershipsLookup: false,
    hasUnconditionalUserMembershipsLookup: false,
    hasSyntheticGroupGuard: false,
    hasAdminGuard: false,
    hasGroupIdInInput: false,
    hasUserIdInInput: false,
    hasChildIdInInput: false,
    hasInviteTokenOrSlugInInput: false,
    calledGroupServices: new Set(),
    calledGroupServiceMethods: new Set(),
    hasUnconditionalGroupServiceCall: false,
    hasVerifiedUserScopedServiceCall: false,
    hasRootTenantCreateCall: false,
    hasUnverifiedGroupServiceCall: false,
    comparesUserIdToSession: false,
    unawaitedAuthCalls: [],
    optionalAuthCalls: [],
    swallowedAuthCalls: [],
    discardedMembershipCalls: [],
    firstAuthPos: Infinity,
    firstGroupGuardPos: Infinity,
    firstUnverifiedGroupServicePos: Infinity,
    guardedGroupIdExprs: new Set(),
    serviceGroupIdExprs: new Set(),
    userIdInputNames: new Set(["userId"]),
  };
  const sessionUserVars = new Set();
  const createdRootGroupVars = new Set();

  if (!fnNode || visited.has(fnNode)) {
    return summary;
  }
  const branchVisited = new Set(visited);
  branchVisited.add(fnNode);

  // Inspect function parameter destructuring for renamed groupId/userId inputs
  if (fnNode.parameters) {
    for (const param of fnNode.parameters) {
      if (ts.isObjectBindingPattern(param.name)) {
        for (const el of param.name.elements) {
          const propName =
            el.propertyName && ts.isIdentifier(el.propertyName)
              ? el.propertyName.text
              : ts.isIdentifier(el.name)
                ? el.name.text
                : null;
          if (!propName) continue;
          if (GROUP_ID_FIELD_RE.test(propName))
            summary.hasGroupIdInInput = true;
          if (USER_ID_FIELD_RE.test(propName)) {
            summary.hasUserIdInInput = true;
            if (ts.isIdentifier(el.name))
              summary.userIdInputNames.add(el.name.text);
          }
        }
      }
    }
  }

  walkAst(fnNode, (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      const initText = node.initializer.getText();
      // Match direct or aliased authSession.getUserId
      if (/\b[A-Za-z_$][A-Za-z0-9_$]*\.getUserId\s*\(/.test(initText)) {
        const m = initText.match(
          /\b([A-Za-z_$][A-Za-z0-9_$]*)\.getUserId\s*\(/,
        );
        if (m && canonicalName(m[1], importAliases) === "authSession") {
          sessionUserVars.add(node.name.text);
        }
      }
      for (const rootCreateFq of serviceMeta.rootTenantCreateServiceMethods) {
        const [svc, meth] = rootCreateFq.split(".");
        const re = new RegExp(
          `\\b([A-Za-z_$][A-Za-z0-9_$]*)\\s*\\.\\s*${meth}\\s*\\(`,
        );
        const rm = initText.match(re);
        if (rm && canonicalName(rm[1], importAliases) === svc) {
          createdRootGroupVars.add(node.name.text);
        }
      }
    }
  });

  function visit(node, branchDepth) {
    if (!node) return;

    // Dead branch short-circuit: `false && expr` or `true || expr`
    if (ts.isBinaryExpression(node)) {
      if (
        node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
        isStaticFalsyExpr(node.left)
      ) {
        return;
      }
      if (
        node.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
        isStaticTruthyExpr(node.left)
      ) {
        visit(node.left, branchDepth);
        return;
      }
    }

    // Dead `if (false)` / `if (true)` handling
    if (ts.isIfStatement(node)) {
      if (isStaticFalsyExpr(node.expression)) {
        if (node.elseStatement) visit(node.elseStatement, branchDepth);
        return;
      }
      if (isStaticTruthyExpr(node.expression)) {
        visit(node.thenStatement, branchDepth);
        return;
      }

      // An if/else where BOTH branches contain a real group guard counts as unconditional
      if (
        branchDepth === 0 &&
        node.elseStatement &&
        subtreeHasGroupGuard(node.thenStatement, importAliases) &&
        subtreeHasGroupGuard(node.elseStatement, importAliases)
      ) {
        summary.hasGroupGuard = true;
        summary.hasUnconditionalGroupGuard = true;
      }

      visit(node.expression, branchDepth);
      visit(node.thenStatement, branchDepth + 1);
      if (node.elseStatement) {
        visit(node.elseStatement, branchDepth + 1);
      }
      return;
    }

    if (ts.isConditionalExpression(node)) {
      if (isStaticFalsyExpr(node.condition)) {
        visit(node.whenFalse, branchDepth);
        return;
      }
      if (isStaticTruthyExpr(node.condition)) {
        visit(node.whenTrue, branchDepth);
        return;
      }
      visit(node.condition, branchDepth);
      visit(node.whenTrue, branchDepth + 1);
      visit(node.whenFalse, branchDepth + 1);
      return;
    }

    if (ts.isSwitchStatement(node)) {
      visit(node.expression, branchDepth);
      visit(node.caseBlock, branchDepth + 1);
      return;
    }

    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      const callPos = node.getStart();
      const optChain = hasOptionalChain(node);
      const awaited = isAwaitedCall(node);
      const swallowed = isInsideSwallowedTry(node, fnNode);

      if (
        ts.isPropertyAccessExpression(expr) &&
        ts.isIdentifier(expr.expression)
      ) {
        const objName = canonicalName(expr.expression.text, importAliases);
        const propName = expr.name.text;

        if (objName === "authSession" && propName === "getUserId") {
          if (optChain) {
            summary.optionalAuthCalls.push(node);
          } else if (!awaited) {
            summary.unawaitedAuthCalls.push(node);
          } else if (swallowed) {
            summary.swallowedAuthCalls.push(node);
          } else {
            summary.hasSessionAuth = true;
            if (callPos < summary.firstAuthPos) summary.firstAuthPos = callPos;
          }
        }

        if (
          objName === "groupMembersService" &&
          (propName === "getByGroupAndUser" ||
            propName === "listByUserAndGroups")
        ) {
          const passedToGuard = isCallbackArgToAwaitedCall(
            node,
            true,
            importAliases,
          );
          if (optChain) {
            summary.optionalAuthCalls.push(node);
          } else if (!awaited) {
            summary.unawaitedAuthCalls.push(node);
          } else if (swallowed) {
            summary.swallowedAuthCalls.push(node);
          } else if (
            !passedToGuard &&
            propName === "getByGroupAndUser" &&
            isDiscardedExpression(node) &&
            !isInsideThrowingTryCatch(node)
          ) {
            summary.discardedMembershipCalls.push(node);
          } else if (
            !passedToGuard &&
            !isInsideThrowingTryCatch(node) &&
            !isCapturedVarGuardedByThrowingIf(node, fnNode)
          ) {
            summary.discardedMembershipCalls.push(node);
          } else {
            summary.hasGroupGuard = true;
            if (callPos < summary.firstGroupGuardPos) {
              summary.firstGroupGuardPos = callPos;
            }
            const gExpr = extractGroupIdArgText(node.arguments[0]);
            if (gExpr) summary.guardedGroupIdExprs.add(gExpr);
            if (branchDepth === 0) {
              summary.hasUnconditionalGroupGuard = true;
            }
          }
        } else if (
          objName === "groupMembersService" &&
          propName === "listByUser"
        ) {
          if (optChain) {
            summary.optionalAuthCalls.push(node);
          } else if (!awaited) {
            summary.unawaitedAuthCalls.push(node);
          } else if (swallowed) {
            summary.swallowedAuthCalls.push(node);
          } else {
            summary.hasUserMembershipsLookup = true;
            if (callPos < summary.firstGroupGuardPos) {
              summary.firstGroupGuardPos = callPos;
            }
            if (branchDepth === 0) {
              summary.hasUnconditionalUserMembershipsLookup = true;
            }
          }
        }

        if (serviceMeta.groupScopedServices.has(objName)) {
          summary.calledGroupServices.add(objName);
          const fqMethod = `${objName}.${propName}`;
          summary.calledGroupServiceMethods.add(fqMethod);
          const passesSessionUser = node.arguments.some(
            (arg) => ts.isIdentifier(arg) && sessionUserVars.has(arg.text),
          );
          const passesCreatedRootGroup = node.arguments.some((arg) => {
            if (ts.isIdentifier(arg) && createdRootGroupVars.has(arg.text)) {
              return true;
            }
            if (
              ts.isPropertyAccessExpression(arg) &&
              ts.isIdentifier(arg.expression) &&
              createdRootGroupVars.has(arg.expression.text) &&
              (arg.name.text === "groupId" || arg.name.text === "id")
            ) {
              return true;
            }
            return false;
          });
          if (
            passesSessionUser &&
            serviceMeta.userScopedServiceMethods.has(fqMethod)
          ) {
            summary.hasVerifiedUserScopedServiceCall = true;
          } else if (
            serviceMeta.rootTenantCreateServiceMethods.has(fqMethod) ||
            passesCreatedRootGroup
          ) {
            summary.hasRootTenantCreateCall = true;
          } else {
            summary.hasUnverifiedGroupServiceCall = true;
            if (callPos < summary.firstUnverifiedGroupServicePos) {
              summary.firstUnverifiedGroupServicePos = callPos;
            }
            for (const arg of node.arguments) {
              const gExpr = extractGroupIdArgText(arg);
              if (
                gExpr &&
                (GROUP_ID_FIELD_RE.test(gExpr.split(".").pop() || "") ||
                  gExpr.startsWith('"'))
              ) {
                summary.serviceGroupIdExprs.add(gExpr);
              }
            }
            if (branchDepth === 0) {
              summary.hasUnconditionalGroupServiceCall = true;
            }
          }
        }
      }

      if (ts.isIdentifier(expr)) {
        const fnName = canonicalName(expr.text, importAliases);

        if (fnName === "safeCompareSecret" || fnName === "verifyCronSecret") {
          if (isInsideThrowingIfGuard(node)) {
            summary.hasCronSecretCheck = true;
          }
        }

        if (
          fnName === "assertActiveGroupMember" ||
          fnName === "assertActiveGroupAdmin"
        ) {
          if (isSyntheticMembershipGuardCall(node, importAliases)) {
            summary.hasSyntheticGroupGuard = true;
          } else if (optChain) {
            summary.optionalAuthCalls.push(node);
          } else if (!awaited) {
            summary.unawaitedAuthCalls.push(node);
          } else if (swallowed) {
            summary.swallowedAuthCalls.push(node);
          } else {
            summary.hasGroupGuard = true;
            if (fnName === "assertActiveGroupAdmin") {
              summary.hasAdminGuard = true;
            }
            if (callPos < summary.firstGroupGuardPos) {
              summary.firstGroupGuardPos = callPos;
            }
            const gExpr = extractGroupIdArgText(node.arguments[0]);
            if (gExpr) summary.guardedGroupIdExprs.add(gExpr);
            if (branchDepth === 0) {
              summary.hasUnconditionalGroupGuard = true;
            }
          }
        }

        if (fnName === "parseInput" && node.arguments.length > 0) {
          let schemaArg = node.arguments[0];
          const seenSchemas = new Set();
          while (
            ts.isIdentifier(schemaArg) &&
            localSchemas.has(schemaArg.text) &&
            !seenSchemas.has(schemaArg.text)
          ) {
            seenSchemas.add(schemaArg.text);
            schemaArg = localSchemas.get(schemaArg.text);
          }
          while (
            ts.isCallExpression(schemaArg) &&
            ts.isPropertyAccessExpression(schemaArg.expression) &&
            !(
              ts.isIdentifier(schemaArg.expression.expression) &&
              schemaArg.expression.expression.text === "z" &&
              schemaArg.expression.name.text === "object"
            )
          ) {
            schemaArg = schemaArg.expression.expression;
            while (
              ts.isIdentifier(schemaArg) &&
              localSchemas.has(schemaArg.text) &&
              !seenSchemas.has(schemaArg.text)
            ) {
              seenSchemas.add(schemaArg.text);
              schemaArg = localSchemas.get(schemaArg.text);
            }
          }
          if (
            ts.isCallExpression(schemaArg) &&
            schemaArg.arguments.length > 0 &&
            ts.isObjectLiteralExpression(schemaArg.arguments[0])
          ) {
            for (const prop of schemaArg.arguments[0].properties) {
              if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
                const key = prop.name.text;
                if (GROUP_ID_FIELD_RE.test(key))
                  summary.hasGroupIdInInput = true;
                if (USER_ID_FIELD_RE.test(key)) {
                  summary.hasUserIdInInput = true;
                  summary.userIdInputNames.add(key);
                }
                if (
                  key === "token" ||
                  key === "slug" ||
                  key === "inviteToken"
                ) {
                  summary.hasInviteTokenOrSlugInInput = true;
                }
                if (
                  key.endsWith("Id") &&
                  !NON_CHILD_ID_FIELDS.has(key) &&
                  !GROUP_ID_FIELD_RE.test(key) &&
                  !USER_ID_FIELD_RE.test(key)
                ) {
                  summary.hasChildIdInInput = true;
                }
              }
            }
          }
        }

        const helperFn = localFunctions.get(expr.text);
        if (helperFn && !branchVisited.has(helperFn)) {
          const nested = analyzeFunctionTree(
            helperFn,
            localFunctions,
            serviceMeta,
            importAliases,
            localSchemas,
            branchVisited,
          );
          summary.hasSessionAuth ||= nested.hasSessionAuth;
          if (nested.hasSessionAuth && callPos < summary.firstAuthPos) {
            summary.firstAuthPos = callPos;
          }
          summary.hasCronSecretCheck ||= nested.hasCronSecretCheck;
          summary.hasGroupGuard ||= nested.hasGroupGuard;
          if (nested.hasGroupGuard && callPos < summary.firstGroupGuardPos) {
            summary.firstGroupGuardPos = callPos;
          }
          if (branchDepth === 0 && nested.hasUnconditionalGroupGuard) {
            summary.hasUnconditionalGroupGuard = true;
          }
          summary.hasUserMembershipsLookup ||= nested.hasUserMembershipsLookup;
          if (
            branchDepth === 0 &&
            nested.hasUnconditionalUserMembershipsLookup
          ) {
            summary.hasUnconditionalUserMembershipsLookup = true;
          }
          summary.hasSyntheticGroupGuard ||= nested.hasSyntheticGroupGuard;
          summary.hasAdminGuard ||= nested.hasAdminGuard;
          summary.hasGroupIdInInput ||= nested.hasGroupIdInInput;
          summary.hasUserIdInInput ||= nested.hasUserIdInInput;
          summary.hasChildIdInInput ||= nested.hasChildIdInInput;
          summary.hasInviteTokenOrSlugInInput ||=
            nested.hasInviteTokenOrSlugInInput;
          summary.hasVerifiedUserScopedServiceCall ||=
            nested.hasVerifiedUserScopedServiceCall;
          summary.hasRootTenantCreateCall ||= nested.hasRootTenantCreateCall;
          summary.hasUnverifiedGroupServiceCall ||=
            nested.hasUnverifiedGroupServiceCall;
          if (
            nested.hasUnverifiedGroupServiceCall &&
            callPos < summary.firstUnverifiedGroupServicePos
          ) {
            summary.firstUnverifiedGroupServicePos = callPos;
          }
          if (branchDepth === 0 && nested.hasUnconditionalGroupServiceCall) {
            summary.hasUnconditionalGroupServiceCall = true;
          }
          summary.comparesUserIdToSession ||= nested.comparesUserIdToSession;
          summary.unawaitedAuthCalls.push(...nested.unawaitedAuthCalls);
          summary.optionalAuthCalls.push(...nested.optionalAuthCalls);
          summary.swallowedAuthCalls.push(...nested.swallowedAuthCalls);
          summary.discardedMembershipCalls.push(
            ...nested.discardedMembershipCalls,
          );
          for (const s of nested.calledGroupServices)
            summary.calledGroupServices.add(s);
          for (const m of nested.calledGroupServiceMethods) {
            summary.calledGroupServiceMethods.add(m);
          }
          const paramToArgExpr = new Map();
          if (helperFn.parameters) {
            helperFn.parameters.forEach((param, idx) => {
              if (ts.isIdentifier(param.name) && node.arguments[idx]) {
                const argExpr = extractGroupIdArgText(node.arguments[idx]);
                if (argExpr) paramToArgExpr.set(param.name.text, argExpr);
              }
            });
          }
          for (const g of nested.guardedGroupIdExprs) {
            summary.guardedGroupIdExprs.add(paramToArgExpr.get(g) ?? g);
          }
          for (const g of nested.serviceGroupIdExprs) {
            summary.serviceGroupIdExprs.add(paramToArgExpr.get(g) ?? g);
          }
        }
      }
    }

    // Require throwing/error-returning guard on userId comparison
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
    ) {
      const leftText = node.left.getText();
      const rightText = node.right.getText();
      const hasSessionVar =
        Array.from(sessionUserVars).some(
          (v) =>
            new RegExp(`\\b${v}\\b`).test(leftText) ||
            new RegExp(`\\b${v}\\b`).test(rightText),
        ) ||
        /\b(currentUserId|sessionUserId)\b/.test(leftText) ||
        /\b(currentUserId|sessionUserId)\b/.test(rightText);
      const hasInputUserId = Array.from(summary.userIdInputNames).some(
        (u) =>
          new RegExp(`\\b${u}\\b`).test(leftText) ||
          new RegExp(`\\b${u}\\b`).test(rightText),
      );
      if (hasInputUserId && hasSessionVar) {
        // Must be inside an `if (...)` whose branch throws or returns an error
        let cur = node.parent;
        while (cur && !ts.isIfStatement(cur) && !ts.isBlock(cur)) {
          cur = cur.parent;
        }
        if (
          cur &&
          ts.isIfStatement(cur) &&
          (blockContainsThrowOrErrorReturn(cur.thenStatement) ||
            blockContainsThrowOrErrorReturn(cur.elseStatement))
        ) {
          summary.comparesUserIdToSession = true;
        }
      }
    }

    ts.forEachChild(node, (child) => visit(child, branchDepth));
  }

  visit(fnNode, 0);

  return summary;
}

export function auditControllerAuthGuards(rootDir, options = {}) {
  const controllersDir = path.join(rootDir, "src", "controllers");
  if (!fs.existsSync(controllersDir)) {
    return { ok: true, filesScanned: 0, violations: [] };
  }

  const serviceMeta = discoverServiceMetadata(rootDir);
  const publicControllerMethods = discoverPublicControllerMethods(
    rootDir,
    options,
  );
  const absFiles = collectControllerFilesRecursive(controllersDir);
  const violations = [];

  for (const absPath of absFiles) {
    const relPath = path.relative(rootDir, absPath).replace(/\\/g, "/");
    const fileName = path.basename(absPath);
    const slug = fileName.endsWith(".controller.ts")
      ? fileName.slice(0, -".controller.ts".length)
      : fileName.slice(0, -".ts".length);
    const controllerVar = `${kebabToCamel(slug)}Controller`;
    const content = fs.readFileSync(absPath, "utf8");
    const sourceFile = ts.createSourceFile(
      absPath,
      content,
      ts.ScriptTarget.Latest,
      true,
    );

    const importAliases = collectImportAliases(sourceFile);
    for (const sh of detectShadowedAuthSymbols(sourceFile)) {
      violations.push({
        ruleId: "controller-shadowed-auth-service",
        file: relPath,
        line: getLine(sourceFile, sh.node),
        method: "<module>",
        message: `Local declaration shadows reserved auth/guard symbol "${sh.name}". Import it from its canonical service/lib module.`,
      });
    }

    const localFunctions = collectLocalFunctions(sourceFile);
    const localSchemas = collectLocalSchemas(sourceFile);
    const methods = collectExportedControllerMethods(
      sourceFile,
      localFunctions,
    );

    for (const { exportName, node } of methods) {
      const line = getLine(sourceFile, node);
      const summary = analyzeFunctionTree(
        node,
        localFunctions,
        serviceMeta,
        importAliases,
        localSchemas,
      );
      const callsGroupService = summary.calledGroupServices.size > 0;
      const isPublicControllerMethod = publicControllerMethods.has(
        `${controllerVar}.${exportName}`,
      );

      for (const badNode of summary.unawaitedAuthCalls) {
        violations.push({
          ruleId: "controller-unawaited-auth-guard",
          file: relPath,
          line: getLine(sourceFile, badNode),
          method: exportName,
          message: `Controller method "${exportName}" invokes an async auth/membership guard without awaiting it.`,
        });
      }

      for (const badNode of summary.optionalAuthCalls) {
        violations.push({
          ruleId: "controller-optional-auth-guard",
          file: relPath,
          line: getLine(sourceFile, badNode),
          method: exportName,
          message: `Controller method "${exportName}" uses optional chaining (?.) on an auth/membership guard, which can silently skip enforcement.`,
        });
      }

      for (const badNode of summary.swallowedAuthCalls) {
        violations.push({
          ruleId: "controller-swallowed-auth-guard",
          file: relPath,
          line: getLine(sourceFile, badNode),
          method: exportName,
          message: `Controller method "${exportName}" wraps an auth/membership guard in a try/catch block that does not unconditionally throw or return 401/403.`,
        });
      }

      if (!isPublicControllerMethod) {
        for (const badNode of summary.discardedMembershipCalls) {
          violations.push({
            ruleId: "controller-discarded-membership-result",
            file: relPath,
            line: getLine(sourceFile, badNode),
            method: exportName,
            message: `Controller method "${exportName}" calls groupMembersService.getByGroupAndUser() without capturing or checking its return value.`,
          });
        }
      }

      const isAllowedCronController =
        ALLOWED_CRON_CONTROLLERS.has(relPath) ||
        path.basename(relPath).startsWith("cron");
      const effectiveCronSecretCheck =
        isAllowedCronController && summary.hasCronSecretCheck;

      if (
        !isPublicControllerMethod &&
        !summary.hasSessionAuth &&
        !effectiveCronSecretCheck
      ) {
        violations.push({
          ruleId: "controller-auth-required",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" does not authenticate the caller via awaited authSession.getUserId().`,
        });
      }

      const onlyTokenLookupGroupServices =
        callsGroupService &&
        Array.from(summary.calledGroupServices).every((s) =>
          serviceMeta.tokenLookupServices.has(s),
        );
      const isPureUserScoped =
        !summary.hasGroupIdInInput &&
        summary.hasVerifiedUserScopedServiceCall &&
        !summary.hasUnverifiedGroupServiceCall;
      const isRootGroupCreate =
        summary.hasSessionAuth &&
        !summary.hasGroupIdInInput &&
        !summary.hasChildIdInInput &&
        summary.hasRootTenantCreateCall &&
        !summary.hasUnverifiedGroupServiceCall;
      const isInviteTokenFlow =
        summary.hasInviteTokenOrSlugInInput &&
        !summary.hasGroupIdInInput &&
        !summary.hasChildIdInInput &&
        onlyTokenLookupGroupServices;

      const isExemptGroupBootstrap =
        isPublicControllerMethod ||
        effectiveCronSecretCheck ||
        isInviteTokenFlow ||
        isRootGroupCreate ||
        isPureUserScoped;

      if (summary.hasSyntheticGroupGuard) {
        violations.push({
          ruleId: "controller-synthetic-group-guard",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" passes a synthetic Promise.resolve(...) membership loader to assertActiveGroupMember/assertActiveGroupAdmin; query membership directly via groupMembersService.`,
        });
      }

      const hasEffectiveGroupGuard =
        summary.hasGroupGuard ||
        (!summary.hasGroupIdInInput &&
          !summary.hasChildIdInInput &&
          summary.hasUserMembershipsLookup);
      const hasEffectiveUnconditionalGroupGuard =
        summary.hasUnconditionalGroupGuard ||
        (!summary.hasGroupIdInInput &&
          !summary.hasChildIdInInput &&
          summary.hasUnconditionalUserMembershipsLookup);

      if (
        !isExemptGroupBootstrap &&
        (summary.hasGroupIdInInput || callsGroupService) &&
        !hasEffectiveGroupGuard
      ) {
        violations.push({
          ruleId: "controller-group-guard-required",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" accesses group-scoped data without an explicit controller-level membership/admin guard (assertActiveGroupMember, assertActiveGroupAdmin, or groupMembersService.getByGroupAndUser).`,
        });
      } else if (
        !isExemptGroupBootstrap &&
        summary.hasUnconditionalGroupServiceCall &&
        hasEffectiveGroupGuard &&
        !hasEffectiveUnconditionalGroupGuard
      ) {
        violations.push({
          ruleId: "controller-conditional-group-guard",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" only calls a group membership/admin guard inside a conditional branch before an unconditional group-scoped service call; enforce membership on every execution path.`,
        });
      }

      // Ordering checks: auth and group guard must precede group-scoped service calls
      if (
        !isPublicControllerMethod &&
        summary.hasSessionAuth &&
        summary.hasUnverifiedGroupServiceCall &&
        summary.firstAuthPos > summary.firstUnverifiedGroupServicePos
      ) {
        violations.push({
          ruleId: "controller-auth-after-service-call",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" invokes a group-scoped service before authenticating the caller via authSession.getUserId().`,
        });
      }

      if (
        !isExemptGroupBootstrap &&
        hasEffectiveGroupGuard &&
        summary.hasUnverifiedGroupServiceCall &&
        summary.firstGroupGuardPos > summary.firstUnverifiedGroupServicePos
      ) {
        violations.push({
          ruleId: "controller-guard-after-service-call",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" invokes a group-scoped service before running the group membership/admin guard.`,
        });
      }

      // Group ID correlation: if guard checks a literal/different groupId than service receives
      if (
        !isExemptGroupBootstrap &&
        summary.guardedGroupIdExprs.size > 0 &&
        summary.serviceGroupIdExprs.size > 0
      ) {
        const hasOverlap = Array.from(summary.serviceGroupIdExprs).some((sg) =>
          summary.guardedGroupIdExprs.has(sg),
        );
        if (!hasOverlap) {
          violations.push({
            ruleId: "controller-group-guard-mismatch",
            file: relPath,
            line,
            method: exportName,
            message: `Controller method "${exportName}" guards groupId (${Array.from(summary.guardedGroupIdExprs).join(", ")}) but passes a different groupId (${Array.from(summary.serviceGroupIdExprs).join(", ")}) to the service call.`,
          });
        }
      }

      if (
        summary.hasUserIdInInput &&
        !summary.hasAdminGuard &&
        !summary.comparesUserIdToSession
      ) {
        violations.push({
          ruleId: "controller-userid-input-guard",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" accepts an arbitrary userId input without a throwing/error-returning comparison against the authenticated session user or requiring assertActiveGroupAdmin().`,
        });
      }

      if (
        summary.hasChildIdInInput &&
        callsGroupService &&
        !summary.hasGroupIdInInput &&
        !summary.hasGroupGuard
      ) {
        violations.push({
          ruleId: "controller-child-resource-guard",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" looks up a group child resource without a groupId or membership guard.`,
        });
      }
    }
  }

  return {
    ok: violations.length === 0,
    filesScanned: absFiles.length,
    violations,
  };
}

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    json: false,
    verbose: false,
    publicAllowlistPath: undefined,
  };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg.startsWith("--root=")) {
      args.root = path.resolve(arg.slice("--root=".length));
    } else if (arg.startsWith("--public-allowlist=")) {
      args.publicAllowlistPath = arg.slice("--public-allowlist=".length);
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = auditControllerAuthGuards(args.root, {
    publicAllowlistPath: args.publicAllowlistPath,
  });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(
      `[tier1:controller-auth-guards] PASS — scanned ${result.filesScanned} controller file(s) with 0 violations.`,
    );
  } else {
    console.log(
      `[tier1:controller-auth-guards] FAIL — ${result.violations.length} violation(s) across ${result.filesScanned} controller file(s):\n`,
    );
    const limit = args.verbose ? Infinity : 20;
    for (const v of result.violations.slice(0, limit)) {
      console.log(`  [${v.ruleId}] ${v.file}:${v.line} (${v.method})`);
      console.log(`    ${v.message}`);
    }
    if (result.violations.length > limit) {
      console.log(
        `  ... and ${result.violations.length - limit} more (run with --verbose to list all)`,
      );
    }
  }

  process.exit(result.ok ? 0 : 1);
}

const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main();
}
