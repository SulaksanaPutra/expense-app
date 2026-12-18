#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-error-contracts.mjs
 *
 * Deterministic Tier 1 AST guard enforcing the 3-layer error contract:
 *  1. Services (`src/services/**`) and Controllers (`src/controllers/**`) must NEVER write
 *     error text directly (in error constructors, constants/maps, URL search params,
 *     invalid/error payloads, or Zod validation messages).
 *  2. Custom error classes and internal APP error text live strictly in the error lib
 *     (`src/lib/errors/index.ts`), which defines transport-agnostic APP errors only (never HTTP
 *     status codes or client response contracts).
 *  3. Errors consumed by the client must be mapped and written strictly in the HTTP
 *     middleware / error mapper layer (`src/lib/errors/http.ts` wired via `app.onError`
 *     in `src/app/api/[[...route]]/route.ts`), never by forwarding APP `err.message`
 *     or `err.stack` directly to clients.
 *
 * Exports:
 *   - auditErrorContracts(rootDir, options)
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-error-contracts.mjs [--root=.] [--json] [--verbose] [--rule=<ruleId>] [--path=<prefix1,prefix2>]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([".ts", ".tsx"]);

const HTTP_STATUS_CODES = new Set([
  400, 401, 403, 404, 409, 422, 429, 500, 503,
]);

const ERROR_TEXT_PROPERTY_NAMES = new Set([
  "message",
  "error",
  "errorMessage",
  "errorText",
  "text",
  "reason",
  "cause",
  "detail",
  "description",
]);

const URL_ERROR_PARAM_NAMES = new Set([
  "error",
  "error_description",
  "errorMessage",
  "error_message",
  "err",
]);

const ERROR_STATUS_LITERALS = new Set([
  "invalid",
  "error",
  "failed",
  "failure",
]);

const ERROR_VAR_NAME_RE =
  /(?:^|_)(?:ERR|ERROR)_(?:MSG|MESSAGE|MESSAGES|TEXT|TEXTS|MAP)(?:$|_)|(?:Error|Err)(?:Message|Messages|Text|Texts|Copy|Label|Labels|Map)$|^(?:SAFE|GENERIC|DEFAULT|FALLBACK|AUTH|OAUTH|API|CLIENT|USER)_[A-Z0-9_]*ERROR[A-Z0-9_]*$/;

const ERROR_HELPER_FN_RE =
  /^(?:invalid|fail|failure|reject|deny|buildError|makeError|createError|toError|formatError|errorResponse|errorPayload|errorResult)$/i;

const ZOD_ERROR_MESSAGE_METHODS = new Set([
  "min",
  "max",
  "length",
  "email",
  "url",
  "uuid",
  "regex",
  "refine",
  "superRefine",
  "nonempty",
  "int",
  "positive",
  "nonnegative",
  "negative",
  "nonpositive",
  "finite",
  "safe",
  "gt",
  "gte",
  "lt",
  "lte",
  "startsWith",
  "endsWith",
  "includes",
  "datetime",
  "ip",
  "cidr",
  "string",
  "number",
  "boolean",
  "enum",
  "object",
  "array",
  "record",
  "union",
  "literal",
  "date",
]);

const ZOD_OBJECT_MESSAGE_KEYS = new Set([
  "message",
  "error",
  "required_error",
  "invalid_type_error",
]);

const SCREAMING_CODE_RE = /^[A-Z][A-Z0-9_]*$/;

const FORBIDDEN_ERROR_LIB_IMPORTS = new Set([
  "hono",
  "next/server",
  "next/navigation",
]);

function walkTsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".next" ||
      entry.name === "out" ||
      entry.name === "build" ||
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

function parseSourceFile(fullPath) {
  const text = fs.readFileSync(fullPath, "utf8");
  const scriptKind = fullPath.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.TS;
  return ts.createSourceFile(
    fullPath,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );
}

function getPropNameText(propName) {
  if (!propName) return null;
  if (
    ts.isIdentifier(propName) ||
    ts.isStringLiteral(propName) ||
    ts.isNumericLiteral(propName)
  ) {
    return propName.text;
  }
  return null;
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

/**
 * Returns true if `text` looks like human-readable prose/error text rather than a
 * machine-readable SCREAMING_SNAKE_CASE code token.
 */
function isProseText(text) {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (SCREAMING_CODE_RE.test(trimmed)) return false;
  return (
    /\s/.test(trimmed) || /[.!?:;,]/.test(trimmed) || /[a-z]{3,}/.test(trimmed)
  );
}

/**
 * Checks whether an expression is or directly evaluates from an inline string/template
 * literal (including string concatenation with `+`).
 */
function extractInlineStringInfo(expr) {
  const node = unwrapExpr(expr);
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return { node, text: node.text, isTemplate: false };
  }
  if (ts.isTemplateExpression(node)) {
    return { node, text: node.getText(), isTemplate: true };
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const left = extractInlineStringInfo(node.left);
    if (left) return left;
    const right = extractInlineStringInfo(node.right);
    if (right) return right;
  }
  return null;
}

function isProseExpression(expr) {
  const info = extractInlineStringInfo(expr);
  if (!info) return false;
  if (info.isTemplate) {
    // Allow machine-token templates with no whitespace and uppercase/underscore prefix (e.g. `ERR_${code}`)
    if (/^[A-Z0-9_.:/-]*$/.test(info.text)) return false;
    return true;
  }
  return isProseText(info.text);
}

function isZodChain(expr) {
  let cur = unwrapExpr(expr);
  while (cur) {
    if (ts.isIdentifier(cur)) {
      return cur.text === "z";
    }
    if (ts.isPropertyAccessExpression(cur)) {
      cur = unwrapExpr(cur.expression);
      continue;
    }
    if (ts.isCallExpression(cur)) {
      cur = unwrapExpr(cur.expression);
      continue;
    }
    return false;
  }
  return false;
}

function collectErrorLibImports(sf) {
  const importedFromErrorLib = new Set();
  const importedFromHttpMapper = [];

  for (const stmt of sf.statements) {
    if (
      !ts.isImportDeclaration(stmt) ||
      !ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      continue;
    }
    const spec = stmt.moduleSpecifier.text;
    if (spec === "@/lib/errors") {
      const clause = stmt.importClause;
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          importedFromErrorLib.add(el.name.text);
        }
      }
    } else if (
      spec === "@/lib/errors/http" ||
      /^@\/lib\/errors\/.*(?:http|mapper)/.test(spec)
    ) {
      importedFromHttpMapper.push({ spec, node: stmt });
    }
  }

  return { importedFromErrorLib, importedFromHttpMapper };
}

