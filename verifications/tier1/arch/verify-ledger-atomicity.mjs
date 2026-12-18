#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-ledger-atomicity.mjs
 *
 * Zero-infra deterministic Tier 1 AST ratchet enforcing ledger atomicity across:
 *   1. Services (`src/services/*.service.ts`): max 1 mutating Supabase DB call
 *      (`.from(...).insert/.update/.upsert/.delete` or `.rpc`) per exported method
 *      across its local helper call graph. Excludes non-Supabase calls like `Map.delete()`.
 *   2. Controllers (`src/controllers/*.controller.ts`): max 1 mutating service or RPC call
 *      per exported action across its local helper call graph.
 *
 * Legacy multi-mutation flows are baselined in a strictly shrink-only allowlist
 * (`verifications/tier1/arch/ledger-atomicity-allowlist.json`).
 *
 * Exports:
 *   - auditLedgerAtomicity(rootDir, options)
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-ledger-atomicity.mjs [--root=.] [--allowlist=<path>] [--baseline-allowlist=<path>] [--json] [--verbose]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const DEFAULT_ALLOWLIST_REL = path.join(
  "verifications",
  "tier1",
  "arch",
  "ledger-atomicity-allowlist.json",
);

const SUPABASE_MUTATION_METHODS = new Set([
  "insert",
  "update",
  "upsert",
  "delete",
]);

const NON_SUPABASE_FROM_RECEIVERS = new Set([
  "Array",
  "Buffer",
  "Object",
  "Set",
  "Map",
  "Int8Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Int32Array",
  "Uint32Array",
  "Float32Array",
  "Float64Array",
  "BigInt64Array",
  "BigUint64Array",
]);

const FALLBACK_MUTATING_METHOD_RE =
  /^(?:create|update|upsert|delete|remove|add|insert|set|mark|revoke|accept|archive|restore|lock|claim|close|confirm|ensure)(?:[A-Z]|$)/;

const VALID_LAYERS = new Set(["service", "controller"]);

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).replace(/\\/g, "/");
}

function getLine(sourceFile, node) {
  return (
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
  );
}

function walkAst(node, visitor) {
  visitor(node);
  ts.forEachChild(node, (child) => walkAst(child, visitor));
}

function hasExportModifier(node) {
  return Boolean(
    node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
  );
}

