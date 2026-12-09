#!/usr/bin/env node
/**
 * verifications/tier1/api/verify-controller-auth-guards.mjs
 *
 * Deterministic Tier 1 AST security guard for `src/controllers/*.controller.ts`.
 * Enforces that every controller endpoint explicitly authenticates the caller
 * and enforces group-membership / ownership guards at the controller boundary
 * instead of relying solely on downstream RLS or RPC checks.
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

const PUBLIC_OR_CRON_METHODS = new Set([
  "auth.controller.ts:sendMagicLink",
  "auth.controller.ts:initiateGoogleOAuth",
  "auth.controller.ts:handleCallback",
  "auth.controller.ts:signOut",
  "auth.controller.ts:handlePasskeyProxy",
  "auth.controller.ts:devDemoLogin",
  "health.controller.ts:get",
  "health.controller.ts:getReady",
  "group-invites.controller.ts:preview",
  "groups.controller.ts:create",
]);

const GROUP_GUARD_ALLOWLIST = new Set([
  "groups.controller.ts:list",
  "groups.controller.ts:create",
  "group-invites.controller.ts:preview",
  "group-invites.controller.ts:accept",
  "report-outbox.controller.ts:runCron",
]);

const ADMIN_USER_TARGET_ALLOWLIST = new Set([
  "group-members.controller.ts:add",
  "group-members.controller.ts:updateRole",
  "group-members.controller.ts:remove",
]);

const USER_OWNED_RESOURCE_ALLOWLIST = new Set([
  "reminders.controller.ts:update",
  "reminders.controller.ts:remove",
  "settlement-handles.controller.ts:update",
  "settlement-handles.controller.ts:remove",
  "settlement-handles.controller.ts:setDefault",
]);

const GROUP_SCOPED_SERVICES = new Set([
  "auditLogsService",
  "billingCyclesService",
  "expenseAdjustmentsService",
  "expenseReportsService",
  "expenseRevisionsService",
  "expensesService",
  "groupBalancesService",
  "groupCycleSummariesService",
  "groupDebtsService",
  "groupInvitesService",
  "groupMembersService",
  "groupSettingsService",
  "groupsService",
  "settlementsService",
]);

const GROUP_CHILD_ID_FIELDS = new Set([
  "expenseId",
  "settlementId",
  "auditLogId",
  "cycleId",
  "inviteId",
  "adjustmentId",
]);

function walkAst(node, visitor) {
  visitor(node);
  ts.forEachChild(node, (child) => walkAst(child, visitor));
}

function getLine(sourceFile, node) {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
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
        !ts.isIdentifier(decl.name) ||
        !decl.name.text.endsWith("Controller") ||
        !decl.initializer ||
        !ts.isObjectLiteralExpression(decl.initializer)
      ) {
        continue;
      }

      for (const prop of decl.initializer.properties) {
        if (ts.isShorthandPropertyAssignment(prop)) {
          const fnNode = localFunctions.get(prop.name.text);
          if (fnNode) {
            methods.push({ exportName: prop.name.text, node: fnNode });
          }
        } else if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
          if (ts.isIdentifier(prop.initializer)) {
            const fnNode = localFunctions.get(prop.initializer.text);
            if (fnNode) {
              methods.push({ exportName: prop.name.text, node: fnNode });
            }
          } else if (
            ts.isArrowFunction(prop.initializer) ||
            ts.isFunctionExpression(prop.initializer)
          ) {
            methods.push({ exportName: prop.name.text, node: prop.initializer });
          }
        } else if (ts.isMethodDeclaration(prop) && ts.isIdentifier(prop.name)) {
          methods.push({ exportName: prop.name.text, node: prop });
        }
      }
    }
  }

  return methods;
}

function analyzeFunctionTree(fnNode, localFunctions, visited = new Set()) {
  const summary = {
    hasSessionAuth: false,
    hasCronSecretCheck: false,
    hasGroupGuard: false,
    hasGroupIdInInput: false,
    hasUserIdInInput: false,
    hasChildIdInInput: false,
    callsGroupService: false,
    comparesUserIdToSession: false,
  };

  if (!fnNode || visited.has(fnNode)) {
    return summary;
  }
  visited.add(fnNode);

  walkAst(fnNode, (node) => {
    if (ts.isCallExpression(node)) {
      const expr = node.expression;

      if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
        const objName = expr.expression.text;
        const propName = expr.name.text;

        if (
          objName === "sessionService" &&
          (propName === "getUserId" || propName === "getOptionalUserId")
        ) {
          summary.hasSessionAuth = true;
        }

        if (
          objName === "groupMembersService" &&
          (propName === "getByGroupAndUser" || propName === "listByUser")
        ) {
          summary.hasGroupGuard = true;
        }

        if (GROUP_SCOPED_SERVICES.has(objName)) {
          summary.callsGroupService = true;
        }
      }

      if (ts.isIdentifier(expr)) {
        const fnName = expr.text;

        if (fnName === "safeCompareSecret") {
          summary.hasCronSecretCheck = true;
        }

        if (
          fnName === "assertActiveGroupMember" ||
          fnName === "assertActiveGroupAdmin"
        ) {
          summary.hasGroupGuard = true;
        }

        if (fnName === "parseInput" && node.arguments.length > 0) {
          let schemaArg = node.arguments[0];
          // Unwrap chained calls like z.object({...}).optional().default({}) or .refine(...)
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
                if (GROUP_CHILD_ID_FIELDS.has(key)) {
                  summary.hasChildIdInInput = true;
                }
              }
            }
          }
        }

        const helperFn = localFunctions.get(fnName);
        if (helperFn && !visited.has(helperFn)) {
          const nested = analyzeFunctionTree(helperFn, localFunctions, visited);
          summary.hasSessionAuth ||= nested.hasSessionAuth;
          summary.hasCronSecretCheck ||= nested.hasCronSecretCheck;
          summary.hasGroupGuard ||= nested.hasGroupGuard;
          summary.hasGroupIdInInput ||= nested.hasGroupIdInInput;
          summary.hasUserIdInInput ||= nested.hasUserIdInInput;
          summary.hasChildIdInInput ||= nested.hasChildIdInInput;
          summary.callsGroupService ||= nested.callsGroupService;
          summary.comparesUserIdToSession ||= nested.comparesUserIdToSession;
        }
      }
    }

    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
    ) {
      const text = node.getText();
      if (/\buserId\b/.test(text) && /\b(currentUserId|sessionUserId)\b/.test(text)) {
        summary.comparesUserIdToSession = true;
      }
    }
  });

  return summary;
}

export function auditControllerAuthGuards(rootDir) {
  const controllersDir = path.join(rootDir, "src", "controllers");
  if (!fs.existsSync(controllersDir)) {
    return { ok: true, filesScanned: 0, violations: [] };
  }

  const files = fs
    .readdirSync(controllersDir)
    .filter((f) => f.endsWith(".controller.ts"))
    .sort();

  const violations = [];

  for (const fileName of files) {
    const absPath = path.join(controllersDir, fileName);
    const relPath = `src/controllers/${fileName}`;
    const content = fs.readFileSync(absPath, "utf8");
    const sourceFile = ts.createSourceFile(
      absPath,
      content,
      ts.ScriptTarget.Latest,
      true,
    );

    const localFunctions = collectLocalFunctions(sourceFile);
    const methods = collectExportedControllerMethods(sourceFile, localFunctions);

    for (const { exportName, node } of methods) {
      const methodKey = `${fileName}:${exportName}`;
      const line = getLine(sourceFile, node);
      const summary = analyzeFunctionTree(node, localFunctions);

      if (
        !PUBLIC_OR_CRON_METHODS.has(methodKey) &&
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

      if (
        !GROUP_GUARD_ALLOWLIST.has(methodKey) &&
        (summary.hasGroupIdInInput || summary.callsGroupService) &&
        !summary.hasGroupGuard
      ) {
        violations.push({
          ruleId: "controller-group-guard-required",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" accesses group-scoped data without an explicit controller-level membership/admin guard (assertActiveGroupMember, assertActiveGroupAdmin, or groupMembersService.getByGroupAndUser).`,
        });
      }

      if (
        summary.hasUserIdInInput &&
        !ADMIN_USER_TARGET_ALLOWLIST.has(methodKey) &&
        !summary.comparesUserIdToSession
      ) {
        violations.push({
          ruleId: "controller-userid-input-guard",
          file: relPath,
          line,
          method: exportName,
          message: `Controller method "${exportName}" accepts an arbitrary "userId" input without comparing it to the authenticated session user.`,
        });
      }

      if (
        summary.hasChildIdInInput &&
        !summary.hasGroupIdInInput &&
        !USER_OWNED_RESOURCE_ALLOWLIST.has(methodKey) &&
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
  };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg.startsWith("--root=")) {
      args.root = path.resolve(arg.slice("--root=".length));
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = auditControllerAuthGuards(args.root);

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