function collectLocalProseVars(sf) {
  const proseVars = new Set();
  const proseMaps = new Set();

  function visit(node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      const name = node.name.text;
      const init = unwrapExpr(node.initializer);
      if (!init) return;

      if (isProseExpression(init)) {
        proseVars.add(name);
      } else if (ts.isObjectLiteralExpression(init)) {
        const hasProseProp = init.properties.some(
          (p) => ts.isPropertyAssignment(p) && isProseExpression(p.initializer),
        );
        if (hasProseProp) {
          proseMaps.add(name);
        }
      } else if (
        ts.isNewExpression(init) &&
        ts.isIdentifier(init.expression) &&
        init.expression.text === "Map" &&
        init.arguments?.[0]
      ) {
        const arg0 = unwrapExpr(init.arguments[0]);
        if (arg0 && ts.isArrayLiteralExpression(arg0)) {
          const hasProseEntry = arg0.elements.some((el) => {
            const pair = unwrapExpr(el);
            return (
              pair &&
              ts.isArrayLiteralExpression(pair) &&
              pair.elements[1] &&
              isProseExpression(pair.elements[1])
            );
          });
          if (hasProseEntry) {
            proseMaps.add(name);
          }
        }
      } else if (exprReferencesProse(init, proseVars, proseMaps)) {
        proseVars.add(name);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return { proseVars, proseMaps };
}

function exprReferencesProse(expr, proseVars, proseMaps) {
  const node = unwrapExpr(expr);
  if (!node) return false;
  if (isProseExpression(node)) return true;
  if (ts.isIdentifier(node)) {
    return proseVars.has(node.text);
  }
  if (
    ts.isElementAccessExpression(node) ||
    ts.isPropertyAccessExpression(node)
  ) {
    const base = unwrapExpr(node.expression);
    if (base && ts.isIdentifier(base) && proseMaps.has(base.text)) {
      return true;
    }
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "get"
  ) {
    const base = unwrapExpr(node.expression.expression);
    if (base && ts.isIdentifier(base) && proseMaps.has(base.text)) {
      return true;
    }
  }
  if (ts.isConditionalExpression(node)) {
    return (
      exprReferencesProse(node.whenTrue, proseVars, proseMaps) ||
      exprReferencesProse(node.whenFalse, proseVars, proseMaps)
    );
  }
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      node.operatorToken.kind === ts.SyntaxKind.PlusToken)
  ) {
    return (
      exprReferencesProse(node.left, proseVars, proseMaps) ||
      exprReferencesProse(node.right, proseVars, proseMaps)
    );
  }
  return false;
}