function kebabToCamel(slug) {
  return slug.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

/**
 * Collects top-level local function declarations and function/arrow variable
 * initializers in a module so exported methods can traverse their local helper
 * call graphs.
 *
 * @param {ts.SourceFile} sourceFile
 * @returns {Map<string, ts.Node>}
 */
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

/**
 * Collects exported methods from `export const <name><Suffix> = { ... }` as well
 * as any standalone exported functions in the file.
 *
 * @param {ts.SourceFile} sourceFile
 * @param {Map<string, ts.Node>} localFunctions
 * @param {string} objectSuffix
 * @param {string} fallbackNamespace
 * @returns {Array<{ id: string, objName: string, methodName: string, node: ts.Node }>}
 */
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

function collectQueryBuilderHelperNames(localFunctions) {
  const helpers = new Set();
  for (const [fnName, fnNode] of localFunctions.entries()) {
    let returnsFrom = false;
    walkAst(fnNode, (n) => {
      if (returnsFrom) return;
      if (
        ts.isCallExpression(n) &&
        getCallMethodName(n.expression)?.methodName === "from"
      ) {
        const recv = n.expression.expression;
        if (!(
          ts.isIdentifier(recv) && NON_SUPABASE_FROM_RECEIVERS.has(recv.text)
        )) {
          returnsFrom = true;
        }
      }
    });
    if (returnsFrom) helpers.add(fnName);
  }
  return helpers;
}

function collectExportedMethods(
  sourceFile,
  localFunctions,
  objectSuffix,
  fallbackNamespace,
) {
  const methods = [];
  const seenIds = new Set();

  const addMethod = (objName, methodName, node) => {
    const id = `${objName}.${methodName}`;
    if (seenIds.has(id)) return;
    seenIds.add(id);
    methods.push({ id, objName, methodName, node });
  };

  for (const stmt of sourceFile.statements) {
    if (
      ts.isFunctionDeclaration(stmt) &&
      hasExportModifier(stmt) &&
      stmt.name &&
      stmt.body
    ) {
      addMethod(fallbackNamespace, stmt.name.text, stmt);
      continue;
    }

    if (ts.isClassDeclaration(stmt) && hasExportModifier(stmt)) {
      const clsName = stmt.name?.text ?? fallbackNamespace;
      for (const member of stmt.members) {
        if (ts.isMethodDeclaration(member) && member.name && member.body) {
          const mName =
            ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)
              ? member.name.text
              : null;
          if (mName && mName !== "constructor") {
            addMethod(clsName, mName, member);
          }
        } else if (
          ts.isPropertyDeclaration(member) &&
          member.name &&
          member.initializer
        ) {
          const mName =
            ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)
              ? member.name.text
              : null;
          const unwrappedProp = unwrapServiceContainer(member.initializer);
          if (
            mName &&
            unwrappedProp &&
            (ts.isArrowFunction(unwrappedProp) ||
              ts.isFunctionExpression(unwrappedProp))
          ) {
            addMethod(clsName, mName, unwrappedProp);
          }
        }
      }
      continue;
    }

    if (
      ts.isExportAssignment(stmt) &&
      !stmt.isExportEquals &&
      stmt.expression
    ) {
      const expr = unwrapServiceContainer(stmt.expression);
      if (ts.isObjectLiteralExpression(expr)) {
        for (const prop of expr.properties) {
          if (ts.isShorthandPropertyAssignment(prop)) {
            const fnNode = localFunctions.get(prop.name.text);
            if (fnNode) addMethod(fallbackNamespace, prop.name.text, fnNode);
          } else if (
            ts.isPropertyAssignment(prop) &&
            ts.isIdentifier(prop.name)
          ) {
            const init = prop.initializer;
            if (ts.isIdentifier(init) && localFunctions.has(init.text)) {
              addMethod(
                fallbackNamespace,
                prop.name.text,
                localFunctions.get(init.text),
              );
            } else if (
              ts.isArrowFunction(init) ||
              ts.isFunctionExpression(init)
            ) {
              addMethod(fallbackNamespace, prop.name.text, init);
            }
          } else if (
            ts.isMethodDeclaration(prop) &&
            ts.isIdentifier(prop.name)
          ) {
            addMethod(fallbackNamespace, prop.name.text, prop);
          }
        }
      }
      continue;
    }

    if (!ts.isVariableStatement(stmt) || !hasExportModifier(stmt)) {
      continue;
    }

    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
      const exportName = decl.name.text;

      const unwrappedInit = unwrapServiceContainer(decl.initializer);
      if (unwrappedInit && ts.isObjectLiteralExpression(unwrappedInit)) {
        for (const prop of unwrappedInit.properties) {
          if (ts.isShorthandPropertyAssignment(prop)) {
            const fnNode = localFunctions.get(prop.name.text);
            if (fnNode) {
              addMethod(exportName, prop.name.text, fnNode);
            }
          } else if (
            ts.isPropertyAssignment(prop) &&
            ts.isIdentifier(prop.name)
          ) {
            const init = prop.initializer;
            if (ts.isIdentifier(init)) {
              const fnNode = localFunctions.get(init.text);
              if (fnNode) {
                addMethod(exportName, prop.name.text, fnNode);
              }
            } else if (
              ts.isArrowFunction(init) ||
              ts.isFunctionExpression(init)
            ) {
              addMethod(exportName, prop.name.text, init);
            }
          } else if (
            ts.isMethodDeclaration(prop) &&
            ts.isIdentifier(prop.name)
          ) {
            addMethod(exportName, prop.name.text, prop);
          }
        }
      } else if (
        unwrappedInit &&
        (ts.isArrowFunction(unwrappedInit) ||
          ts.isFunctionExpression(unwrappedInit))
      ) {
        addMethod(fallbackNamespace, exportName, unwrappedInit);
      }
    }
  }

  return methods;
}

/**
 * Checks whether an expression represents a Supabase `.from(...)` query builder
 * chain (either directly or via a local variable bound to `.from(...)`),
 * excluding built-ins like `Array.from(...)` or `Buffer.from(...)`.
 *
 * @param {ts.Expression} expr
 * @param {Set<string>} fromBuilderVars
 * @returns {boolean}
 */
function isSupabaseFromChain(
  expr,
  fromBuilderVars,
  queryBuilderHelpers = new Set(),
) {
  let cur = expr;
  while (cur) {
    if (
      ts.isParenthesizedExpression(cur) ||
      ts.isAwaitExpression(cur) ||
      ts.isAsExpression(cur) ||
      ts.isNonNullExpression(cur)
    ) {
      cur = cur.expression;
      continue;
    }

    if (ts.isIdentifier(cur)) {
      return fromBuilderVars.has(cur.text);
    }

    if (
      ts.isCallExpression(cur) &&
      (ts.isPropertyAccessExpression(cur.expression) ||
        ts.isElementAccessExpression(cur.expression))
    ) {
      const propName = getCallMethodName(cur.expression)?.methodName;
      const receiver = cur.expression.expression;
      if (propName === "from") {
        if (
          ts.isIdentifier(receiver) &&
          NON_SUPABASE_FROM_RECEIVERS.has(receiver.text)
        ) {
          return false;
        }
        return true;
      }
      cur = receiver;
      continue;
    }

    if (
      ts.isCallExpression(cur) &&
      ts.isIdentifier(cur.expression) &&
      queryBuilderHelpers.has(cur.expression.text)
    ) {
      return true;
    }

    if (ts.isPropertyAccessExpression(cur)) {
      cur = cur.expression;
      continue;
    }

    break;
  }
  return false;
}

