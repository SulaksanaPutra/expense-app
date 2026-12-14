#!/usr/bin/env node
/**
 * verifications/tier1/api/verify-controller-auth-guards.mjs
 *
 * Deterministic Tier 1 AST security guard for `src/controllers/*.controller.ts`.
 * Dynamically derives group-scoped services, token-lookup services, and genuinely
 * user-ownership-filtered service methods from `src/types/` + `src/services/*.service.ts`.
 *
 * Exports:
 *   - auditControllerAuthGuards(rootDir)
 *
 * CLI usage:
 *   node verifications/tier1/api/verify-controller-auth-guards.mjs [--root=.] [--json] [--verbose]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const NON_CHILD_ID_FIELDS = new Set([
  "groupId",
  "userId",
  "actorId",
  "payerId",
  "recipientId",
  "createdBy",
  "updatedBy",
  "memberId",
]);

const OWNER_COLUMN_RE =
  /\.eq\(\s*["'](?:user_id|creditor_id|owner_id|recipient_id)["']\s*,/;

function walkAst(node, visitor) {
  visitor(node);
  ts.forEachChild(node, (child) => walkAst(child, visitor));
}

function getLine(sourceFile, node) {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

function kebabToCamel(slug) {
  return slug.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

/**
 * Dynamically inspects `src/types/` and `src/services/*.service.ts` to derive:
 *  - `groupScopedServices`: services whose DB table has `group_id` (or is `groups`)
 *  - `tokenLookupServices`: services whose DB table has a `token` or `slug` column
 *  - `userScopedServiceMethods`: `"<serviceVar>.<method>"` entries whose implementation
 *    explicitly filters its DB query by `.eq("user_id" | "creditor_id" | "owner_id" | "recipient_id", ...)`
 */