function checkServiceOrControllerFile(sf, rel, add) {
  const { importedFromErrorLib, importedFromHttpMapper } =
    collectErrorLibImports(sf);
  const { proseVars, proseMaps } = collectLocalProseVars(sf);
  const isErrorProseExpr = (expr) =>
    exprReferencesProse(expr, proseVars, proseMaps);

  for (const imp of importedFromHttpMapper) {
    add(
      "error-definition-only-in-error-lib",
      rel,
      getLine(sf, imp.node),
      `Services and controllers must not import middleware HTTP error mapper "${imp.spec}"; client error mapping belongs strictly in HTTP middleware.`,
    );
  }

  const reportedNodes = new WeakSet();
  const reportOnce = (ruleId, node, message) => {
    if (reportedNodes.has(node)) return;
    reportedNodes.add(node);
    add(ruleId, rel, getLine(sf, node), message);
  };

  function visit(node, inCatchBlock = false) {
    // 1. Custom error class definitions belong strictly in src/lib/errors/index.ts
    if (
      ts.isClassDeclaration(node) &&
      node.name &&
      node.name.text.endsWith("Error")
    ) {
      reportOnce(
        "error-definition-only-in-error-lib",
        node,
        `Custom error class "${node.name.text}" must be defined in src/lib/errors/index.ts, not in ${rel}.`,
      );
    }

    // 2. Throwing raw string/template literals or local prose error variables
    if (ts.isThrowStatement(node) && node.expression) {
      if (
        extractInlineStringInfo(node.expression) ||
        isErrorProseExpr(node.expression)
      ) {
        reportOnce(
          "no-error-text-in-service-or-controller",
          node.expression,
          `Throwing inline error text directly in ${rel} is forbidden; throw a canonical app error from @/lib/errors.`,
        );
      }
    }

    // 2b. `Object.create(Error.prototype)` evasion
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "Object" &&
      node.expression.name.text === "create" &&
      node.arguments.length >= 1 &&
      /Error\.prototype/.test(node.arguments[0].getText(sf))
    ) {
      reportOnce(
        "no-error-text-in-service-or-controller",
        node,
        `Constructing errors via "Object.create(Error.prototype)" is forbidden in ${rel}; throw a canonical app error from @/lib/errors.`,
      );
    }

    // 2c. HTTP status codes in controllers/services (canonical owner per SCN-181)
    if (ts.isNumericLiteral(node) && HTTP_STATUS_CODES.has(Number(node.text))) {
      const parent = node.parent;
      const isStatusProp =
        (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) &&
        parent.initializer === node &&
        ["status", "statusCode", "httpStatus"].includes(
          parent.name.getText(sf),
        );
      const isStatusAssign =
        ts.isBinaryExpression(parent) &&
        parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        parent.right === node &&
        ts.isPropertyAccessExpression(parent.left) &&
        ["status", "statusCode", "httpStatus"].includes(parent.left.name.text);
      const isErrorOrResponseCtorArg =
        (ts.isNewExpression(parent) || ts.isCallExpression(parent)) &&
        Boolean(parent.arguments?.includes(node)) &&
        (parent.expression.kind === ts.SyntaxKind.SuperKeyword ||
          /(?:Error|Response|json|status)$/i.test(
            parent.expression.getText(sf),
          ));

      if (isStatusProp || isStatusAssign || isErrorOrResponseCtorArg) {
        reportOnce(
          "no-http-status-in-domain",
          node,
          `HTTP status code ${node.text} is forbidden in ${rel}; HTTP status mapping belongs strictly in HTTP middleware (src/lib/errors/http.ts).`,
        );
      }
    }

    // 3. `new Error(...)` / `Error(...)` and `new *Error(...)`
    if (ts.isNewExpression(node)) {
      const exprText = node.expression.getText(sf);
      if (exprText === "Error" || exprText.endsWith(".Error")) {
        reportOnce(
          "no-error-text-in-service-or-controller",
          node,
          `Direct "new Error(...)" is forbidden in ${rel}; throw a canonical app error imported from @/lib/errors.`,
        );
      } else if (exprText.endsWith("Error")) {
        if (
          ts.isIdentifier(node.expression) &&
          !importedFromErrorLib.has(exprText)
        ) {
          reportOnce(
            "error-definition-only-in-error-lib",
            node,
            `Error class "${exprText}" must be imported from @/lib/errors.`,
          );
        }

        for (const arg of node.arguments ?? []) {
          if (extractInlineStringInfo(arg) || isErrorProseExpr(arg)) {
            reportOnce(
              "no-error-text-in-service-or-controller",
              arg,
              `Writing error text directly in "new ${exprText}(...)" is forbidden in ${rel}; define app error text only in src/lib/errors/index.ts and map client-facing messages in middleware.`,
            );
            continue;
          }

          const unwrapped = unwrapExpr(arg);
          if (unwrapped && ts.isObjectLiteralExpression(unwrapped)) {
            for (const prop of unwrapped.properties) {
              if (!ts.isPropertyAssignment(prop)) continue;
              const key = getPropNameText(prop.name);
              if (!key) continue;

              if (ERROR_TEXT_PROPERTY_NAMES.has(key)) {
                if (
                  extractInlineStringInfo(prop.initializer) ||
                  isErrorProseExpr(prop.initializer)
                ) {
                  reportOnce(
                    "no-error-text-in-service-or-controller",
                    prop.initializer,
                    `Writing inline error text in "new ${exprText}({ ${key}: ... })" is forbidden in ${rel}; define app error text only in src/lib/errors/index.ts.`,
                  );
                }
              } else if (key === "code") {
                if (isErrorProseExpr(prop.initializer)) {
                  reportOnce(
                    "no-error-text-in-service-or-controller",
                    prop.initializer,
                    `Prose error text in "new ${exprText}({ code: ... })" is forbidden in ${rel}; pass a canonical code and define error text in src/lib/errors/index.ts / middleware.`,
                  );
                }
              }
            }
          }
        }
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Error"
    ) {
      reportOnce(
        "no-error-text-in-service-or-controller",
        node,
        `Direct "Error(...)" construction is forbidden in ${rel}; use a canonical app error imported from @/lib/errors.`,
      );
    }

    // 4. Error-message constants, maps, or variables holding inline error text
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ERROR_VAR_NAME_RE.test(node.name.text)
    ) {
      const varName = node.name.text;
      const init = unwrapExpr(node.initializer);
      if (isProseExpression(init)) {
        reportOnce(
          "no-error-text-in-service-or-controller",
          init,
          `Error text constant "${varName}" must not be written in ${rel}; define app error text only in src/lib/errors/index.ts and map client-facing text in middleware.`,
        );
      } else if (init && ts.isObjectLiteralExpression(init)) {
        for (const prop of init.properties) {
          if (
            ts.isPropertyAssignment(prop) &&
            isProseExpression(prop.initializer)
          ) {
            reportOnce(
              "no-error-text-in-service-or-controller",
              prop.initializer,
              `Error message map "${varName}" must not define error text in ${rel}; define app error text only in src/lib/errors/index.ts and map client-facing text in middleware.`,
            );
          }
        }
      } else if (
        init &&
        ts.isNewExpression(init) &&
        ts.isIdentifier(init.expression) &&
        init.expression.text === "Map" &&
        init.arguments?.[0]
      ) {
        const mapArg = unwrapExpr(init.arguments[0]);
        if (mapArg && ts.isArrayLiteralExpression(mapArg)) {
          for (const el of mapArg.elements) {
            const pair = unwrapExpr(el);
            if (
              pair &&
              ts.isArrayLiteralExpression(pair) &&
              pair.elements[1] &&
              isProseExpression(pair.elements[1])
            ) {
              reportOnce(
                "no-error-text-in-service-or-controller",
                pair.elements[1],
                `Error message Map "${varName}" must not define error text in ${rel}; define app error text only in src/lib/errors/index.ts and map client-facing text in middleware.`,
              );
            }
          }
        }
      }
    }

    // 5. Setting inline prose error text on URL searchParams (`searchParams.set("error", "...")`)
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "set" &&
      node.arguments.length >= 2
    ) {
      const targetText = node.expression.expression.getText(sf);
      const firstArg = unwrapExpr(node.arguments[0]);
      if (
        /searchParams\b/.test(targetText) &&
        firstArg &&
        ts.isStringLiteral(firstArg) &&
        URL_ERROR_PARAM_NAMES.has(firstArg.text) &&
        isErrorProseExpr(node.arguments[1])
      ) {
        reportOnce(
          "no-error-text-in-service-or-controller",
          node.arguments[1],
          `Writing prose error text directly into searchParams.set("${firstArg.text}", ...) in ${rel} is forbidden; pass a canonical error code and map client-facing text in middleware/client boundary.`,
        );
      }
    }

    // 6. Calling error/invalid helper functions with inline prose text (`invalid("CODE", "This group could not be found.")`)
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ERROR_HELPER_FN_RE.test(node.expression.text)
    ) {
      for (const arg of node.arguments) {
        if (isErrorProseExpr(arg)) {
          reportOnce(
            "no-error-text-in-service-or-controller",
            arg,
            `Passing inline prose error text to "${node.expression.text}(...)" in ${rel} is forbidden; emit a canonical error code/app error from @/lib/errors and map client-facing text in middleware.`,
          );
        }
      }
    }

    // 7. Object literals encoding inline error text (`{ error: "..." }`, `{ status: "invalid", message: "..." }`, `{ ok: false, message: "..." }`)
    if (ts.isObjectLiteralExpression(node)) {
      let hasErrorStatusMarker = false;
      let messageProp = null;

      for (const prop of node.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        const key = getPropNameText(prop.name);
        if (!key) continue;

        if (key === "error" || key === "errorMessage" || key === "errorText") {
          if (isErrorProseExpr(prop.initializer)) {
            reportOnce(
              "no-error-text-in-service-or-controller",
              prop.initializer,
              `Writing inline error text in "{ ${key}: ... }" inside ${rel} is forbidden; throw a canonical app error from @/lib/errors and map client-facing text in middleware.`,
            );
          }
        }

        if (key === "status") {
          const val = unwrapExpr(prop.initializer);
          if (
            val &&
            ts.isStringLiteral(val) &&
            ERROR_STATUS_LITERALS.has(val.text.toLowerCase())
          ) {
            hasErrorStatusMarker = true;
          }
        }
        if (
          key === "ok" &&
          unwrapExpr(prop.initializer)?.kind === ts.SyntaxKind.FalseKeyword
        ) {
          hasErrorStatusMarker = true;
        }
        if (key === "message") {
          messageProp = prop;
        }
      }

      if (
        messageProp &&
        (hasErrorStatusMarker || inCatchBlock) &&
        isErrorProseExpr(messageProp.initializer)
      ) {
        reportOnce(
          "no-error-text-in-service-or-controller",
          messageProp.initializer,
          `Writing inline error text in "{ message: ... }" inside ${rel} is forbidden; emit a canonical app error/code from @/lib/errors and map client-facing text in middleware.`,
        );
      }
    }

    // 8. Inline prose error messages in Zod schemas (`z.string().min(1, "Invalid ...")`, `.refine(..., { message: "..." })`, `ctx.addIssue({ message: "..." })`)
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const methodName = node.expression.name.text;
      if (methodName === "addIssue" && node.arguments.length >= 1) {
        const arg0 = unwrapExpr(node.arguments[0]);
        if (arg0 && ts.isObjectLiteralExpression(arg0)) {
          for (const prop of arg0.properties) {
            if (
              ts.isPropertyAssignment(prop) &&
              getPropNameText(prop.name) === "message" &&
              isErrorProseExpr(prop.initializer)
            ) {
              reportOnce(
                "no-error-text-in-service-or-controller",
                prop.initializer,
                `Writing inline prose validation error text in "addIssue({ message: ... })" inside ${rel} is forbidden; let middleware/error mapper own client-facing error text.`,
              );
            }
          }
        }
      } else if (
        ZOD_ERROR_MESSAGE_METHODS.has(methodName) &&
        isZodChain(node.expression)
      ) {
        for (let idx = 0; idx < node.arguments.length; idx += 1) {
          const arg = node.arguments[idx];
          // For z.literal("...") or z.startsWith("...") / z.endsWith("...") / z.includes("...")
          // arg 0 is the matched value, not the error message.
          const isMatchValueArg =
            idx === 0 &&
            (methodName === "literal" ||
              methodName === "startsWith" ||
              methodName === "endsWith" ||
              methodName === "includes");
          if (isMatchValueArg) continue;

          if (isErrorProseExpr(arg)) {
            reportOnce(
              "no-error-text-in-service-or-controller",
              arg,
              `Writing inline prose validation error text in Zod ".${methodName}(...)" inside ${rel} is forbidden; omit custom prose messages in controllers and map client-facing validation errors in middleware.`,
            );
            continue;
          }

          const unwrapped = unwrapExpr(arg);
          if (unwrapped && ts.isObjectLiteralExpression(unwrapped)) {
            for (const prop of unwrapped.properties) {
              if (!ts.isPropertyAssignment(prop)) continue;
              const key = getPropNameText(prop.name);
              const isZodCallbackProse = (initNode) => {
                const fn = unwrapExpr(initNode);
                if (
                  !fn ||
                  (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn))
                )
                  return false;
                if (!ts.isBlock(fn.body)) return isErrorProseExpr(fn.body);
                let foundProse = false;
                const scan = (n) => {
                  if (foundProse) return;
                  if (
                    ts.isReturnStatement(n) &&
                    n.expression &&
                    isErrorProseExpr(n.expression)
                  ) {
                    foundProse = true;
                    return;
                  }
                  ts.forEachChild(n, scan);
                };
                scan(fn.body);
                return foundProse;
              };
              if (
                key &&
                ZOD_OBJECT_MESSAGE_KEYS.has(key) &&
                (isErrorProseExpr(prop.initializer) ||
                  isZodCallbackProse(prop.initializer))
              ) {
                reportOnce(
                  "no-error-text-in-service-or-controller",
                  prop.initializer,
                  `Writing inline prose validation error text in Zod ".${methodName}({ ${key}: ... })" inside ${rel} is forbidden; map client-facing error text in middleware.`,
                );
              }
            }
          }
        }
      }
    }

    const nextInCatch = inCatchBlock || ts.isCatchClause(node);
    ts.forEachChild(node, (child) => visit(child, nextInCatch));
  }

  visit(sf, false);
}