/**
 * Collects local variables initialized from a Supabase `.from(...)` call inside a
 * function subtree so split chains like `const q = supabase.from("x"); q.insert(...)`
 * are detected.
 *
 * @param {ts.Node} fnNode
 * @returns {Set<string>}
 */
function collectFromBuilderVars(fnNode, queryBuilderHelpers = new Set()) {
  const vars = new Set();
  walkAst(fnNode, (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      isSupabaseFromChain(node.initializer, vars, queryBuilderHelpers)
    ) {
      vars.add(node.name.text);
    }
  });
  return vars;
}

/**
 * Collects all Supabase DB mutations reachable from a service function across its
 * local helper call graph. Uses a path-scoped call stack so calling the same
 * mutating helper twice counts as 2 mutations while cycles terminate safely.
 *
 * @param {ts.SourceFile} sourceFile
 * @param {ts.Node} fnNode
 * @param {Map<string, ts.Node>} localFunctions
 * @param {Set<ts.Node>} [callStack]
 * @param {string[]} [viaPath]
 * @returns {Array<{ target: string, line: number, via?: string[] }>}
 */
function getCallMethodName(expr) {
  if (ts.isPropertyAccessExpression(expr)) {
    return { methodName: expr.name.text, receiver: expr.expression };
  }
  if (
    ts.isElementAccessExpression(expr) &&
    expr.argumentExpression &&
    (ts.isStringLiteral(expr.argumentExpression) ||
      ts.isNoSubstitutionTemplateLiteral(expr.argumentExpression))
  ) {
    return {
      methodName: expr.argumentExpression.text,
      receiver: expr.expression,
    };
  }
  return null;
}

function isLoopOrIteratorNode(node) {
  if (
    ts.isForStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node)
  ) {
    return true;
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    (node.expression.name.text === "map" ||
      node.expression.name.text === "forEach" ||
      node.expression.name.text === "flatMap" ||
      node.expression.name.text === "reduce")
  ) {
    return true;
  }
  return false;
}

function collectServiceMutations(
  sourceFile,
  fnNode,
  localFunctions,
  selfObjName = null,
  selfMethodMap = null,
  callStack = new Set(),
  viaPath = [],
) {
  if (!fnNode || callStack.has(fnNode)) return [];

  const nextStack = new Set(callStack);
  nextStack.add(fnNode);

  const queryBuilderHelpers = collectQueryBuilderHelperNames(localFunctions);
  const fromBuilderVars = collectFromBuilderVars(fnNode, queryBuilderHelpers);
  const mutations = [];

  function recordMutation(entry, inLoop) {
    mutations.push(entry);
    if (inLoop) {
      mutations.push({
        ...entry,
        target: `${entry.target} (inside loop/iterator)`,
      });
    }
  }

  function walk(node, inLoop) {
    const nextInLoop = inLoop || isLoopOrIteratorNode(node);

    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      const member = getCallMethodName(expr);

      if (member) {
        const { methodName, receiver } = member;
        if (
          selfObjName &&
          selfMethodMap &&
          ((ts.isIdentifier(receiver) && receiver.text === selfObjName) ||
            receiver.kind === ts.SyntaxKind.ThisKeyword)
        ) {
          const selfTarget = selfMethodMap.get(methodName);
          if (selfTarget && !nextStack.has(selfTarget)) {
            const nested = collectServiceMutations(
              sourceFile,
              selfTarget,
              localFunctions,
              selfObjName,
              selfMethodMap,
              nextStack,
              [...viaPath, `${selfObjName}.${methodName}`],
            );
            for (const n of nested) recordMutation(n, inLoop);
            return;
          }
        }
        if (
          SUPABASE_MUTATION_METHODS.has(methodName) &&
          isSupabaseFromChain(receiver, fromBuilderVars, queryBuilderHelpers)
        ) {
          recordMutation(
            {
              target: `supabase.from(...).${methodName}`,
              line: getLine(sourceFile, node),
              ...(viaPath.length > 0 ? { via: [...viaPath] } : {}),
            },
            inLoop,
          );
          return;
        }
        if (methodName === "rpc") {
          recordMutation(
            {
              target: "supabase.rpc",
              line: getLine(sourceFile, node),
              ...(viaPath.length > 0 ? { via: [...viaPath] } : {}),
            },
            inLoop,
          );
          return;
        }
      } else if (ts.isIdentifier(expr)) {
        const helperName = expr.text;
        const helperFn = localFunctions.get(helperName);
        if (helperFn && !nextStack.has(helperFn)) {
          const nested = collectServiceMutations(
            sourceFile,
            helperFn,
            localFunctions,
            selfObjName,
            selfMethodMap,
            nextStack,
            [...viaPath, helperName],
          );
          for (const n of nested) recordMutation(n, inLoop);
        }
      }
    }

    ts.forEachChild(node, (child) => walk(child, nextInLoop));
  }

  walk(fnNode, false);
  return mutations;
}