function discoverServiceMetadata(rootDir) {
  const groupTables = new Set(["groups"]);
  const tokenTables = new Set();
  const typesDir = path.join(rootDir, "src", "types");
  const dbPath = path.join(typesDir, "database.ts");

  if (fs.existsSync(dbPath)) {
    const dbSrc = fs.readFileSync(dbPath, "utf8");
    const dbSf = ts.createSourceFile(dbPath, dbSrc, ts.ScriptTarget.Latest, true);
    const entityHasGroupId = new Set();
    const entityHasTokenOrSlug = new Set();

    if (fs.existsSync(typesDir)) {
      for (const entry of fs.readdirSync(typesDir)) {
        if (!entry.endsWith(".ts") || entry === "database.ts" || entry === "index.ts") {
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
                .filter((m) => ts.isPropertySignature(m) && ts.isIdentifier(m.name))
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
            const asRowMatch = tableText.match(/\bAsRow<\s*([A-Za-z0-9_]+)\s*>/);
            if (/\bgroup_id\b/.test(tableText) || (asRowMatch && entityHasGroupId.has(asRowMatch[1]))) {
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
      const sf = ts.createSourceFile(absPath, content, ts.ScriptTarget.Latest, true);

      const fromRe = /\.from\(\s*["']([a-z0-9_]+)["']\s*\)/g;
      let match;
      while ((match = fromRe.exec(content)) !== null) {
        if (groupTables.has(match[1])) groupScopedServices.add(serviceVar);
        if (tokenTables.has(match[1])) tokenLookupServices.add(serviceVar);
      }
      // Also detect RPC-only services whose RPC names or bodies reference group-scoped operations
      if (
        !groupScopedServices.has(serviceVar) &&
        /\.rpc\(\s*["'][a-z0-9_]+["']/i.test(content) &&
        /\bp_group_id\b|\bgroup_id\b/i.test(content)
      ) {
        groupScopedServices.add(serviceVar);
      }

      // Inspect each exported service method to see if it explicitly filters by an owner column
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
            ts.isObjectLiteralExpression(decl.initializer)
          ) {
            for (const prop of decl.initializer.properties) {
              let exportMethodName = null;
              let fnNode = null;
              if (ts.isShorthandPropertyAssignment(prop)) {
                exportMethodName = prop.name.text;
                fnNode = localFns.get(prop.name.text);
              } else if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
                exportMethodName = prop.name.text;
                fnNode = ts.isIdentifier(prop.initializer)
                  ? localFns.get(prop.initializer.text)
                  : prop.initializer;
              } else if (ts.isMethodDeclaration(prop) && ts.isIdentifier(prop.name)) {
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
                  userScopedServiceMethods.add(`${serviceVar}.${exportMethodName}`);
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

/**
 * Resolves which `<controllerVar>.<method>` handlers are legitimately public by
 * cross-checking `src/app/api/[[...route]]/route.ts` route bindings against BOTH
 * `docs/architecture/openapi.json` (`security: []`) and the trusted
 * `public-endpoints-allowlist.json` manifest (preventing unreviewed self-exemption).
 */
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

  // Intersect with OpenAPI `security: []` when openapi.json is present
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
          if (effSec.length === 0) {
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
  const basePath = basePathMatch ? basePathMatch[1].replace(/\/+$/, "") : "/api";
  const methodSet = new Set(["get", "post", "put", "patch", "delete"]);

  // Map `${controllerVar}.${method}` -> Set<`${METHOD} ${openApiPath}`>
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

  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    const isExported = stmt.modifiers?.some(
      (m) => m.kind === ts.SyntaxKind.ExportKeyword,
    );
    if (!isExported) continue;

    for (const decl of stmt.declarationList.declarations) {
      if (
        ts.isIdentifier(decl.name) &&
        decl.name.text.endsWith("Controller") &&
        decl.initializer &&
        ts.isObjectLiteralExpression(decl.initializer)
      ) {
        for (const prop of decl.initializer.properties) {
          if (ts.isShorthandPropertyAssignment(prop)) {
            const fnNode = localFunctions.get(prop.name.text);
            if (fnNode) {
              methods.push({ exportName: prop.name.text, node: fnNode });
            }
          } else if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
            const init = prop.initializer;
            if (ts.isIdentifier(init)) {
              const fnNode = localFunctions.get(init.text);
              if (fnNode) {
                methods.push({ exportName: prop.name.text, node: fnNode });
              }
            } else if (
              ts.isArrowFunction(init) ||
              ts.isFunctionExpression(init)
            ) {
              methods.push({ exportName: prop.name.text, node: init });
            }
          } else if (ts.isMethodDeclaration(prop) && ts.isIdentifier(prop.name)) {
            methods.push({ exportName: prop.name.text, node: prop });
          }
        }
      }
    }
  }

  return methods;
}

function isGroupGuardCall(node) {
  if (!ts.isCallExpression(node)) return false;
  const expr = node.expression;
  if (ts.isIdentifier(expr)) {
    return (
      expr.text === "assertActiveGroupMember" ||
      expr.text === "assertActiveGroupAdmin"
    );
  }
  if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
    return (
      expr.expression.text === "groupMembersService" &&
      (expr.name.text === "getByGroupAndUser" ||
        expr.name.text === "listByUser" ||
        expr.name.text === "listByUserAndGroups")
    );
  }
  return false;
}

function isSyntheticMembershipGuardCall(node) {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) {
    return false;
  }
  if (
    node.expression.text !== "assertActiveGroupMember" &&
    node.expression.text !== "assertActiveGroupAdmin"
  ) {
    return false;
  }
  const secondArg = node.arguments[1];
  if (!secondArg) return false;
  return /\bPromise\.resolve\s*\(/.test(secondArg.getText());
}

function subtreeHasGroupGuard(node) {
  if (!node) return false;
  let found = false;
  walkAst(node, (n) => {
    if (isGroupGuardCall(n) && !isSyntheticMembershipGuardCall(n)) {
      found = true;
    }
  });
  return found;
}

function analyzeFunctionTree(
  fnNode,
  localFunctions,
  serviceMeta,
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
  };
  const sessionUserVars = new Set();
  const createdRootGroupVars = new Set();

  if (!fnNode || visited.has(fnNode)) {
    return summary;
  }
  const branchVisited = new Set(visited);
  branchVisited.add(fnNode);

  walkAst(fnNode, (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      const initText = node.initializer.getText();
      if (/\bsessionService\.getUserId\s*\(/.test(initText)) {
        sessionUserVars.add(node.name.text);
      }
      for (const rootCreateFq of serviceMeta.rootTenantCreateServiceMethods) {
        const escaped = rootCreateFq.replace(/\./g, "\\s*\\.\\s*");
        if (new RegExp(`\\b${escaped}\\s*\\(`).test(initText)) {
          createdRootGroupVars.add(node.name.text);
        }
      }
    }
  });

  function visit(node, branchDepth) {
    if (!node) return;

    // An if/else where BOTH branches contain a real group guard counts as unconditional
    if (
      branchDepth === 0 &&
      ts.isIfStatement(node) &&
      node.elseStatement &&
      subtreeHasGroupGuard(node.thenStatement) &&
      subtreeHasGroupGuard(node.elseStatement)
    ) {
      summary.hasGroupGuard = true;
      summary.hasUnconditionalGroupGuard = true;
    }

    if (ts.isCallExpression(node)) {
      const expr = node.expression;

      if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
        const objName = expr.expression.text;
        const propName = expr.name.text;

        if (
          objName === "sessionService" &&
          propName === "getUserId"
        ) {
          summary.hasSessionAuth = true;
        }

        // Note: groupMembersService.listByUser() only lists the caller's own
        // memberships; it does NOT verify membership for a caller-supplied
        // groupId/childId. Track it separately so it only satisfies scoping
        // when the method takes no groupId/childId input.
        if (
          objName === "groupMembersService" &&
          (propName === "getByGroupAndUser" ||
            propName === "listByUserAndGroups")
        ) {
          summary.hasGroupGuard = true;
          if (branchDepth === 0) {
            summary.hasUnconditionalGroupGuard = true;
          }
        } else if (
          objName === "groupMembersService" &&
          propName === "listByUser"
        ) {
          summary.hasUserMembershipsLookup = true;
          if (branchDepth === 0) {
            summary.hasUnconditionalUserMembershipsLookup = true;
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
            if (branchDepth === 0) {
              summary.hasUnconditionalGroupServiceCall = true;
            }
          }
        }
      }

      if (ts.isIdentifier(expr)) {
        const fnName = expr.text;

        if (fnName === "safeCompareSecret") {
          summary.hasCronSecretCheck = true;
        }

        if (fnName === "assertActiveGroupMember") {
          if (isSyntheticMembershipGuardCall(node)) {
            summary.hasSyntheticGroupGuard = true;
          } else {
            summary.hasGroupGuard = true;
            if (branchDepth === 0) {
              summary.hasUnconditionalGroupGuard = true;
            }
          }
        }

        if (fnName === "assertActiveGroupAdmin") {
          if (isSyntheticMembershipGuardCall(node)) {
            summary.hasSyntheticGroupGuard = true;
          } else {
            summary.hasGroupGuard = true;
            summary.hasAdminGuard = true;
            if (branchDepth === 0) {
              summary.hasUnconditionalGroupGuard = true;
            }
          }
        }

        if (fnName === "parseInput" && node.arguments.length > 0) {
          let schemaArg = node.arguments[0];
          // Resolve top-level named Zod schema declarations (e.g. `parseInput(CreateExpenseSchema, raw)`)
          const seenSchemas = new Set();
          while (ts.isIdentifier(schemaArg) && localSchemas.has(schemaArg.text) && !seenSchemas.has(schemaArg.text)) {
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
            while (ts.isIdentifier(schemaArg) && localSchemas.has(schemaArg.text) && !seenSchemas.has(schemaArg.text)) {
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
                if (key === "groupId") summary.hasGroupIdInInput = true;
                if (key === "userId") summary.hasUserIdInInput = true;
                if (key === "token" || key === "slug" || key === "inviteToken") {
                  summary.hasInviteTokenOrSlugInInput = true;
                }
                if (key.endsWith("Id") && !NON_CHILD_ID_FIELDS.has(key)) {
                  summary.hasChildIdInInput = true;
                }
              }
            }
          }
        }

        const helperFn = localFunctions.get(fnName);
        if (helperFn && !branchVisited.has(helperFn)) {
          const nested = analyzeFunctionTree(
            helperFn,
            localFunctions,
            serviceMeta,
            localSchemas,
            branchVisited,
          );
          summary.hasSessionAuth ||= nested.hasSessionAuth;
          summary.hasCronSecretCheck ||= nested.hasCronSecretCheck;
          summary.hasGroupGuard ||= nested.hasGroupGuard;
          if (branchDepth === 0 && nested.hasUnconditionalGroupGuard) {
            summary.hasUnconditionalGroupGuard = true;
          }
          summary.hasUserMembershipsLookup ||= nested.hasUserMembershipsLookup;
          if (branchDepth === 0 && nested.hasUnconditionalUserMembershipsLookup) {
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
          if (branchDepth === 0 && nested.hasUnconditionalGroupServiceCall) {
            summary.hasUnconditionalGroupServiceCall = true;
          }
          summary.comparesUserIdToSession ||= nested.comparesUserIdToSession;
          for (const s of nested.calledGroupServices) {
            summary.calledGroupServices.add(s);
          }
          for (const m of nested.calledGroupServiceMethods) {
            summary.calledGroupServiceMethods.add(m);
          }
        }
      }
    }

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
      const hasInputUserId =
        /\buserId\b/.test(leftText) || /\buserId\b/.test(rightText);
      if (hasInputUserId && hasSessionVar) {
        summary.comparesUserIdToSession = true;
      }
    }

    if (ts.isIfStatement(node)) {
      visit(node.expression, branchDepth);
      visit(node.thenStatement, branchDepth + 1);
      if (node.elseStatement) {
        visit(node.elseStatement, branchDepth + 1);
      }
      return;
    }

    if (ts.isConditionalExpression(node)) {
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
  const files = fs
    .readdirSync(controllersDir)
    .filter((f) => f.endsWith(".controller.ts"))
    .sort();

  const violations = [];

  for (const fileName of files) {
    const absPath = path.join(controllersDir, fileName);
    const relPath = `src/controllers/${fileName}`;
    const slug = fileName.slice(0, -".controller.ts".length);
    const controllerVar = `${kebabToCamel(slug)}Controller`;
    const content = fs.readFileSync(absPath, "utf8");
    const sourceFile = ts.createSourceFile(
      absPath,
      content,
      ts.ScriptTarget.Latest,
      true,
    );

    const localFunctions = collectLocalFunctions(sourceFile);
    const localSchemas = collectLocalSchemas(sourceFile);
    const methods = collectExportedControllerMethods(sourceFile, localFunctions);

    for (const { exportName, node } of methods) {
      const line = getLine(sourceFile, node);
      const summary = analyzeFunctionTree(node, localFunctions, serviceMeta, localSchemas);
      const callsGroupService = summary.calledGroupServices.size > 0;
      const isPublicControllerMethod = publicControllerMethods.has(
        `${controllerVar}.${exportName}`,
      );

      if (
        !isPublicControllerMethod &&
        !summary.hasSessionAuth &&
        !summary.hasCronSecretCheck
      ) {
        violations.push({
          ruleId: "controller-auth-required",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" does not authenticate the caller via sessionService.getUserId() / getOptionalUserId().`,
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
        summary.hasCronSecretCheck ||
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
          message: `Controller method "${exportName}" accepts an arbitrary "userId" input without comparing it to the authenticated session user or requiring assertActiveGroupAdmin().`,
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
    filesScanned: files.length,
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
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main();
}