function checkOtherLibFilesForErrorClasses(sf, rel, add) {
  function visit(node) {
    if (
      ts.isClassDeclaration(node) &&
      node.name &&
      node.name.text.endsWith("Error")
    ) {
      add(
        "error-definition-only-in-error-lib",
        rel,
        getLine(sf, node),
        `Custom error class "${node.name.text}" must be defined strictly in src/lib/errors/index.ts, not in ${rel}.`,
      );
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
}

function checkErrorLibAppErrorOnly(sf, rel, add) {
  const domainCodes = new Set();

  for (const stmt of sf.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const spec = stmt.moduleSpecifier.text;
      if (
        FORBIDDEN_ERROR_LIB_IMPORTS.has(spec) ||
        spec.startsWith("hono/") ||
        spec.startsWith("next/")
      ) {
        add(
          "error-lib-app-error-only",
          rel,
          getLine(sf, stmt),
          `Error lib "${rel}" defines transport-agnostic APP errors only and must not import HTTP/framework module "${spec}".`,
        );
      }
    }
  }

  function visit(node) {
    // Collect DOMAIN_ERROR_CODES keys/values for cross-check with middleware mapper
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "DOMAIN_ERROR_CODES" &&
      node.initializer
    ) {
      const init = unwrapExpr(node.initializer);
      if (init && ts.isObjectLiteralExpression(init)) {
        for (const prop of init.properties) {
          if (!ts.isPropertyAssignment(prop)) continue;
          const key = getPropNameText(prop.name);
          const val = unwrapExpr(prop.initializer);
          if (key && val && ts.isStringLiteral(val)) {
            domainCodes.add(val.text);
          } else if (key) {
            domainCodes.add(key);
          }
        }
      }
    }

    // Forbid HTTP status numeric literals in status properties/assignments/constructor args
    if (ts.isNumericLiteral(node) && HTTP_STATUS_CODES.has(Number(node.text))) {
      const parent = node.parent;
      const isStatusProp =
        (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) &&
        parent.initializer === node &&
        ["status", "statusCode", "httpStatus"].includes(
          parent.name.getText(sf),
        );
      const isStatusAssign =
        ts.isBinaryExpression(parent) &&
        parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        parent.right === node &&
        ts.isPropertyAccessExpression(parent.left) &&
        ["status", "statusCode", "httpStatus"].includes(parent.left.name.text);
      const isErrorOrResponseCtorArg =
        (ts.isNewExpression(parent) || ts.isCallExpression(parent)) &&
        Boolean(parent.arguments?.includes(node)) &&
        (parent.expression.kind === ts.SyntaxKind.SuperKeyword ||
          /(?:Error|Response|json|status)$/i.test(
            parent.expression.getText(sf),
          ));

      if (isStatusProp || isStatusAssign || isErrorOrResponseCtorArg) {
        add(
          "error-lib-app-error-only",
          rel,
          getLine(sf, node),
          `HTTP status code ${node.text} is forbidden in ${rel}; src/lib/errors/index.ts defines APP errors only — map HTTP status codes in middleware (src/lib/errors/http.ts).`,
        );
      }
    }

    // Forbid raw `new Error(...)` inside src/lib/errors/index.ts (use AppError subclasses)
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Error"
    ) {
      add(
        "error-lib-app-error-only",
        rel,
        getLine(sf, node),
        `Raw "new Error(...)" is forbidden in ${rel}; instantiate a structured AppError subclass instead.`,
      );
    }

    // Forbid toJSON() exposing stack or cause in src/lib/errors/index.ts
    if (
      ts.isMethodDeclaration(node) &&
      node.name &&
      getPropNameText(node.name) === "toJSON" &&
      node.body
    ) {
      const bodyText = node.body.getText(sf);
      if (/\bthis\.(?:stack|cause)\b/.test(bodyText)) {
        add(
          "error-lib-app-error-only",
          rel,
          getLine(sf, node),
          `Error.toJSON() in ${rel} must never serialize "this.stack" or "this.cause" into client-bound JSON.`,
        );
      }
    }

    // Forbid HTTP response / header constructs in src/lib/errors/index.ts
    if (ts.isIdentifier(node)) {
      if (node.text === "NextResponse" || node.text === "ApiErrorResponse") {
        add(
          "error-lib-app-error-only",
          rel,
          getLine(sf, node),
          `HTTP/client response symbol "${node.text}" is forbidden in ${rel}; keep client HTTP envelopes strictly in middleware.`,
        );
      }
    }
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Response"
    ) {
      add(
        "error-lib-app-error-only",
        rel,
        getLine(sf, node),
        `HTTP "new Response(...)" is forbidden in ${rel}; src/lib/errors/index.ts defines APP errors only.`,
      );
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "Response" &&
      node.expression.name.text === "json"
    ) {
      add(
        "error-lib-app-error-only",
        rel,
        getLine(sf, node),
        `HTTP "Response.json(...)" is forbidden in ${rel}; src/lib/errors/index.ts defines APP errors only.`,
      );
    }
    if (
      ts.isStringLiteral(node) &&
      /^(?:Retry-After|Content-Type|Cache-Control|WWW-Authenticate)$/i.test(
        node.text,
      )
    ) {
      add(
        "error-lib-app-error-only",
        rel,
        getLine(sf, node),
        `HTTP header "${node.text}" is forbidden in ${rel}; HTTP headers belong strictly in middleware (src/lib/errors/http.ts).`,
      );
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
  return domainCodes;
}