/**
 * Determines whether a `<serviceObj>.<methodName>` call from a controller is a
 * mutating service or RPC call.
 *
 * @param {string} objName
 * @param {string} methodName
 * @param {Set<string>} analyzedServices
 * @param {Set<string>} mutatingServiceMethods
 * @returns {boolean}
 */
function isMutatingServiceCall(
  objName,
  methodName,
  analyzedServices,
  mutatingServiceMethods,
) {
  if (!objName.endsWith("Service")) {
    return false;
  }

  const fq = `${objName}.${methodName}`;
  if (analyzedServices.has(objName)) {
    return mutatingServiceMethods.has(fq);
  }

  // Fallback for synthetic controller-only fixtures where service files are omitted
  if (objName === "transactionsService") {
    return true;
  }
  return FALLBACK_MUTATING_METHOD_RE.test(methodName);
}

/**
 * Collects all mutating service/RPC calls (and any direct Supabase mutations)
 * reachable from a controller action across its local helper call graph.
 *
 * @param {ts.SourceFile} sourceFile
 * @param {ts.Node} fnNode
 * @param {Map<string, ts.Node>} localFunctions
 * @param {Set<string>} analyzedServices
 * @param {Set<string>} mutatingServiceMethods
 * @param {Set<ts.Node>} [callStack]
 * @param {string[]} [viaPath]
 * @returns {Array<{ target: string, line: number, via?: string[] }>}
 */
function collectServiceAliases(sourceFile) {
  const aliases = new Map();
  for (const stmt of sourceFile.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier) &&
      stmt.importClause?.namedBindings &&
      ts.isNamedImports(stmt.importClause.namedBindings)
    ) {
      for (const el of stmt.importClause.namedBindings.elements) {
        const imported = el.propertyName ? el.propertyName.text : el.name.text;
        const local = el.name.text;
        if (imported.endsWith("Service")) {
          aliases.set(local, imported);
        }
      }
    }
  }
  return aliases;
}

function collectControllerMutations(
  sourceFile,
  fnNode,
  localFunctions,
  analyzedServices,
  mutatingServiceMethods,
  callStack = new Set(),
  viaPath = [],
  serviceAliases = null,
) {
  if (!fnNode || callStack.has(fnNode)) return [];

  const nextStack = new Set(callStack);
  nextStack.add(fnNode);

  const aliases = serviceAliases ?? collectServiceAliases(sourceFile);
  const queryBuilderHelpers = collectQueryBuilderHelperNames(localFunctions);
  const fromBuilderVars = collectFromBuilderVars(fnNode, queryBuilderHelpers);
  const mutations = [];

  function recordMutation(entry, inLoop) {
    mutations.push(entry);
    if (inLoop) {
      mutations.push({
        ...entry,
        target: `${entry.target} (inside loop/iterator)`,
      });
    }
  }

  function walk(node, inLoop) {
    const nextInLoop = inLoop || isLoopOrIteratorNode(node);

    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      const member = getCallMethodName(expr);

      if (member) {
        const { methodName, receiver } = member;
        if (ts.isIdentifier(receiver)) {
          const objName = aliases.get(receiver.text) ?? receiver.text;
          if (
            isMutatingServiceCall(
              objName,
              methodName,
              analyzedServices,
              mutatingServiceMethods,
            )
          ) {
            recordMutation(
              {
                target: `${objName}.${methodName}`,
                line: getLine(sourceFile, node),
                ...(viaPath.length > 0 ? { via: [...viaPath] } : {}),
              },
              inLoop,
            );
            return;
          }
        }

        if (
          SUPABASE_MUTATION_METHODS.has(methodName) &&
          isSupabaseFromChain(receiver, fromBuilderVars, queryBuilderHelpers)
        ) {
          recordMutation(
            {
              target: `supabase.from(...).${methodName}`,
              line: getLine(sourceFile, node),
              ...(viaPath.length > 0 ? { via: [...viaPath] } : {}),
            },
            inLoop,
          );
          return;
        }

        if (methodName === "rpc") {
          recordMutation(
            {
              target: "supabase.rpc",
              line: getLine(sourceFile, node),
              ...(viaPath.length > 0 ? { via: [...viaPath] } : {}),
            },
            inLoop,
          );
          return;
        }
      } else if (ts.isIdentifier(expr)) {
        const helperName = expr.text;
        const helperFn = localFunctions.get(helperName);
        if (helperFn && !nextStack.has(helperFn)) {
          const nested = collectControllerMutations(
            sourceFile,
            helperFn,
            localFunctions,
            analyzedServices,
            mutatingServiceMethods,
            nextStack,
            [...viaPath, helperName],
            aliases,
          );
          for (const n of nested) recordMutation(n, inLoop);
        }
      }
    }

    ts.forEachChild(node, (child) => walk(child, nextInLoop));
  }

  walk(fnNode, false);
  return mutations;
}

function parseAllowlistData(rawObj, sourceLabel) {
  const violations = [];
  if (!rawObj || typeof rawObj !== "object" || Array.isArray(rawObj)) {
    return {
      maxTotalCount: 0,
      entries: [],
      entryMap: new Map(),
      violations: [
        {
          ruleId: "allowlist-invalid-schema",
          file: sourceLabel,
          line: 1,
          id: sourceLabel,
          message: `Allowlist "${sourceLabel}" must be a JSON object.`,
        },
      ],
    };
  }

  const maxTotalCount = rawObj.maxTotalCount;
  if (
    typeof maxTotalCount !== "number" ||
    !Number.isInteger(maxTotalCount) ||
    maxTotalCount < 0
  ) {
    violations.push({
      ruleId: "allowlist-invalid-schema",
      file: sourceLabel,
      line: 1,
      id: sourceLabel,
      message: `Allowlist "${sourceLabel}" must define non-negative integer "maxTotalCount".`,
    });
  }

  const rawEntries = Array.isArray(rawObj.entries) ? rawObj.entries : null;
  if (!rawEntries) {
    violations.push({
      ruleId: "allowlist-invalid-schema",
      file: sourceLabel,
      line: 1,
      id: sourceLabel,
      message: `Allowlist "${sourceLabel}" must define an "entries" array.`,
    });
  }

  const entries = [];
  const entryMap = new Map();

  for (const [idx, item] of (rawEntries || []).entries()) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      violations.push({
        ruleId: "allowlist-invalid-entry",
        file: sourceLabel,
        line: 1,
        id: `entry#${idx}`,
        message: `Allowlist entry #${idx} must be an object.`,
      });
      continue;
    }

    const id = typeof item.id === "string" ? item.id.trim() : "";
    const file =
      typeof item.file === "string" ? item.file.replace(/\\/g, "/").trim() : "";
    const layer = typeof item.layer === "string" ? item.layer.trim() : "";
    const mutationCount = item.mutationCount;
    const reason = typeof item.reason === "string" ? item.reason.trim() : "";

    if (!id) {
      violations.push({
        ruleId: "allowlist-invalid-entry",
        file: sourceLabel,
        line: 1,
        id: `entry#${idx}`,
        message: `Allowlist entry #${idx} is missing a valid "id".`,
      });
      continue;
    }

    if (!file) {
      violations.push({
        ruleId: "allowlist-invalid-entry",
        file: sourceLabel,
        line: 1,
        id,
        message: `Allowlist entry "${id}" is missing a valid "file" path.`,
      });
      continue;
    }

    if (!VALID_LAYERS.has(layer)) {
      violations.push({
        ruleId: "allowlist-invalid-entry",
        file: sourceLabel,
        line: 1,
        id,
        message: `Allowlist entry "${id}" has invalid layer "${layer}" (expected "service" or "controller").`,
      });
      continue;
    }

    if (
      typeof mutationCount !== "number" ||
      !Number.isInteger(mutationCount) ||
      mutationCount < 2
    ) {
      violations.push({
        ruleId: "allowlist-invalid-entry",
        file: sourceLabel,
        line: 1,
        id,
        message: `Allowlist entry "${id}" must have integer mutationCount >= 2.`,
      });
      continue;
    }

    if (!reason) {
      violations.push({
        ruleId: "allowlist-invalid-entry",
        file: sourceLabel,
        line: 1,
        id,
        message: `Allowlist entry "${id}" must include a non-empty "reason".`,
      });
      continue;
    }

    if (entryMap.has(id)) {
      violations.push({
        ruleId: "allowlist-duplicate-entry",
        file: sourceLabel,
        line: 1,
        id,
        message: `Duplicate allowlist entry for "${id}".`,
      });
      continue;
    }

    const normalized = { id, file, layer, mutationCount, reason };
    entries.push(normalized);
    entryMap.set(id, normalized);
  }

  if (
    typeof maxTotalCount === "number" &&
    Number.isInteger(maxTotalCount) &&
    maxTotalCount >= 0 &&
    entries.length > maxTotalCount
  ) {
    violations.push({
      ruleId: "allowlist-total-exceeded",
      file: sourceLabel,
      line: 1,
      id: sourceLabel,
      message: `Allowlist entries count (${entries.length}) exceeds maxTotalCount (${maxTotalCount}).`,
    });
  }

  return {
    maxTotalCount:
      typeof maxTotalCount === "number" && Number.isInteger(maxTotalCount)
        ? maxTotalCount
        : 0,
    entries,
    entryMap,
    violations,
  };
}