function isErrMessageOrStackAccess(node, taintedVars = new Set()) {
  const expr = unwrapExpr(node);
  if (!expr) return false;
  let propName = null;
  let target = null;
  if (ts.isPropertyAccessExpression(expr)) {
    propName = expr.name.text;
    target = unwrapExpr(expr.expression);
  } else if (
    ts.isElementAccessExpression(expr) &&
    (ts.isStringLiteral(expr.argumentExpression) ||
      ts.isNoSubstitutionTemplateLiteral(expr.argumentExpression))
  ) {
    propName = expr.argumentExpression.text;
    target = unwrapExpr(expr.expression);
  } else {
    return false;
  }
  if (propName !== "message" && propName !== "stack" && propName !== "cause")
    return false;
  return (
    Boolean(target) &&
    ts.isIdentifier(target) &&
    (/^(?:err|error|e|ex|exception|cause|caught|thrown|reason)$/i.test(
      target.text,
    ) ||
      taintedVars.has(target.text))
  );
}

function expressionContainsErrMessagePassthrough(
  expr,
  taintedVars = new Set(),
) {
  let found = null;
  function walk(node) {
    if (found) return;
    // Ignore condition part of `if` / ternary (`err.message && err.message !== err.code ? ... : ...`)
    // Only inspect value-producing branches!
    const unwrapped = unwrapExpr(node);
    if (!unwrapped) return;

    if (isErrMessageOrStackAccess(unwrapped, taintedVars)) {
      found = unwrapped;
      return;
    }

    if (ts.isIdentifier(unwrapped) && taintedVars.has(unwrapped.text)) {
      found = unwrapped;
      return;
    }

    // String(err) or err.toString()
    if (ts.isCallExpression(unwrapped)) {
      if (
        ts.isIdentifier(unwrapped.expression) &&
        unwrapped.expression.text === "String" &&
        unwrapped.arguments.length >= 1
      ) {
        const arg0 = unwrapExpr(unwrapped.arguments[0]);
        if (
          arg0 &&
          ts.isIdentifier(arg0) &&
          (/^(?:err|error|e|ex|exception|cause|caught|thrown|reason)$/i.test(
            arg0.text,
          ) ||
            taintedVars.has(arg0.text))
        ) {
          found = unwrapped;
          return;
        }
      }
      if (
        ts.isPropertyAccessExpression(unwrapped.expression) &&
        ts.isIdentifier(unwrapped.expression.expression) &&
        unwrapped.expression.expression.text === "JSON" &&
        unwrapped.expression.name.text === "stringify" &&
        unwrapped.arguments.length >= 1
      ) {
        const arg0 = unwrapExpr(unwrapped.arguments[0]);
        if (
          arg0 &&
          ((ts.isIdentifier(arg0) &&
            (/^(?:err|error|e|ex|exception|cause|caught|thrown|reason)$/i.test(
              arg0.text,
            ) ||
              taintedVars.has(arg0.text))) ||
            expressionContainsErrMessagePassthrough(arg0, taintedVars))
        ) {
          found = unwrapped;
          return;
        }
      }
      if (
        ts.isPropertyAccessExpression(unwrapped.expression) &&
        ts.isIdentifier(unwrapped.expression.expression) &&
        unwrapped.expression.expression.text === "Object" &&
        unwrapped.expression.name.text === "assign" &&
        unwrapped.arguments.length >= 2
      ) {
        for (const arg of unwrapped.arguments.slice(1)) {
          const uArg = unwrapExpr(arg);
          if (
            uArg &&
            ((ts.isIdentifier(uArg) &&
              (/^(?:err|error|e|ex|exception|cause|caught|thrown|reason)$/i.test(
                uArg.text,
              ) ||
                taintedVars.has(uArg.text))) ||
              expressionContainsErrMessagePassthrough(uArg, taintedVars))
          ) {
            found = unwrapped;
            return;
          }
        }
      }
      if (
        ts.isPropertyAccessExpression(unwrapped.expression) &&
        unwrapped.expression.name.text === "toString"
      ) {
        const recv = unwrapExpr(unwrapped.expression.expression);
        if (
          recv &&
          ts.isIdentifier(recv) &&
          (/^(?:err|error|e|ex|exception|cause|caught|thrown|reason)$/i.test(
            recv.text,
          ) ||
            taintedVars.has(recv.text))
        ) {
          found = unwrapped;
          return;
        }
      }
    }

    if (ts.isConditionalExpression(unwrapped)) {
      walk(unwrapped.whenTrue);
      walk(unwrapped.whenFalse);
      return;
    }

    if (
      ts.isBinaryExpression(unwrapped) &&
      (unwrapped.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        unwrapped.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        unwrapped.operatorToken.kind === ts.SyntaxKind.PlusToken)
    ) {
      walk(unwrapped.left);
      walk(unwrapped.right);
      return;
    }

    if (ts.isTemplateExpression(unwrapped)) {
      for (const span of unwrapped.templateSpans) {
        walk(span.expression);
      }
    }
  }
  walk(expr);
  return found;
}