function loadAllowlistFile(filePath, required, rootDir) {
  const relLabel = toPosixRel(rootDir, filePath);
  if (!fs.existsSync(filePath)) {
    if (required) {
      return {
        maxTotalCount: 0,
        entries: [],
        entryMap: new Map(),
        violations: [
          {
            ruleId: "allowlist-missing",
            file: relLabel,
            line: 1,
            id: relLabel,
            message: `Required allowlist file not found: ${filePath}`,
          },
        ],
      };
    }
    return parseAllowlistData(
      { schemaVersion: 1, maxTotalCount: 0, entries: [] },
      relLabel,
    );
  }

  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parseAllowlistData(raw, relLabel);
  } catch (err) {
    return {
      maxTotalCount: 0,
      entries: [],
      entryMap: new Map(),
      violations: [
        {
          ruleId: "allowlist-parse-error",
          file: relLabel,
          line: 1,
          id: relLabel,
          message: `Failed to parse allowlist JSON "${relLabel}": ${err instanceof Error ? err.message : String(err)}`,
        },
      ],
    };
  }
}

/**
 * Audits all services (`src/services/*.service.ts`) and controllers
 * (`src/controllers/*.controller.ts`) for non-atomic multi-mutation call graphs
 * against a shrink-only allowlist.
 *
 * @param {string} [rootDir]
 * @param {{ allowlistPath?: string, baselineAllowlistPath?: string }} [options]
 */
export function auditLedgerAtomicity(rootDir = process.cwd(), options = {}) {
  const root = path.resolve(rootDir);
  const explicitAllowlist = Boolean(options.allowlistPath);
  const allowlistPath = options.allowlistPath
    ? path.resolve(root, options.allowlistPath)
    : path.join(root, DEFAULT_ALLOWLIST_REL);

  const allowlist = loadAllowlistFile(allowlistPath, explicitAllowlist, root);
  const violations = [...allowlist.violations];
  const allowlistRel = toPosixRel(root, allowlistPath);

  if (options.baselineAllowlistPath) {
    const baselinePath = path.resolve(root, options.baselineAllowlistPath);
    const baseline = loadAllowlistFile(baselinePath, true, root);
    violations.push(...baseline.violations);

    if (baseline.violations.length === 0 && allowlist.violations.length === 0) {
      if (allowlist.maxTotalCount > baseline.maxTotalCount) {
        violations.push({
          ruleId: "allowlist-shrink-only-violation",
          file: allowlistRel,
          line: 1,
          id: allowlistRel,
          message: `Shrink-only violation: allowlist maxTotalCount increased from ${baseline.maxTotalCount} to ${allowlist.maxTotalCount}.`,
        });
      }

      if (allowlist.entries.length > baseline.entries.length) {
        violations.push({
          ruleId: "allowlist-shrink-only-violation",
          file: allowlistRel,
          line: 1,
          id: allowlistRel,
          message: `Shrink-only violation: allowlist entry count increased from ${baseline.entries.length} to ${allowlist.entries.length}.`,
        });
      }

      for (const entry of allowlist.entries) {
        const baseEntry = baseline.entryMap.get(entry.id);
        if (!baseEntry) {
          violations.push({
            ruleId: "allowlist-new-entry-forbidden",
            file: allowlistRel,
            line: 1,
            id: entry.id,
            message: `Shrink-only violation: adding new allowlist entry "${entry.id}" is forbidden.`,
          });
        } else if (entry.mutationCount > baseEntry.mutationCount) {
          violations.push({
            ruleId: "allowlist-count-increased",
            file: allowlistRel,
            line: 1,
            id: entry.id,
            message: `Shrink-only violation: allowlist mutationCount for "${entry.id}" increased from ${baseEntry.mutationCount} to ${entry.mutationCount}.`,
          });
        }
      }
    }
  }

  const servicesDir = path.join(root, "src", "services");
  const controllersDir = path.join(root, "src", "controllers");

  const analyzedServices = new Set();
  const mutatingServiceMethods = new Set();
  const findings = [];
  let serviceFilesScanned = 0;
  let controllerFilesScanned = 0;

  const collectServiceTsRecursive = (dir, out = []) => {
    if (!fs.existsSync(dir)) return out;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name.startsWith(".") || ent.name === "node_modules") continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) collectServiceTsRecursive(full, out);
      else if (ent.isFile() && ent.name.endsWith(".service.ts")) out.push(full);
    }
    return out.sort();
  };

  if (fs.existsSync(servicesDir)) {
    const serviceFiles = collectServiceTsRecursive(servicesDir);
    serviceFilesScanned = serviceFiles.length;

    for (const absPath of serviceFiles) {
      const fileName = path.basename(absPath);
      const relPath = path.relative(root, absPath).split(path.sep).join("/");
      const slug = fileName.slice(0, -".service.ts".length);
      const defaultObjName = `${kebabToCamel(slug)}Service`;

      const content = fs.readFileSync(absPath, "utf8");
      const sourceFile = ts.createSourceFile(
        absPath,
        content,
        ts.ScriptTarget.Latest,
        true,
      );

      const localFunctions = collectLocalFunctions(sourceFile);
      const methods = collectExportedMethods(
        sourceFile,
        localFunctions,
        "Service",
        defaultObjName,
      );

      // Fail closed per exported *Service declaration if it yields 0 analyzable methods (never poison analyzedServices)
      const extractedObjNames = new Set(methods.map((m) => m.objName));
      for (const stmt of sourceFile.statements) {
        if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (
              ts.isIdentifier(decl.name) &&
              decl.name.text.endsWith("Service")
            ) {
              const svcName = decl.name.text;
              if (!extractedObjNames.has(svcName)) {
                violations.push({
                  ruleId: "service-export-unanalyzable",
                  id: `${svcName}.*`,
                  file: relPath,
                  line: getLine(sourceFile, decl),
                  message: `Exported service container "${svcName}" in "${relPath}" yielded 0 analyzable methods; export a plain object literal, class, or named functions.`,
                });
              }
            }
          }
        }
      }
      if (methods.length > 0) {
        analyzedServices.add(defaultObjName);
      }

      const methodMap = new Map(methods.map((m) => [m.methodName, m.node]));

      for (const m of methods) {
        analyzedServices.add(m.objName);
        const mutations = collectServiceMutations(
          sourceFile,
          m.node,
          localFunctions,
          m.objName,
          methodMap,
        );
        if (mutations.length > 0) {
          mutatingServiceMethods.add(m.id);
        }
        if (mutations.length > 1) {
          findings.push({
            id: m.id,
            file: relPath,
            line: getLine(sourceFile, m.node),
            layer: "service",
            method: m.methodName,
            mutationCount: mutations.length,
            mutations,
          });
        }
      }
    }
  }

  // Audit any src/lib/** file that directly calls .from() or .rpc() (closes src/lib/security/ shadow-service bypass)
  const libDir = path.join(root, "src", "lib");
  if (fs.existsSync(libDir)) {
    const libFiles = [];
    const walkLib = (d) => {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, ent.name);
        if (ent.isDirectory()) walkLib(full);
        else if (
          ent.isFile() &&
          ent.name.endsWith(".ts") &&
          !ent.name.endsWith(".d.ts")
        )
          libFiles.push(full);
      }
    };
    walkLib(libDir);
    for (const absPath of libFiles.sort()) {
      const content = fs.readFileSync(absPath, "utf8");
      if (!/\.(?:from|rpc)\s*\(/.test(content)) continue;
      const relPath = toPosixRel(root, absPath);
      const slug = path.basename(absPath, ".ts");
      const defaultObjName = `${kebabToCamel(slug)}Lib`;
      const sourceFile = ts.createSourceFile(
        absPath,
        content,
        ts.ScriptTarget.Latest,
        true,
      );
      const localFunctions = collectLocalFunctions(sourceFile);
      const methods = collectExportedMethods(
        sourceFile,
        localFunctions,
        "Service",
        defaultObjName,
      );
      // Also inspect exported functions even if not suffixed with Service
      const methodMap = new Map(methods.map((m) => [m.methodName, m.node]));
      for (const m of methods) {
        const mutations = collectServiceMutations(
          sourceFile,
          m.node,
          localFunctions,
          m.objName,
          methodMap,
        );
        if (mutations.length > 1) {
          findings.push({
            id: m.id,
            file: relPath,
            line: getLine(sourceFile, m.node),
            layer: "service",
            method: m.methodName,
            mutationCount: mutations.length,
            mutations,
          });
        }
      }
    }
  }

  if (fs.existsSync(controllersDir)) {
    const controllerFiles = fs
      .readdirSync(controllersDir)
      .filter((f) => f.endsWith(".controller.ts"))
      .sort();
    controllerFilesScanned = controllerFiles.length;

    for (const fileName of controllerFiles) {
      const absPath = path.join(controllersDir, fileName);
      const relPath = `src/controllers/${fileName}`;
      const slug = fileName.slice(0, -".controller.ts".length);
      const defaultObjName = `${kebabToCamel(slug)}Controller`;

      const content = fs.readFileSync(absPath, "utf8");
      const sourceFile = ts.createSourceFile(
        absPath,
        content,
        ts.ScriptTarget.Latest,
        true,
      );

      const localFunctions = collectLocalFunctions(sourceFile);
      const methods = collectExportedMethods(
        sourceFile,
        localFunctions,
        "Controller",
        defaultObjName,
      );

      for (const m of methods) {
        const mutations = collectControllerMutations(
          sourceFile,
          m.node,
          localFunctions,
          analyzedServices,
          mutatingServiceMethods,
        );
        if (mutations.length > 1) {
          findings.push({
            id: m.id,
            file: relPath,
            line: getLine(sourceFile, m.node),
            layer: "controller",
            method: m.methodName,
            mutationCount: mutations.length,
            mutations,
          });
        }
      }
    }
  }

  const findingsById = new Map();
  let baselinedCount = 0;

  for (const finding of findings) {
    findingsById.set(finding.id, finding);
    const entry = allowlist.entryMap.get(finding.id);

    if (!entry) {
      const ruleId =
        finding.layer === "service"
          ? "service-multi-mutation"
          : "controller-multi-mutation";
      const targets = finding.mutations
        .map((m) => `${m.target}@L${m.line}`)
        .join(", ");
      violations.push({
        ruleId,
        file: finding.file,
        line: finding.line,
        id: finding.id,
        mutationCount: finding.mutationCount,
        message: `Non-atomic multi-mutation ${finding.layer} method "${finding.id}" executes ${finding.mutationCount} DB mutations (${targets}); consolidate into a single atomic Postgres RPC.`,
      });
      continue;
    }

    if (entry.file !== finding.file || entry.layer !== finding.layer) {
      violations.push({
        ruleId: "allowlist-entry-mismatch",
        file: finding.file,
        line: finding.line,
        id: finding.id,
        message: `Allowlist entry "${finding.id}" expects ${entry.layer} in "${entry.file}", but found ${finding.layer} in "${finding.file}".`,
      });
      continue;
    }

    if (finding.mutationCount > entry.mutationCount) {
      const targets = finding.mutations
        .map((m) => `${m.target}@L${m.line}`)
        .join(", ");
      violations.push({
        ruleId: "allowlist-mutation-count-exceeded",
        file: finding.file,
        line: finding.line,
        id: finding.id,
        mutationCount: finding.mutationCount,
        message: `Allowlisted ${finding.layer} method "${finding.id}" grew from ${entry.mutationCount} to ${finding.mutationCount} DB mutations (${targets}).`,
      });
      continue;
    }

    baselinedCount += 1;
  }

  if (findings.length > allowlist.maxTotalCount) {
    violations.push({
      ruleId: "allowlist-total-exceeded",
      file: allowlistRel,
      line: 1,
      id: allowlistRel,
      message: `Total multi-mutation flows (${findings.length}) exceeds allowlist maxTotalCount (${allowlist.maxTotalCount}).`,
    });
  }

  const staleAllowlistEntries = [];
  for (const entry of allowlist.entries) {
    const actual = findingsById.get(entry.id);
    if (!actual) {
      staleAllowlistEntries.push({
        id: entry.id,
        file: entry.file,
        allowlistedCount: entry.mutationCount,
        actualCount: 0,
      });
    } else if (actual.mutationCount < entry.mutationCount) {
      staleAllowlistEntries.push({
        id: entry.id,
        file: entry.file,
        allowlistedCount: entry.mutationCount,
        actualCount: actual.mutationCount,
      });
    }
  }

  return {
    ok: violations.length === 0,
    rootDir: root,
    summary: {
      serviceFilesScanned,
      controllerFilesScanned,
      mutatingServiceMethods: mutatingServiceMethods.size,
      totalFindings: findings.length,
      baselinedFindings: baselinedCount,
      maxTotalCount: allowlist.maxTotalCount,
      allowlistEntries: allowlist.entries.length,
      staleAllowlistEntries: staleAllowlistEntries.length,
      errors: violations.length,
    },
    findings,
    violations,
    staleAllowlistEntries,
  };
}