const LEAK_RESPONSE_KEYS = new Set([
  "error",
  "message",
  "stack",
  "detail",
  "cause",
]);

function seedErrorHandlerParams(fnNode, taintedVars) {
  if (!fnNode || !Array.isArray(fnNode.parameters)) return;
  for (let i = 0; i < fnNode.parameters.length; i += 1) {
    const param = fnNode.parameters[i];
    if (ts.isIdentifier(param.name)) {
      const name = param.name.text;
      // First parameter of error mapper / onError is the error object (unless explicitly a context/request/status param)
      if (
        i === 0 &&
        !/^(?:c|ctx|context|req|request|res|response|status|code)$/i.test(name)
      ) {
        taintedVars.add(name);
      } else if (
        /^(?:err|error|e|ex|exception|cause|caught|thrown|reason|failure|fault)$/i.test(
          name,
        )
      ) {
        taintedVars.add(name);
      }
    }
  }
}

function checkHttpErrorMapper(sf, rel, domainCodes, add) {
  const mappedCodes = new Set();
  const taintedVars = new Set();
  const reportedLeaks = new WeakSet();

  // Pre-seed error parameters of top-level/exported functions in http.ts
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt)) {
      seedErrorHandlerParams(stmt, taintedVars);
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (
          decl.initializer &&
          (ts.isArrowFunction(decl.initializer) ||
            ts.isFunctionExpression(decl.initializer))
        ) {
          seedErrorHandlerParams(decl.initializer, taintedVars);
        }
      }
    }
  }

  function visit(node) {
    // 1. Inspect DOMAIN_ERROR_HTTP_MAP entries for completeness & explicit client message
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "DOMAIN_ERROR_HTTP_MAP" &&
      node.initializer
    ) {
      const init = unwrapExpr(node.initializer);
      if (init && ts.isObjectLiteralExpression(init)) {
        for (const prop of init.properties) {
          if (!ts.isPropertyAssignment(prop)) continue;
          let codeKey = null;
          if (ts.isComputedPropertyName(prop.name)) {
            const comp = unwrapExpr(prop.name.expression);
            if (
              comp &&
              ts.isPropertyAccessExpression(comp) &&
              ts.isIdentifier(comp.expression) &&
              comp.expression.text === "DOMAIN_ERROR_CODES"
            ) {
              codeKey = comp.name.text;
            } else if (comp && ts.isStringLiteral(comp)) {
              codeKey = comp.text;
            }
          } else {
            codeKey = getPropNameText(prop.name);
          }

          if (!codeKey) continue;
          mappedCodes.add(codeKey);

          const entryObj = unwrapExpr(prop.initializer);
          if (entryObj && ts.isObjectLiteralExpression(entryObj)) {
            let hasNumericStatus = false;
            let hasExplicitMessage = false;
            for (const ep of entryObj.properties) {
              if (!ts.isPropertyAssignment(ep)) continue;
              const ek = getPropNameText(ep.name);
              const ev = unwrapExpr(ep.initializer);
              if (ek === "status" && ev && ts.isNumericLiteral(ev)) {
                hasNumericStatus = true;
              }
              if (
                ek === "message" &&
                ev &&
                ts.isStringLiteral(ev) &&
                ev.text.trim().length > 0
              ) {
                hasExplicitMessage = true;
              }
            }
            if (!hasNumericStatus || !hasExplicitMessage) {
              add(
                "middleware-owns-client-error-mapping",
                rel,
                getLine(sf, prop),
                `DOMAIN_ERROR_HTTP_MAP["${codeKey}"] must declare both a numeric HTTP "status" and an explicit client-facing "message" string.`,
              );
            }
          }
        }
      }
    }

    // 2a. Track destructured `const { message, stack } = err`
    if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer
    ) {
      const init = unwrapExpr(node.initializer);
      if (
        init &&
        ts.isIdentifier(init) &&
        (/^(?:err|error|e|ex|exception|cause|caught|thrown|reason)$/i.test(
          init.text,
        ) ||
          taintedVars.has(init.text))
      ) {
        for (const el of node.name.elements) {
          const prop = el.propertyName
            ? getPropNameText(el.propertyName)
            : ts.isIdentifier(el.name)
              ? el.name.text
              : null;
          if (
            (prop === "message" ||
              prop === "stack" ||
              prop === "cause" ||
              prop === "detail") &&
            ts.isIdentifier(el.name)
          ) {
            taintedVars.add(el.name.text);
          }
        }
      }
    }

    // 2b. Forbid `c.text(err.message)` / `new Response(err.message)`
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Response" &&
      node.arguments &&
      node.arguments.length >= 1
    ) {
      const leak = expressionContainsErrMessagePassthrough(
        node.arguments[0],
        taintedVars,
      );
      if (leak && !reportedLeaks.has(leak)) {
        reportedLeaks.add(leak);
        add(
          "middleware-owns-client-error-mapping",
          rel,
          getLine(sf, node),
          `Raw error leak "${leak.getText(sf)}" passed into new Response(...); return sanitized static error text instead.`,
        );
      }
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      (node.expression.name.text === "text" ||
        node.expression.name.text === "html") &&
      node.arguments.length >= 1
    ) {
      const leak = expressionContainsErrMessagePassthrough(
        node.arguments[0],
        taintedVars,
      );
      if (leak && !reportedLeaks.has(leak)) {
        reportedLeaks.add(leak);
        add(
          "middleware-owns-client-error-mapping",
          rel,
          getLine(sf, leak),
          `HTTP response .${node.expression.name.text}() must not pass through app error "${leak.getText(sf)}"; return explicit client-mapped text.`,
        );
      }
    }

    // 2. Track local aliases of `err.message` / `err.stack` and forbid forwarding into client-facing `message` / `error`
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      const leak = expressionContainsErrMessagePassthrough(
        node.initializer,
        taintedVars,
      );
      if (leak) {
        if (node.name.text === "message" || node.name.text === "errorMessage") {
          if (!reportedLeaks.has(leak)) {
            reportedLeaks.add(leak);
            add(
              "middleware-owns-client-error-mapping",
              rel,
              getLine(sf, leak),
              `Client-facing "${node.name.text}" must not forward app error "${leak.getText(sf)}"; map and write client-consumed error text explicitly in middleware.`,
            );
          }
        } else {
          taintedVars.add(node.name.text);
        }
      }
    }

    if (ts.isPropertyAssignment(node)) {
      const key = getPropNameText(node.name);
      if (LEAK_RESPONSE_KEYS.has(key) || rel === "src/lib/errors/http.ts") {
        const leak = expressionContainsErrMessagePassthrough(
          node.initializer,
          taintedVars,
        );
        if (leak && !reportedLeaks.has(leak)) {
          reportedLeaks.add(leak);
          add(
            "middleware-owns-client-error-mapping",
            rel,
            getLine(sf, leak),
            `Client HTTP error field "${key}" must not pass through app error "${leak.getText(sf)}"; client-consumed error messages must come from explicit middleware mappings.`,
          );
        }
      }
    } else if (ts.isShorthandPropertyAssignment(node)) {
      const key = node.name.text;
      if (LEAK_RESPONSE_KEYS.has(key) && taintedVars.has(key)) {
        if (!reportedLeaks.has(node.name)) {
          reportedLeaks.add(node.name);
          add(
            "middleware-owns-client-error-mapping",
            rel,
            getLine(sf, node),
            `Client HTTP error shorthand field "${key}" must not pass through tainted app error data; use explicit middleware mappings.`,
          );
        }
      }
    } else if (ts.isSpreadAssignment(node)) {
      const leak = expressionContainsErrMessagePassthrough(
        node.expression,
        taintedVars,
      );
      if (leak && !reportedLeaks.has(leak)) {
        reportedLeaks.add(leak);
        add(
          "middleware-owns-client-error-mapping",
          rel,
          getLine(sf, leak),
          `Client HTTP error object spread "...${leak.getText(sf)}" must not forward tainted app error fields.`,
        );
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);

  for (const code of domainCodes) {
    if (!mappedCodes.has(code)) {
      add(
        "middleware-owns-client-error-mapping",
        rel,
        1,
        `Canonical app error code "${code}" from src/lib/errors/index.ts is missing a client HTTP mapping entry in DOMAIN_ERROR_HTTP_MAP (${rel}).`,
      );
    }
  }
}

function checkApiMiddlewareErrorHandler(sf, rel, add) {
  let hasOnError = false;
  let callsMapperInOnError = false;

  function inspectOnErrorCallback(cbNode) {
    const taintedVars = new Set();
    if (
      ts.isArrowFunction(cbNode) ||
      ts.isFunctionExpression(cbNode) ||
      ts.isFunctionDeclaration(cbNode)
    ) {
      seedErrorHandlerParams(cbNode, taintedVars);
    }
    function walk(node) {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "mapDomainErrorToHttp"
      ) {
        callsMapperInOnError = true;
      }

      if (
        ts.isVariableDeclaration(node) &&
        ts.isObjectBindingPattern(node.name) &&
        node.initializer
      ) {
        const init = unwrapExpr(node.initializer);
        if (
          init &&
          ts.isIdentifier(init) &&
          (/^(?:err|error|e|ex|exception|cause|caught|thrown|reason|failure|fault)$/i.test(
            init.text,
          ) ||
            taintedVars.has(init.text))
        ) {
          for (const el of node.name.elements) {
            const prop = el.propertyName
              ? getPropNameText(el.propertyName)
              : ts.isIdentifier(el.name)
                ? el.name.text
                : null;
            if (
              (prop === "message" ||
                prop === "stack" ||
                prop === "cause" ||
                prop === "detail") &&
              ts.isIdentifier(el.name)
            ) {
              taintedVars.add(el.name.text);
            }
          }
        }
      }

      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer
      ) {
        if (
          expressionContainsErrMessagePassthrough(node.initializer, taintedVars)
        ) {
          taintedVars.add(node.name.text);
        }
      }

      if (ts.isPropertyAssignment(node)) {
        const key = getPropNameText(node.name);
        if (LEAK_RESPONSE_KEYS.has(key)) {
          const leak = expressionContainsErrMessagePassthrough(
            node.initializer,
            taintedVars,
          );
          if (leak) {
            add(
              "middleware-owns-client-error-mapping",
              rel,
              getLine(sf, leak),
              `app.onError must not pass app error "${leak.getText(sf)}" directly to the client; use mapped client error text from mapDomainErrorToHttp.`,
            );
          }
        }
      } else if (ts.isShorthandPropertyAssignment(node)) {
        const key = node.name.text;
        if (LEAK_RESPONSE_KEYS.has(key) && taintedVars.has(key)) {
          add(
            "middleware-owns-client-error-mapping",
            rel,
            getLine(sf, node),
            `app.onError shorthand field "${key}" must not pass tainted app error data directly to the client; use mapDomainErrorToHttp.`,
          );
        }
      } else if (ts.isSpreadAssignment(node)) {
        const leak = expressionContainsErrMessagePassthrough(
          node.expression,
          taintedVars,
        );
        if (leak) {
          add(
            "middleware-owns-client-error-mapping",
            rel,
            getLine(sf, leak),
            `app.onError object spread "...${leak.getText(sf)}" must not forward tainted app error fields.`,
          );
        }
      }

      ts.forEachChild(node, walk);
    }
    walk(cbNode);
  }

  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "onError" &&
      node.arguments.length >= 1
    ) {
      hasOnError = true;
      inspectOnErrorCallback(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);

  if (!hasOnError || !callsMapperInOnError) {
    add(
      "middleware-owns-client-error-mapping",
      rel,
      1,
      `API middleware (${rel}) must register app.onError(...) delegating to mapDomainErrorToHttp(...) so all client-consumed errors are mapped in middleware.`,
    );
  }
}