function parseCliArgs(argv) {
  const args = {
    root: process.cwd(),
    allowlist: undefined,
    baselineAllowlist: undefined,
    json: false,
    verbose: false,
  };

  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg.startsWith("--root=")) {
      args.root = path.resolve(arg.slice("--root=".length));
    } else if (arg.startsWith("--allowlist=")) {
      args.allowlist = arg.slice("--allowlist=".length);
    } else if (arg.startsWith("--baseline-allowlist=")) {
      args.baselineAllowlist = arg.slice("--baseline-allowlist=".length);
    }
  }

  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const report = auditLedgerAtomicity(args.root, {
    allowlistPath: args.allowlist,
    baselineAllowlistPath: args.baselineAllowlist,
  });

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const s = report.summary;
    const status = report.ok ? "PASS" : "FAIL";
    console.log(
      `[tier1:ledger-atomicity] ${status} — scanned ${s.serviceFilesScanned} service(s) and ${s.controllerFilesScanned} controller(s): ${s.totalFindings} multi-mutation flow(s) (${s.baselinedFindings} baselined, ceiling ${s.maxTotalCount}), ${s.errors} error(s).`,
    );
    const limit = args.verbose ? Infinity : 20;
    for (const v of report.violations.slice(0, limit)) {
      console.log(`  [${v.ruleId}] ${v.file}:${v.line} (${v.id})`);
      console.log(`    ${v.message}`);
    }
    if (report.violations.length > limit) {
      console.log(
        `  ... and ${report.violations.length - limit} more (run with --verbose to list all)`,
      );
    }
    for (const stale of report.staleAllowlistEntries) {
      console.log(
        `  [INFO] Allowlist entry "${stale.id}" can be shrunk from ${stale.allowlistedCount} to ${stale.actualCount}.`,
      );
    }
  }

  process.exit(report.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