function matchesPathPrefix(fileRel, prefixes) {
  if (!prefixes || prefixes.length === 0) return true;
  const norm = fileRel.replace(/\\/g, "/").replace(/^\.\//, "");
  return prefixes.some((p) => norm.startsWith(p));
}

export function auditErrorContracts(rootDir = process.cwd(), options = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const srcDir = path.join(resolvedRoot, "src");
  const violations = [];
  const filesScanned = {
    controllers: 0,
    services: 0,
    errorLib: 0,
    middleware: 0,
  };

  const add = (ruleId, file, line, message) => {
    violations.push({ ruleId, file, line, message });
  };

  // 1. Audit controllers & services
  const controllersDir = path.join(srcDir, "controllers");
  for (const full of walkTsFiles(controllersDir).sort()) {
    const rel = toPosixRel(resolvedRoot, full);
    filesScanned.controllers += 1;
    checkServiceOrControllerFile(parseSourceFile(full), rel, add);
  }

  const servicesDir = path.join(srcDir, "services");
  for (const full of walkTsFiles(servicesDir).sort()) {
    const rel = toPosixRel(resolvedRoot, full);
    filesScanned.services += 1;
    checkServiceOrControllerFile(parseSourceFile(full), rel, add);
  }

  // 2. Audit src/lib/** (error lib vs other lib modules)
  const libDir = path.join(srcDir, "lib");
  const canonicalErrorLibCandidates = [
    {
      full: path.join(libDir, "errors", "index.ts"),
      rel: "src/lib/errors/index.ts",
    },
    {
      full: path.join(libDir, "errors", "app-errors.ts"),
      rel: "src/lib/errors/app-errors.ts",
    },
  ];
  const canonicalErrorLibSet = new Set(
    canonicalErrorLibCandidates.map((c) => c.rel),
  );
  const httpMapperPath = path.join(libDir, "errors", "http.ts");
  const domainCodes = new Set();

  for (const cand of canonicalErrorLibCandidates) {
    if (fs.existsSync(cand.full)) {
      filesScanned.errorLib += 1;
      const foundCodes = checkErrorLibAppErrorOnly(
        parseSourceFile(cand.full),
        cand.rel,
        add,
      );
      for (const code of foundCodes) domainCodes.add(code);
    }
  }

  for (const full of walkTsFiles(libDir).sort()) {
    const rel = toPosixRel(resolvedRoot, full);
    if (canonicalErrorLibSet.has(rel)) continue;
    checkOtherLibFilesForErrorClasses(parseSourceFile(full), rel, add);
  }

  // 3. Audit middleware HTTP error mapper & API catch-all error handler
  if (fs.existsSync(httpMapperPath)) {
    filesScanned.middleware += 1;
    checkHttpErrorMapper(
      parseSourceFile(httpMapperPath),
      "src/lib/errors/http.ts",
      domainCodes,
      add,
    );
  } else if (domainCodes.size > 0) {
    add(
      "middleware-owns-client-error-mapping",
      "src/lib/errors/http.ts",
      1,
      "Missing centralized middleware HTTP error mapper src/lib/errors/http.ts to map app errors from src/lib/errors/index.ts into client-consumed errors.",
    );
  }

  const apiRoutePath = path.join(
    srcDir,
    "app",
    "api",
    "[[...route]]",
    "route.ts",
  );
  if (fs.existsSync(apiRoutePath)) {
    filesScanned.middleware += 1;
    checkApiMiddlewareErrorHandler(
      parseSourceFile(apiRoutePath),
      "src/app/api/[[...route]]/route.ts",
      add,
    );
  }

  // 4. Scan src/middleware/** and src/app/api/** for catch-block error message/stack leaks
  const extraHttpDirs = [
    path.join(srcDir, "middleware"),
    path.join(srcDir, "app", "api"),
  ];
  for (const dir of extraHttpDirs) {
    for (const full of walkTsFiles(dir).sort()) {
      const rel = toPosixRel(resolvedRoot, full);
      const sf = parseSourceFile(full);
      const scanCatchLeaks = (node, inCatch, tainted) => {
        if (ts.isCatchClause(node)) {
          const nextTainted = new Set(tainted);
          if (
            node.variableDeclaration &&
            ts.isIdentifier(node.variableDeclaration.name)
          ) {
            nextTainted.add(node.variableDeclaration.name.text);
          }
          ts.forEachChild(node.block, (c) =>
            scanCatchLeaks(c, true, nextTainted),
          );
          return;
        }
        if (inCatch) {
          if (ts.isPropertyAssignment(node)) {
            const key = getPropNameText(node.name);
            if (
              key === "error" ||
              key === "message" ||
              key === "stack" ||
              key === "detail"
            ) {
              const leak = expressionContainsErrMessagePassthrough(
                node.initializer,
                tainted,
              );
              if (leak) {
                add(
                  "middleware-owns-client-error-mapping",
                  rel,
                  getLine(sf, leak),
                  `Route/middleware catch block leaks raw error "${leak.getText(sf)}" in "${key}"; delegate to mapDomainErrorToHttp().`,
                );
              }
            }
          }
        }
        ts.forEachChild(node, (c) => scanCatchLeaks(c, inCatch, tainted));
      };
      scanCatchLeaks(sf, false, new Set());
    }
  }

  const ruleFilter = options.rule ?? null;
  const pathPrefixes = options.paths ?? null;
  const filtered = violations.filter((v) => {
    if (ruleFilter && v.ruleId !== ruleFilter) return false;
    if (pathPrefixes && !matchesPathPrefix(v.file, pathPrefixes)) return false;
    return true;
  });

  const summaryByRule = {};
  for (const v of filtered) {
    summaryByRule[v.ruleId] = (summaryByRule[v.ruleId] ?? 0) + 1;
  }

  return {
    ok: filtered.length === 0,
    filesScanned,
    totalViolations: filtered.length,
    summaryByRule,
    violations: filtered,
  };
}

function parseCliArgs(argv) {
  const args = {
    root: process.cwd(),
    json: false,
    verbose: false,
    rule: null,
    paths: null,
  };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg.startsWith("--root=")) {
      args.root = path.resolve(arg.slice("--root=".length));
    } else if (arg.startsWith("--rule=")) {
      args.rule = arg.slice("--rule=".length);
    } else if (arg.startsWith("--path=")) {
      args.paths = arg
        .slice("--path=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const result = auditErrorContracts(args.root, {
    rule: args.rule,
    paths: args.paths,
  });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    const totalFiles =
      result.filesScanned.controllers +
      result.filesScanned.services +
      result.filesScanned.errorLib +
      result.filesScanned.middleware;
    console.log(
      `[tier1:error-contracts] PASS — scanned ${totalFiles} file(s) with 0 error-contract violations.`,
    );
  } else {
    const byRule = new Map();
    for (const v of result.violations) {
      const list = byRule.get(v.ruleId) ?? [];
      list.push(v);
      byRule.set(v.ruleId, list);
    }
    console.log(
      `[tier1:error-contracts] FAIL — ${result.totalViolations} violation(s) across ${byRule.size} rule(s):\n`,
    );
    const maxPerRule = args.verbose ? Infinity : 10;
    for (const [ruleId, list] of byRule.entries()) {
      console.log(`  [${ruleId}] (${list.length})`);
      for (const v of list.slice(0, maxPerRule)) {
        console.log(`    - ${v.file}:${v.line} — ${v.message}`);
      }
      if (list.length > maxPerRule) {
        console.log(
          `    ... and ${list.length - maxPerRule} more (run with --verbose to list all)`,
        );
      }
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
