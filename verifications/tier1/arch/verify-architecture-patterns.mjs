#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-architecture-patterns.mjs
 *
 * Deterministic Tier 1 AST architecture pattern guard for LedgerSplit.
 * Uses TypeScript's Compiler API (already installed in devDependencies) — zero LLM calls.
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-architecture-patterns.mjs [--root=.] [--json] [--verbose] [--rule=<ruleId>] [--path=<prefix1,prefix2>]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([".ts", ".tsx"]);

const HTTP_STATUS_CODES = new Set([
  400, 401, 403, 404, 409, 422, 429, 500, 503,
]);

const BANNED_VERB_PREFIX_RE = /^(append|fetch|load|build)(?:[A-Z]|$)/i;
const NON_SCOPED_DELETE_RE = /^delete(?!By[A-Z])[A-Z][A-Za-z0-9]*$/;
const REDUNDANT_CRUD_VERB_RE =
  /^(get|list|create|update|delete|remove)([A-Z][A-Za-z0-9]*)$/;

const MAX_CONTROLLER_OR_SERVICE_WARN_LINES = 500;
const MAX_CONTROLLER_OR_SERVICE_LINES = 750;
const MAX_UTILS_WARN_LINES = 450;
const MAX_UTILS_LINES = 650;
const MAX_SUPABASE_MOCK_WARN_LINES = 600;
const MAX_SUPABASE_MOCK_LINES = 950;
const MAX_UI_PRIMITIVE_WARN_LINES = 350;
const MAX_UI_PRIMITIVE_LINES = 500;
const MAX_COMPONENT_WARN_LINES = 450;
const MAX_COMPONENT_LINES = 650;
const MAX_COMPONENTS_PER_FILE = 2;

function getComponentLineLimits(rel) {
  if (rel.startsWith("src/components/ui/")) {
    return {
      warn: MAX_UI_PRIMITIVE_WARN_LINES,
      max: MAX_UI_PRIMITIVE_LINES,
      kind: "UI primitive",
    };
  }
  return {
    warn: MAX_COMPONENT_WARN_LINES,
    max: MAX_COMPONENT_LINES,
    kind: "Component",
  };
}

function getModuleLineLimits(rel, isUtilsFile) {
  if (
    rel.startsWith("src/lib/supabase/mock") &&
    rel.endsWith(".ts")
  ) {
    return {
      warn: MAX_SUPABASE_MOCK_WARN_LINES,
      max: MAX_SUPABASE_MOCK_LINES,
      kind: "Supabase mock module",
    };
  }
  if (isUtilsFile) {
    return {
      warn: MAX_UTILS_WARN_LINES,
      max: MAX_UTILS_LINES,
      kind: "Utility module",
    };
  }
  return {
    warn: MAX_CONTROLLER_OR_SERVICE_WARN_LINES,
    max: MAX_CONTROLLER_OR_SERVICE_LINES,
    kind: "File",
  };
}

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
    if (
      ts.isCallExpression(cur) &&
      cur.arguments.length >= 1 &&
      ((ts.isIdentifier(cur.expression) &&
        (cur.expression.text === "memo" ||
          cur.expression.text === "forwardRef")) ||
        (ts.isPropertyAccessExpression(cur.expression) &&
          ts.isIdentifier(cur.expression.expression) &&
          cur.expression.expression.text === "React" &&
          (cur.expression.name.text === "memo" ||
            cur.expression.name.text === "forwardRef")))
    ) {
      cur = cur.arguments[0];
      continue;
    }
    break;
  }
  return cur;
}

function getDtoTypeMembers(decl) {
  if (!decl) return [];
  if (ts.isInterfaceDeclaration(decl)) return Array.from(decl.members);
  if (ts.isTypeAliasDeclaration(decl)) {
    if (ts.isTypeLiteralNode(decl.type)) return Array.from(decl.type.members);
    if (ts.isIntersectionTypeNode(decl.type)) {
      const out = [];
      for (const t of decl.type.types) {
        if (ts.isTypeLiteralNode(t)) out.push(...t.members);
      }
      return out;
    }
  }
  return [];
}

function nodeContainsJsx(node) {
  let found = false;
  function walk(n) {
    if (found || !n) return;
    if (
      ts.isJsxElement(n) ||
      ts.isJsxSelfClosingElement(n) ||
      ts.isJsxFragment(n)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(n, walk);
  }
  walk(node);
  return found;
}
const NEXT_APP_RESERVED_FILES = new Set([
  "page.tsx",
  "layout.tsx",
  "loading.tsx",
  "error.tsx",
  "global-error.tsx",
  "not-found.tsx",
  "template.tsx",
  "default.tsx",
  "route.ts",
]);
const ALLOWED_DTO_SUFFIX_RE = /(?:Output|Request|Resource|Response)$/;
const FORBIDDEN_LOCAL_HELPER_TYPE_SUFFIX_RE =
  /(?:Request|Response|Resource|Output|Dto|DTO|Entity|Row)$/;
const KEBAB_SEGMENT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KEBAB_FILENAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:ts|tsx)$/;
const KEBAB_CONTROLLER_FILENAME_RE =
  /^[a-z0-9]+(?:-[a-z0-9]+)*\.controller\.ts$/;
const KEBAB_SERVICE_FILENAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.service\.ts$/;
const SHARED_CROSS_CUTTING_SERVICES = new Set([
  "session",
  "users",
  "transactions",
  "group-members",
]);

const SERVER_UI_FORMATTER_MODULES = new Set([
  "@/utils/money",
  "@/utils/formatters",
]);

const HTTP_MIDDLEWARE_ONLY_MODULES = new Set(["@/lib/security/rate-limit"]);

function isBackendDtoConsumer(rel) {
  return (
    rel.startsWith("src/controllers/") ||
    rel.startsWith("src/services/") ||
    rel.startsWith("src/app/api/")
  );
}

function isClientDtoConsumer(rel) {
  return (
    (rel.startsWith("src/app/") && !rel.startsWith("src/app/api/")) ||
    rel.startsWith("src/components/")
  );
}

function isForbiddenDtoImport(specifier, resolvedRel) {
  if (
    specifier === "react" ||
    specifier.startsWith("react/") ||
    specifier === "react-dom" ||
    specifier.startsWith("react-dom/") ||
    specifier === "next" ||
    specifier.startsWith("next/") ||
    specifier === "lucide-react"
  ) {
    return true;
  }
  if (resolvedRel) {
    if (
      resolvedRel.startsWith("src/components/") ||
      (resolvedRel.startsWith("src/app/") &&
        !resolvedRel.startsWith("src/app/api/"))
    ) {
      return true;
    }
  }
  return false;
}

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
      CODE_EXTENSIONS.has(path.extname(entry.name))
    ) {
      out.push(full);
    }
  }
  return out;
}

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).replace(/\\/g, "/");
}

function resolveLocalImportRel(rootDir, srcDir, fromFullPath, spec) {
  let baseTarget = null;
  if (spec.startsWith("@/")) {
    baseTarget = path.join(srcDir, spec.slice(2));
  } else if (spec.startsWith("./") || spec.startsWith("../")) {
    baseTarget = path.resolve(path.dirname(fromFullPath), spec);
  } else {
    return null;
  }

  const candidates = [
    baseTarget,
    `${baseTarget}.ts`,
    `${baseTarget}.tsx`,
    path.join(baseTarget, "index.ts"),
    path.join(baseTarget, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return toPosixRel(rootDir, candidate);
    }
  }
  return null;
}

function functionTouchesDbOrIo(sf, fnDecl, localFnMap, visited = new Set()) {
  if (!fnDecl?.body) return false;
  const name = fnDecl.name?.text;
  if (name) {
    if (visited.has(name)) return false;
    visited.add(name);
  }
  const text = fnDecl.body.getText(sf);
  if (
    /\b(?:authSession|supabase)\b|\.rpc\s*\(|\bfetch\s*\(/.test(text) ||
    /(?<!\b(?:Buffer|Array|Uint8Array|Int8Array|Uint16Array|Uint32Array|Float32Array|Float64Array|BigInt64Array|BigUint64Array|Set|Map|Object))\.from\s*\(/.test(
      text,
    )
  ) {
    return true;
  }
  for (const [helperName, helperDecl] of localFnMap.entries()) {
    if (
      helperName !== name &&
      new RegExp(`\\b${helperName}\\s*\\(`).test(text)
    ) {
      if (functionTouchesDbOrIo(sf, helperDecl, localFnMap, visited)) {
        return true;
      }
    }
  }
  return false;
}

function countExternalIdentifierRefs(sf, fnDecl, targetName) {
  let count = 0;
  function walk(node) {
    if (node === fnDecl) return;
    if (ts.isIdentifier(node) && node.text === targetName) {
      const parent = node.parent;
      const isPropertyKey =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isMethodDeclaration(parent) && parent.name === node) ||
        (ts.isPropertySignature(parent) && parent.name === node);
      if (!isPropertyKey) {
        count += 1;
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);
  return count;
}

function normalizeTokenStream(text) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true);
  scanner.setText(text);
  const tokens = [];
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) {
    tokens.push(scanner.getTokenText());
  }
  return tokens.join(" ");
}

function normalizeFunctionBody(sf, fnNode) {
  if (!fnNode.body) return "";
  return normalizeTokenStream(fnNode.body.getText(sf));
}

function collectDuplicateBlockCandidates(sf, fnDecl, rel, out) {
  if (!fnDecl.body || !fnDecl.name) return;
  const fnName = fnDecl.name.text;
  const minNormalizedLen = 120;

  function isInlineControllerZodChunk(rawText) {
    if (!rel.startsWith("src/controllers/")) return false;
    // Exempt inline z.object(...) / z.* schema declarations & safeParse blocks in controllers (SCN-180)
    return /\bz\s*\.\s*(?:object|string|number|boolean|array|enum|union|discriminatedUnion|record|coerce|nativeEnum)\s*\(/.test(
      rawText,
    );
  }

  function recordChunk(startPos, endPos, rawText) {
    if (isInlineControllerZodChunk(rawText)) return;
    const normalized = normalizeTokenStream(rawText);
    if (normalized.length < minNormalizedLen) return;
    const startLine = sf.getLineAndCharacterOfPosition(startPos).line + 1;
    const endLine = sf.getLineAndCharacterOfPosition(endPos).line + 1;
    out.push({
      file: rel,
      fnName,
      startPos,
      endPos,
      startLine,
      lineCount: endLine - startLine + 1,
      normalized,
    });
  }

  function visitBlock(node) {
    if (ts.isBlock(node)) {
      const stmts = node.statements;
      if (stmts.length >= 3) {
        recordChunk(node.getStart(sf), node.getEnd(), node.getText(sf));
        for (let i = 0; i <= stmts.length - 3; i += 1) {
          const first = stmts[i];
          const last = stmts[i + 2];
          const sliceText = sf
            .getFullText()
            .slice(first.getStart(sf), last.getEnd());
          recordChunk(first.getStart(sf), last.getEnd(), sliceText);
        }
      }
    }
    ts.forEachChild(node, visitBlock);
  }

  visitBlock(fnDecl.body);
}

function getDomainNounVariants(domainSlug) {
  if (!domainSlug) return new Set();
  const camel = kebabToCamel(domainSlug);
  const pascal = camel.charAt(0).toUpperCase() + camel.slice(1);
  const variants = new Set([pascal]);
  if (pascal.endsWith("ies") && pascal.length > 3) {
    variants.add(`${pascal.slice(0, -3)}y`);
  } else if (pascal.endsWith("s") && pascal.length > 1) {
    variants.add(pascal.slice(0, -1));
  } else {
    variants.add(`${pascal}s`);
  }
  return variants;
}

function camelToKebab(str) {
  return str.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function findMatchingSubResourceService(
  domainSlug,
  subNoun,
  serviceDomainSlugs,
) {
  const subKebab = camelToKebab(subNoun);
  const baseSingular = domainSlug.endsWith("s")
    ? domainSlug.slice(0, -1)
    : domainSlug;
  const candidatePrefixes = [domainSlug, baseSingular];

  for (const svcSlug of serviceDomainSlugs) {
    if (svcSlug === domainSlug) continue;
    if (getDomainNounVariants(svcSlug).has(subNoun)) {
      return svcSlug;
    }
    for (const prefix of candidatePrefixes) {
      if (svcSlug === `${prefix}-${subKebab}`) {
        return svcSlug;
      }
    }
  }
  return null;
}

function getCrudVerbViolation(
  name,
  label,
  domainSlug,
  expectedExportName,
  options = {},
) {
  const bannedMatch = BANNED_VERB_PREFIX_RE.exec(name);
  if (bannedMatch) {
    const banned = bannedMatch[1].toLowerCase();
    return `${label} "${name}" uses banned verb "${banned}" (ADR-0011 #11); use standard CRUD verbs (get, list, create, update, remove).`;
  }

  if (domainSlug && domainSlug !== "transactions") {
    if (name === "delete") {
      return `${label} "delete" on "${expectedExportName}" uses the JS reserved keyword "delete" (ADR-0011 #11); rename to "remove" so function and export names match.`;
    }
    const crudMatch = REDUNDANT_CRUD_VERB_RE.exec(name);
    if (crudMatch) {
      const [, verb, noun] = crudMatch;
      const normalizedVerb = verb === "delete" ? "remove" : verb;
      const domainNouns = getDomainNounVariants(domainSlug);
      if (domainNouns.has(noun)) {
        return `${label} "${name}" repeats the domain noun on "${expectedExportName}" (ADR-0011 #11); rename to "${normalizedVerb}".`;
      }
      if (options.isController && options.serviceDomainSlugs) {
        const subService = findMatchingSubResourceService(
          domainSlug,
          noun,
          options.serviceDomainSlugs,
        );
        if (subService) {
          return `${label} "${name}" handles sub-resource "${subService}" inside "${domainSlug}.controller.ts" (ADR-0011 modularity); move it to "${subService}.controller.ts" as "${normalizedVerb}".`;
        }
      }
    }
    if (NON_SCOPED_DELETE_RE.test(name)) {
      return `${label} "${name}" on "${expectedExportName}" uses a non-standard delete name (ADR-0011 #11); rename to "remove" (or "deleteBy...") or move to its owning domain.`;
    }
  }

  return null;
}

function kebabToCamel(str) {
  return str.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

function scanComments(sourceFile) {
  const seen = new Map();
  const text = sourceFile.getFullText();

  const recordRange = (pos, end) => {
    if (seen.has(pos)) return;
    const { line } = sourceFile.getLineAndCharacterOfPosition(pos);
    const preview = text.slice(pos, end).replace(/\s+/g, " ").slice(0, 60);
    seen.set(pos, { line: line + 1, preview });
  };

  const recordRanges = (ranges) => {
    if (!ranges) return;
    for (const r of ranges) {
      recordRange(r.pos, r.end);
    }
  };

  function walk(node) {
    recordRanges(ts.getLeadingCommentRanges(text, node.pos));
    recordRanges(ts.getTrailingCommentRanges(text, node.end));
    if (ts.isBlock(node) && node.statements.length === 0) {
      const openBracePos = node.getStart(sourceFile);
      recordRanges(ts.getLeadingCommentRanges(text, openBracePos + 1));
      recordRanges(ts.getTrailingCommentRanges(text, openBracePos + 1));
    }
    if (ts.isJsxExpression(node) && !node.expression) {
      const innerStart = node.getStart(sourceFile) + 1;
      recordRanges(ts.getLeadingCommentRanges(text, innerStart));
      recordRanges(ts.getTrailingCommentRanges(text, innerStart));
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  if (sourceFile.endOfFileToken) {
    recordRanges(
      ts.getLeadingCommentRanges(text, sourceFile.endOfFileToken.pos),
    );
  }

  return Array.from(seen.values()).sort((a, b) => a.line - b.line);
}

function walkCssFiles(dir, out = []) {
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
      walkCssFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".css")) {
      out.push(full);
    }
  }
  return out;
}

function scanCssComments(cssText) {
  const comments = [];
  let i = 0;
  let line = 1;
  while (i < cssText.length) {
    const ch = cssText[i];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < cssText.length) {
        if (cssText[i] === "\\") {
          i += 2;
          continue;
        }
        if (cssText[i] === "\n") line += 1;
        if (cssText[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "/" && cssText[i + 1] === "*") {
      const start = i;
      const startLine = line;
      i += 2;
      while (i < cssText.length) {
        if (cssText[i] === "\n") line += 1;
        if (cssText[i] === "*" && cssText[i + 1] === "/") {
          i += 2;
          break;
        }
        i += 1;
      }
      const preview = cssText.slice(start, i).replace(/\s+/g, " ").slice(0, 60);
      comments.push({ line: startLine, preview });
      continue;
    }
    if (ch === "\n") line += 1;
    i += 1;
  }
  return comments;
}

function getLine(sourceFile, node) {
  const { line } = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  );
  return line + 1;
}

function hasExportModifier(node) {
  return Boolean(
    node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
  );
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

function isSimplePrimitiveTypeNode(typeNode) {
  if (!typeNode) return true;
  if (
    typeNode.kind === ts.SyntaxKind.StringKeyword ||
    typeNode.kind === ts.SyntaxKind.NumberKeyword ||
    typeNode.kind === ts.SyntaxKind.BooleanKeyword ||
    typeNode.kind === ts.SyntaxKind.NullKeyword ||
    typeNode.kind === ts.SyntaxKind.UndefinedKeyword ||
    typeNode.kind === ts.SyntaxKind.LiteralType
  ) {
    return true;
  }
  if (ts.isUnionTypeNode(typeNode)) {
    return typeNode.types.every(isSimplePrimitiveTypeNode);
  }
  if (ts.isTypeReferenceNode(typeNode)) {
    const name = typeNode.typeName.getText();
    // Known scalar alias types (Uuid, CurrencyCode, IsoDateString, enums, etc.)
    if (
      name === "Uuid" ||
      name === "CurrencyCode" ||
      name === "IsoDateString" ||
      name.endsWith("Status") ||
      name.endsWith("Role") ||
      name.endsWith("Type") ||
      name.endsWith("Mode") ||
      name.endsWith("Method") ||
      name.endsWith("Rail") ||
      name.endsWith("Action") ||
      name.endsWith("Category") ||
      name.endsWith("Provider")
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Computes the nesting depth of a TypeNode within DTO interfaces.
 * Depth 0 = scalar/primitive.
 * Depth 1 = array of scalars, OR flat object / *Resource containing only depth-0 scalars.
 * Depth >= 2 = array of objects with nested objects/arrays, OR object with nested object/array > 1 sub-level.
 */
function computeTypeNestingDepth(typeNode, interfaceMap, visited = new Set()) {
  if (!typeNode) return 0;
  if (isSimplePrimitiveTypeNode(typeNode)) return 0;

  if (ts.isParenthesizedTypeNode(typeNode)) {
    return computeTypeNestingDepth(typeNode.type, interfaceMap, visited);
  }

  if (ts.isUnionTypeNode(typeNode)) {
    let maxDepth = 0;
    for (const member of typeNode.types) {
      const d = computeTypeNestingDepth(member, interfaceMap, visited);
      if (d > maxDepth) maxDepth = d;
    }
    return maxDepth;
  }

  if (ts.isArrayTypeNode(typeNode)) {
    return (
      1 + computeTypeNestingDepth(typeNode.elementType, interfaceMap, visited)
    );
  }

  if (ts.isTypeReferenceNode(typeNode)) {
    const name = typeNode.typeName.getText();
    if (
      (name === "Array" || name === "ReadonlyArray") &&
      typeNode.typeArguments?.length === 1
    ) {
      return (
        1 +
        computeTypeNestingDepth(
          typeNode.typeArguments[0],
          interfaceMap,
          visited,
        )
      );
    }
    if (name === "Record") {
      return 2;
    }
    if (interfaceMap.has(name) && !visited.has(name)) {
      const nextVisited = new Set(visited);
      nextVisited.add(name);
      const decl = interfaceMap.get(name);
      if (
        ts.isTypeAliasDeclaration(decl) &&
        !ts.isTypeLiteralNode(decl.type) &&
        !ts.isIntersectionTypeNode(decl.type)
      ) {
        return computeTypeNestingDepth(decl.type, interfaceMap, nextVisited);
      }
      let maxProp = 0;
      for (const member of getDtoTypeMembers(decl)) {
        if (ts.isPropertySignature(member) && member.type) {
          const d = computeTypeNestingDepth(
            member.type,
            interfaceMap,
            nextVisited,
          );
          if (d > maxProp) maxProp = d;
        }
      }
      return 1 + maxProp;
    }
    // Unresolved non-scalar type reference (e.g., imported *Resource): treat as 1 object level
    if (
      name.endsWith("Resource") ||
      name.endsWith("Meta") ||
      name.endsWith("Summary")
    ) {
      return 1;
    }
    return 0;
  }

  if (ts.isTypeLiteralNode(typeNode)) {
    let maxProp = 0;
    for (const member of typeNode.members) {
      if (ts.isPropertySignature(member) && member.type) {
        const d = computeTypeNestingDepth(member.type, interfaceMap, visited);
        if (d > maxProp) maxProp = d;
      }
    }
    return 1 + maxProp;
  }

  return 0;
}

function hasThrowStatement(node) {
  let found = false;
  function walk(n) {
    if (found) return;
    if (ts.isThrowStatement(n)) {
      found = true;
      return;
    }
    ts.forEachChild(n, walk);
  }
  if (node) walk(node);
  return found;
}

function isRecordNotFoundInstanceCheck(expr) {
  let found = false;
  function walk(n) {
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
      ts.isIdentifier(n.right) &&
      n.right.text === "RecordNotFoundError"
    ) {
      found = true;
    }
    ts.forEachChild(n, walk);
  }
  if (expr) walk(expr);
  return found;
}

function hasRecordNotFoundRethrow(block) {
  let hasNonNotFoundRethrow = false;
  let hasGuardIf = false;
  let hasTopLevelThrow = false;

  for (const stmt of block.statements) {
    if (ts.isThrowStatement(stmt)) {
      hasTopLevelThrow = true;
      continue;
    }
    if (
      ts.isIfStatement(stmt) &&
      isRecordNotFoundInstanceCheck(stmt.expression)
    ) {
      hasGuardIf = true;
      const isNegated =
        ts.isPrefixUnaryExpression(stmt.expression) &&
        stmt.expression.operator === ts.SyntaxKind.ExclamationToken;
      if (isNegated && hasThrowStatement(stmt.thenStatement)) {
        hasNonNotFoundRethrow = true;
      } else if (stmt.elseStatement && hasThrowStatement(stmt.elseStatement)) {
        hasNonNotFoundRethrow = true;
      }
    }
  }

  return hasNonNotFoundRethrow || (hasGuardIf && hasTopLevelThrow);
}

function collectAsyncLocalStorageTypeNames(sf) {
  const names = new Set();
  function walk(n) {
    if (
      (ts.isNewExpression(n) || ts.isTypeReferenceNode(n)) &&
      ts.isIdentifier(n.expression ?? n.typeName) &&
      (n.expression ?? n.typeName).text === "AsyncLocalStorage" &&
      n.typeArguments?.length
    ) {
      for (const arg of n.typeArguments) {
        if (ts.isTypeReferenceNode(arg) && ts.isIdentifier(arg.typeName)) {
          names.add(arg.typeName.text);
        }
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(sf);
  return names;
}

function isSessionCachePlumbingType(node, alsTypeNames) {
  const isExported = Boolean(
    node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
  );
  if (!isExported && alsTypeNames.has(node.name.text)) {
    return true;
  }
  if (
    ts.isTypeAliasDeclaration(node) &&
    ts.isTypeReferenceNode(node.type) &&
    ts.isIdentifier(node.type.typeName) &&
    node.type.typeName.text.endsWith("Client")
  ) {
    return true;
  }
  return false;
}

function unwrapParens(expr) {
  let cur = expr;
  while (cur && ts.isParenthesizedExpression(cur)) {
    cur = cur.expression;
  }
  return cur;
}

function isSilentFallbackExpr(expr) {
  const unwrapped = unwrapParens(expr);
  if (!unwrapped) return true;
  if (
    unwrapped.kind === ts.SyntaxKind.NullKeyword ||
    unwrapped.kind === ts.SyntaxKind.FalseKeyword ||
    unwrapped.kind === ts.SyntaxKind.UndefinedKeyword
  ) {
    return true;
  }
  if (
    ts.isObjectLiteralExpression(unwrapped) &&
    unwrapped.properties.length === 0
  ) {
    return true;
  }
  if (
    ts.isArrayLiteralExpression(unwrapped) &&
    unwrapped.elements.length === 0
  ) {
    return true;
  }
  // Object.freeze([]) / Object.freeze({}) / new Array() / Array()
  if (ts.isCallExpression(unwrapped)) {
    if (
      ts.isPropertyAccessExpression(unwrapped.expression) &&
      ts.isIdentifier(unwrapped.expression.expression) &&
      unwrapped.expression.expression.text === "Object" &&
      unwrapped.expression.name.text === "freeze" &&
      unwrapped.arguments.length >= 1 &&
      isSilentFallbackExpr(unwrapped.arguments[0])
    ) {
      return true;
    }
    if (
      ts.isIdentifier(unwrapped.expression) &&
      unwrapped.expression.text === "Array" &&
      unwrapped.arguments.length === 0
    ) {
      return true;
    }
  }
  if (
    ts.isNewExpression(unwrapped) &&
    ts.isIdentifier(unwrapped.expression) &&
    unwrapped.expression.text === "Array" &&
    (!unwrapped.arguments || unwrapped.arguments.length === 0)
  ) {
    return true;
  }
  if (ts.isConditionalExpression(unwrapped)) {
    const leftText = unwrapped.whenTrue.getText().trim();
    const rightText = unwrapped.whenFalse.getText().trim();
    if (leftText === rightText) {
      return true;
    }
  }
  return false;
}

function isSilentStatement(stmt) {
  if (ts.isEmptyStatement(stmt)) return true;
  if (ts.isReturnStatement(stmt)) {
    return isSilentFallbackExpr(stmt.expression);
  }
  if (ts.isExpressionStatement(stmt)) {
    const expr = unwrapParens(stmt.expression);
    if (
      ts.isVoidExpression(expr) &&
      ts.isIdentifier(unwrapParens(expr.expression))
    ) {
      return true;
    }
    if (
      ts.isBinaryExpression(expr) &&
      expr.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      isSilentFallbackExpr(expr.right)
    ) {
      return true;
    }
  }
  return false;
}

function isConsoleCallStatement(stmt) {
  if (!ts.isExpressionStatement(stmt)) return false;
  const expr = stmt.expression;
  return (
    ts.isCallExpression(expr) &&
    ts.isPropertyAccessExpression(expr.expression) &&
    ts.isIdentifier(expr.expression.expression) &&
    expr.expression.expression.text === "console"
  );
}

function isSilentCatchBlock(block) {
  if (!block || !ts.isBlock(block)) return false;
  if (hasRecordNotFoundRethrow(block)) return false;
  if (block.statements.length === 0) return true;
  if (block.statements.every((stmt) => isSilentStatement(stmt))) return true;
  // Also treat `catch { console.*; return []/null/undefined/false/{}; }` as silent catch
  const hasReturnFallback = block.statements.some(
    (stmt) => ts.isReturnStatement(stmt) && isSilentStatement(stmt),
  );
  if (
    hasReturnFallback &&
    block.statements.every(
      (stmt) => isSilentStatement(stmt) || isConsoleCallStatement(stmt),
    )
  ) {
    return true;
  }
  return false;
}

function containsClientFetchCall(node) {
  let found = false;
  function walk(n) {
    if (found) return;
    if (ts.isCallExpression(n)) {
      const callee = unwrapParens(n.expression);
      if (
        callee &&
        ts.isIdentifier(callee) &&
        (callee.text === "fetch" ||
          callee.text === "fetchJson" ||
          callee.text === "fetchJsonOrEmptyList" ||
          callee.text === "fetchJsonOrNull")
      ) {
        found = true;
        return;
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(node);
  return found;
}

function isSilentCatchCallback(fnNode) {
  if (!fnNode) return false;
  if (ts.isArrowFunction(fnNode) || ts.isFunctionExpression(fnNode)) {
    if (ts.isBlock(fnNode.body)) {
      return isSilentCatchBlock(fnNode.body);
    }
    return isSilentFallbackExpr(fnNode.body);
  }
  return false;
}

function isNullCheckCondition(expr, identName) {
  if (!expr) return false;
  if (
    ts.isPrefixUnaryExpression(expr) &&
    expr.operator === ts.SyntaxKind.ExclamationToken &&
    ts.isIdentifier(expr.operand) &&
    expr.operand.text === identName
  ) {
    return true;
  }
  return false;
}

function isEmptyArrayCheck(expr) {
  if (!expr) return false;
  const text = expr.getText().trim();
  // Standalone x.length === 0
  if (/^[A-Za-z_$][\w$.]*\.length\s*===?\s*0$/.test(text)) {
    return true;
  }
  // !x || x.length === 0
  if (
    ts.isBinaryExpression(expr) &&
    expr.operatorToken.kind === ts.SyntaxKind.BarBarToken
  ) {
    const leftText = expr.left.getText().trim();
    const rightText = expr.right.getText().trim();
    if (leftText.startsWith("!") && /\.length\s*===?\s*0\b/.test(rightText)) {
      return true;
    }
  }
  return false;
}

function containsDbOrServiceCall(node) {
  let found = false;
  function visit(n) {
    if (found) return;
    if (ts.isCallExpression(n)) {
      const exprText = n.expression.getText();
      if (
        exprText.endsWith(".from") ||
        exprText.endsWith(".rpc") ||
        exprText.includes("supabase.") ||
        /Service\.\w+$/.test(exprText) ||
        /^(?:list|get|create|update|delete)[A-Z]\w*$/.test(exprText)
      ) {
        found = true;
        return;
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(node);
  return found;
}

function matchesPathPrefix(fileRel, prefixes) {
  if (!prefixes || prefixes.length === 0) return true;
  const normFile = fileRel.replace(/\\/g, "/").replace(/^\.\//, "");
  return prefixes.some((prefix) => normFile.startsWith(prefix));
}

export function runArchitecturePatternAudit(rootDir, options = {}) {
  const violations = [];
  const warnings = [];
  const add = (ruleId, file, line, message) => {
    violations.push({ ruleId, file, line, message });
  };
  const addWarning = (ruleId, file, line, message) => {
    warnings.push({ ruleId, file, line, severity: "warning", message });
  };

  const srcDir = path.join(rootDir, "src");
  const controllersDir = path.join(srcDir, "controllers");
  const servicesDir = path.join(srcDir, "services");
  const dtoDir = path.join(srcDir, "dto");

  // Rule 14a: Forbidden paths (src/controllers/pagination.ts & src/services/engines/)
  const paginationFile = path.join(controllersDir, "pagination.ts");
  if (fs.existsSync(paginationFile)) {
    add(
      "no-controller-pagination-or-engines",
      "src/controllers/pagination.ts",
      1,
      "src/controllers/pagination.ts is forbidden (ADR-0011 #16); execute pagination at the DB/service query layer and move helpers out of src/controllers/.",
    );
  }

  const enginesDir = path.join(servicesDir, "engines");
  if (fs.existsSync(enginesDir)) {
    add(
      "no-controller-pagination-or-engines",
      "src/services/engines",
      1,
      "src/services/engines/ is forbidden (ADR-0011 #17); delete unused engine code and keep required business logic directly in its owning service.",
    );
  }

  // Collect all DTO interfaces and declarations first for cross-interface depth & server-anchoring checks
  const dtoInterfaceMap = new Map();
  const dtoSourceFiles = [];
  const dtoFileSet = new Set();
  const dtoDeclsByKey = new Map(); // "rel::name" -> { rel, name, line, nodes: Node[], fileImports: Map, isExported: boolean, isTypeDecl: boolean }
  const dtoExportedSymbolsByFile = new Map(); // rel -> Set<name>
  const dtoReexports = []; // { fromRel, exportName, targetRel, origName }
  const dtoStarReexports = []; // { fromRel, targetRel }
  const dtoFileImports = new Map(); // rel -> Set<targetDtoRel>

  for (const fullPath of walkTsFiles(dtoDir)) {
    const sf = parseSourceFile(fullPath);
    const rel = toPosixRel(rootDir, fullPath);
    dtoSourceFiles.push({ sf, rel, fullPath });
    dtoFileSet.add(rel);
    const exportedSyms = new Set();
    dtoExportedSymbolsByFile.set(rel, exportedSyms);
    const fileImports = new Map(); // localName -> { targetRel, origName }
    const targetDtoFiles = new Set();
    dtoFileImports.set(rel, targetDtoFiles);

    for (const stmt of sf.statements) {
      if (
        (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
        stmt.moduleSpecifier &&
        ts.isStringLiteral(stmt.moduleSpecifier)
      ) {
        const spec = stmt.moduleSpecifier.text;
        const resolved = resolveLocalImportRel(rootDir, srcDir, fullPath, spec);
        if (isForbiddenDtoImport(spec, resolved)) {
          add(
            "dto-naming-and-purity",
            rel,
            getLine(sf, stmt),
            `DTO module "${rel}" imports UI/framework dependency "${spec}"; DTOs in src/dto/ must stay pure server-anchored data contracts.`,
          );
        }
        if (resolved && resolved.startsWith("src/dto/")) {
          targetDtoFiles.add(resolved);
          if (
            ts.isImportDeclaration(stmt) &&
            stmt.importClause?.namedBindings &&
            ts.isNamedImports(stmt.importClause.namedBindings)
          ) {
            for (const elem of stmt.importClause.namedBindings.elements) {
              const origName = elem.propertyName?.text ?? elem.name.text;
              fileImports.set(elem.name.text, {
                targetRel: resolved,
                origName,
              });
            }
          } else if (ts.isExportDeclaration(stmt)) {
            if (!stmt.exportClause) {
              dtoStarReexports.push({ fromRel: rel, targetRel: resolved });
            } else if (ts.isNamedExports(stmt.exportClause)) {
              for (const elem of stmt.exportClause.elements) {
                const origName = elem.propertyName?.text ?? elem.name.text;
                const exportName = elem.name.text;
                exportedSyms.add(exportName);
                dtoReexports.push({
                  fromRel: rel,
                  exportName,
                  targetRel: resolved,
                  origName,
                });
              }
            }
          }
        }
      }

      if (ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) {
        dtoInterfaceMap.set(stmt.name.text, stmt);
      }

      const recordDecl = (name, node, isExported, isTypeDecl) => {
        const key = `${rel}::${name}`;
        let entry = dtoDeclsByKey.get(key);
        if (!entry) {
          entry = {
            rel,
            name,
            line: getLine(sf, node),
            nodes: [],
            fileImports,
            isExported: false,
            isTypeDecl: false,
          };
          dtoDeclsByKey.set(key, entry);
        }
        entry.nodes.push(node);
        if (isExported) {
          entry.isExported = true;
          exportedSyms.add(name);
        }
        if (isTypeDecl) {
          entry.isTypeDecl = true;
          entry.line = getLine(sf, node);
        }
      };

      if (
        (ts.isInterfaceDeclaration(stmt) ||
          ts.isTypeAliasDeclaration(stmt) ||
          ts.isEnumDeclaration(stmt)) &&
        stmt.name
      ) {
        recordDecl(stmt.name.text, stmt, hasExportModifier(stmt), true);
      } else if (ts.isVariableStatement(stmt)) {
        const exported = hasExportModifier(stmt);
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) {
            recordDecl(decl.name.text, decl, exported, false);
          }
        }
      }
    }
  }

  // Audit DTO files (Rules 8, 9, 12)
  for (const { sf, rel } of dtoSourceFiles) {
    const domainBase = path.basename(rel, ".ts");
    if (domainBase === "index") continue;

    for (const stmt of sf.statements) {
      if (
        (ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) &&
        stmt.name
      ) {
        const dtoName = stmt.name.text;
        if (!ALLOWED_DTO_SUFFIX_RE.test(dtoName)) {
          add(
            "dto-naming-and-purity",
            rel,
            getLine(sf, stmt),
            `DTO "${dtoName}" must end with Request, Output, Resource, or Response (inline sub-objects/arrays directly on the parent interface instead of separate Item/Params/Data types).`,
          );
        }
        if (ts.isInterfaceDeclaration(stmt)) {
          for (const member of stmt.members) {
            if (
              ts.isPropertySignature(member) &&
              member.type &&
              ts.isFunctionTypeNode(member.type)
            ) {
              add(
                "dto-naming-and-purity",
                rel,
                getLine(sf, member),
                `DTO property "${dtoName}.${member.name.getText(sf)}" uses a function/callback type; DTOs must be pure data contracts.`,
              );
            } else if (
              ts.isMethodSignature(member) ||
              ts.isCallSignatureDeclaration(member)
            ) {
              add(
                "dto-naming-and-purity",
                rel,
                getLine(sf, member),
                `DTO "${dtoName}" declares a method/call signature; DTOs must be pure data contracts.`,
              );
            }
          }
        } else if (
          ts.isTypeAliasDeclaration(stmt) &&
          ts.isTypeLiteralNode(stmt.type)
        ) {
          for (const member of stmt.type.members) {
            if (
              (ts.isPropertySignature(member) &&
                member.type &&
                ts.isFunctionTypeNode(member.type)) ||
              ts.isMethodSignature(member) ||
              ts.isCallSignatureDeclaration(member)
            ) {
              add(
                "dto-naming-and-purity",
                rel,
                getLine(sf, member),
                `DTO "${dtoName}" uses a function/method signature; DTOs must be pure data contracts.`,
              );
            }
          }
        }
      }

      // Rule 8 & 9 & 12b: Inspect *Resource interfaces and type aliases
      if (
        (ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) &&
        stmt.name.text.endsWith("Resource")
      ) {
        const resName = stmt.name.text;
        for (const member of getDtoTypeMembers(stmt)) {
          if (!ts.isPropertySignature(member) || !member.type) continue;
          const propName = member.name.getText(sf);
          const typeText = member.type.getText(sf).trim();
          const line = getLine(sf, member);

          // Rule 8: No raw JSONB / Record<string, unknown> / Json / unknown
          if (
            /\bRecord<\s*string\s*,\s*unknown\s*>/.test(typeText) ||
            typeText === "unknown" ||
            typeText === "Json" ||
            /\bunknown\b/.test(typeText)
          ) {
            add(
              "no-raw-jsonb-in-resource",
              rel,
              line,
              `${resName}.${propName} leaks untyped "${typeText}" (ADR-0011 #9); expose explicit typed fields only.`,
            );
          }

          // Rule 9: Max 1 sub-level nesting inside *Resource
          const depth = computeTypeNestingDepth(member.type, dtoInterfaceMap);
          if (depth > 2) {
            add(
              "max-one-sublevel-resource",
              rel,
              line,
              `${resName}.${propName} nests deeper than 1 sub-level (depth=${depth}, type="${typeText}") (ADR-0011 #10).`,
            );
          }

          // Rule 12b: No god-resource embedding sibling *Resource[] arrays
          const resourceArrMatch = typeText.match(
            /\b([A-Z][A-Za-z0-9]*Resource)\s*\[\]/,
          );
          if (resourceArrMatch) {
            const embeddedName = resourceArrMatch[1];
            const isSameDomain = embeddedName
              .toLowerCase()
              .includes(domainBase.replace(/-/g, "").replace(/s$/, ""));
            if (!isSameDomain) {
              add(
                "lightweight-meta-and-no-god-resource",
                rel,
                line,
                `${resName}.${propName} embeds sibling resource array "${embeddedName}[]" (ADR-0011 #13); split into separate focused endpoints.`,
              );
            }
          }
        }
      }

      // Rule 8b: Verify createTransformer<TSource, TTarget>(name, spec) maps every declared property of TTarget
      function checkTransformers(node) {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "createTransformer"
        ) {
          if (!node.typeArguments || node.typeArguments.length !== 2) {
            add(
              "transformer-incomplete-mapping",
              rel,
              getLine(sf, node),
              `createTransformer(...) must declare 2 explicit type arguments <TSource, TTarget>.`,
            );
          } else if (
            node.arguments.length < 2 ||
            !ts.isObjectLiteralExpression(
              unwrapServiceContainer(node.arguments[1]),
            )
          ) {
            add(
              "transformer-incomplete-mapping",
              rel,
              getLine(sf, node),
              `createTransformer(...) argument 2 must be an inline object literal mapping spec (out-of-line variable references are forbidden).`,
            );
          } else {
            const targetTypeNode = node.typeArguments[1];
            const targetName = ts.isTypeReferenceNode(targetTypeNode)
              ? targetTypeNode.typeName.getText(sf)
              : null;
            const targetDecl = targetName
              ? dtoInterfaceMap.get(targetName)
              : null;
            if (!targetDecl) {
              add(
                "transformer-incomplete-mapping",
                rel,
                getLine(sf, node),
                `createTransformer target type "${targetName ?? targetTypeNode.getText(sf)}" could not be resolved to an interface or type alias in src/dto/.`,
              );
            } else {
              const specObj = unwrapServiceContainer(node.arguments[1]);
              let spreadProp = null;
              const findSpread = (n) => {
                if (spreadProp) return;
                if (ts.isSpreadAssignment(n)) {
                  spreadProp = n;
                  return;
                }
                ts.forEachChild(n, findSpread);
              };
              findSpread(specObj);
              if (spreadProp) {
                add(
                  "transformer-incomplete-mapping",
                  rel,
                  getLine(sf, spreadProp),
                  `createTransformer for "${targetName}" uses object spread ("..."), which can leak internal entity fields or bypass explicit property mapping.`,
                );
              } else {
                const mappedKeys = new Set();
                for (const prop of specObj.properties) {
                  if (
                    (ts.isPropertyAssignment(prop) ||
                      ts.isShorthandPropertyAssignment(prop) ||
                      ts.isMethodDeclaration(prop)) &&
                    prop.name
                  ) {
                    const key =
                      ts.isIdentifier(prop.name) ||
                      ts.isStringLiteral(prop.name)
                        ? prop.name.text
                        : prop.name.getText(sf);
                    mappedKeys.add(key);
                  }
                }
                for (const member of getDtoTypeMembers(targetDecl)) {
                  if (!ts.isPropertySignature(member) || !member.name) continue;
                  const key =
                    ts.isIdentifier(member.name) ||
                    ts.isStringLiteral(member.name)
                      ? member.name.text
                      : member.name.getText(sf);
                  if (!mappedKeys.has(key)) {
                    add(
                      "transformer-incomplete-mapping",
                      rel,
                      getLine(sf, specObj),
                      `createTransformer for "${targetName}" omits declared property "${key}" from its mapping spec, causing silent data loss at runtime.`,
                    );
                  }
                }
              }
            }
          }
        }
        ts.forEachChild(node, checkTransformers);
      }
      checkTransformers(stmt);

      // Rule 12a: Lightweight meta on ApiResponse<T, M> (structural: no arrays, *Resource types, or deep objects)
      if (
        ts.isTypeAliasDeclaration(stmt) &&
        ts.isTypeReferenceNode(stmt.type)
      ) {
        const refName = stmt.type.typeName.getText(sf);
        if (
          refName === "ApiResponse" &&
          stmt.type.typeArguments &&
          stmt.type.typeArguments.length >= 2
        ) {
          const metaArg = stmt.type.typeArguments[1];
          if (ts.isTypeLiteralNode(metaArg)) {
            for (const m of metaArg.members) {
              if (ts.isPropertySignature(m) && m.type) {
                const key = m.name.getText(sf);
                const typeText = m.type.getText(sf);
                const isArrayOrResource =
                  /\[\]|Array<|Resource\b|Entity\b/.test(typeText);
                const depth = computeTypeNestingDepth(m.type, dtoInterfaceMap);
                if (isArrayOrResource || depth > 2) {
                  add(
                    "lightweight-meta-and-no-god-resource",
                    rel,
                    getLine(sf, m),
                    `${stmt.name.text} smuggles heavy/nested payload "${key}: ${typeText}" inside ApiResponse meta (ADR-0011 #13); meta must stay strictly lightweight scalars or flat pagination metadata.`,
                  );
                }
              }
            }
          }
        }
      }
    }
  }

  // Audit all TypeScript files in src/
  const allSrcFiles = walkTsFiles(srcDir);
  const serviceDomainSlugs = new Set(
    allSrcFiles
      .map((fullPath) => toPosixRel(rootDir, fullPath))
      .filter(
        (rel) =>
          rel.startsWith("src/services/") &&
          !rel.startsWith("src/services/engines/") &&
          rel.endsWith(".service.ts"),
      )
      .map((rel) => path.basename(rel, ".service.ts")),
  );
  const controllerDomainSlugs = new Set(
    allSrcFiles
      .map((fullPath) => toPosixRel(rootDir, fullPath))
      .filter(
        (rel) =>
          rel.startsWith("src/controllers/") && rel.endsWith(".controller.ts"),
      )
      .map((rel) => path.basename(rel, ".controller.ts")),
  );
  const internalHelpers = [];
  const blockCandidates = [];
  const importedRelTargets = new Set();
  const importedByFiles = new Map();
  const importedSymbolsByTarget = new Map();
  const namespaceImportedTargets = new Set();
  const backendNamespaceImportedTargets = new Set();
  const fileNamespaceAliases = new Map(); // importerRel -> Map<aliasName, targetRel>
  const fileNamedImportBindings = new Map(); // importerRel -> Map<localName, { targetRel, origName }>
  const libExportedFunctions = [];
  const typeImportRecords = []; // { file, line, resolvedTarget, symbolName }
  const typeSymbolKindByTarget = new Map(); // resolvedRel -> Map<symbolName, "const_or_enum" | "entity">
  const typeIndexReexports = []; // { sourceRel, origName, exportName }
  const serviceTableQueries = new Map(); // rel -> Array<{ tableName, line }>
  const tableOwners = new Map(); // tableName -> Set<rel>

  function recordImportTarget(targetRel, importerRel, importStmt) {
    importedRelTargets.add(targetRel);
    let callers = importedByFiles.get(targetRel);
    if (!callers) {
      callers = new Set();
      importedByFiles.set(targetRel, callers);
    }
    callers.add(importerRel);

    if (
      importStmt &&
      ts.isImportDeclaration(importStmt) &&
      importStmt.importClause?.namedBindings
    ) {
      const nb = importStmt.importClause.namedBindings;
      if (ts.isNamespaceImport(nb)) {
        namespaceImportedTargets.add(targetRel);
        let aliasMap = fileNamespaceAliases.get(importerRel);
        if (!aliasMap) {
          aliasMap = new Map();
          fileNamespaceAliases.set(importerRel, aliasMap);
        }
        aliasMap.set(nb.name.text, targetRel);
        if (isBackendDtoConsumer(importerRel)) {
          backendNamespaceImportedTargets.add(targetRel);
        }
      } else if (ts.isNamedImports(nb)) {
        let symMap = importedSymbolsByTarget.get(targetRel);
        if (!symMap) {
          symMap = new Map();
          importedSymbolsByTarget.set(targetRel, symMap);
        }
        let bindingMap = fileNamedImportBindings.get(importerRel);
        if (!bindingMap) {
          bindingMap = new Map();
          fileNamedImportBindings.set(importerRel, bindingMap);
        }
        for (const elem of nb.elements) {
          const origName = elem.propertyName?.text ?? elem.name.text;
          bindingMap.set(elem.name.text, { targetRel, origName });
          let symCallers = symMap.get(origName);
          if (!symCallers) {
            symCallers = new Set();
            symMap.set(origName, symCallers);
          }
          symCallers.add(importerRel);
        }
      }
    }
  }
  if (fs.existsSync(rootDir)) {
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (entry.isFile() && /\.(?:ts|tsx|js|mjs|cjs)$/.test(entry.name)) {
        const cfgPath = path.join(rootDir, entry.name);
        const cfgSf = parseSourceFile(cfgPath);
        for (const stmt of cfgSf.statements) {
          if (
            (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
            stmt.moduleSpecifier &&
            ts.isStringLiteral(stmt.moduleSpecifier)
          ) {
            const resolved = resolveLocalImportRel(
              rootDir,
              srcDir,
              cfgPath,
              stmt.moduleSpecifier.text,
            );
            if (resolved) {
              recordImportTarget(resolved, toPosixRel(rootDir, cfgPath), stmt);
            }
          }
        }
      }
    }
  }
  for (const fullPath of allSrcFiles) {
    const rel = toPosixRel(rootDir, fullPath);
    const sf = parseSourceFile(fullPath);

    for (const stmt of sf.statements) {
      if (
        (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
        stmt.moduleSpecifier &&
        ts.isStringLiteral(stmt.moduleSpecifier)
      ) {
        const resolved = resolveLocalImportRel(
          rootDir,
          srcDir,
          fullPath,
          stmt.moduleSpecifier.text,
        );
        if (resolved) recordImportTarget(resolved, rel, stmt);
        if (
          resolved &&
          resolved.startsWith("src/types/") &&
          ts.isImportDeclaration(stmt) &&
          stmt.importClause?.namedBindings &&
          ts.isNamedImports(stmt.importClause.namedBindings) &&
          !rel.startsWith("src/services/") &&
          !rel.startsWith("src/dto/") &&
          !rel.startsWith("src/types/")
        ) {
          for (const elem of stmt.importClause.namedBindings.elements) {
            typeImportRecords.push({
              file: rel,
              line: getLine(sf, elem),
              resolvedTarget: resolved,
              symbolName: elem.propertyName?.text ?? elem.name.text,
            });
          }
        }
        if (
          rel === "src/types/index.ts" &&
          resolved &&
          resolved.startsWith("src/types/") &&
          ts.isExportDeclaration(stmt) &&
          stmt.exportClause &&
          ts.isNamedExports(stmt.exportClause)
        ) {
          for (const elem of stmt.exportClause.elements) {
            typeIndexReexports.push({
              sourceRel: resolved,
              origName: elem.propertyName?.text ?? elem.name.text,
              exportName: elem.name.text,
            });
          }
        }
      }
    }

    // Rule 18: No comments anywhere in src/**
    for (const comment of scanComments(sf)) {
      add(
        "no-comments",
        rel,
        comment.line,
        `Comment is forbidden in src/** (ADR-0011 #24): ${comment.preview}`,
      );
    }

    const isController =
      rel.startsWith("src/controllers/") && rel.endsWith(".controller.ts");
    const isAnyControllerFile = rel.startsWith("src/controllers/");
    const isService =
      rel.startsWith("src/services/") &&
      !rel.startsWith("src/services/engines/") &&
      rel.endsWith(".service.ts");
    const isAnyServiceFile = rel.startsWith("src/services/");
    const isUtilsFile = rel.startsWith("src/utils/");
    const isLibFile = rel.startsWith("src/lib/");

    if (rel.startsWith("src/hooks/")) {
      add(
        "no-top-level-hooks-dir",
        rel,
        1,
        "Top-level src/hooks/ is forbidden; colocate feature hooks inside src/app/<route>/hooks/.",
      );
    }

    if (
      (rel.startsWith("src/app/") || rel.startsWith("src/components/")) &&
      (path.basename(rel) === "index.ts" || path.basename(rel) === "index.tsx")
    ) {
      add(
        "no-barrel-index",
        rel,
        1,
        `Barrel file "${rel}" is forbidden; import directly from each component, hook, or util file.`,
      );
    }

    if (rel.startsWith("src/app/")) {
      const base = path.basename(rel);
      const isNextReserved = NEXT_APP_RESERVED_FILES.has(base);
      const isHookFile = /^use(?:[A-Z]|-)/.test(base) && base.endsWith(".ts");

      if (!KEBAB_FILENAME_RE.test(base)) {
        add(
          "kebab-case-filenames",
          rel,
          1,
          `Filename "${base}" under src/app/ must use kebab-case.`,
        );
      }
      const relSubDirs = rel.slice("src/app/".length).split("/").slice(0, -1);
      for (const seg of relSubDirs) {
        if (
          seg.startsWith("(") ||
          seg.startsWith("[") ||
          seg.startsWith("@") ||
          seg.startsWith("_")
        ) {
          continue;
        }
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(seg)) {
          add(
            "kebab-case-filenames",
            rel,
            1,
            `Directory segment "${seg}" under src/app/ must use kebab-case.`,
          );
        }
      }

      if (isHookFile && !rel.includes("/hooks/")) {
        add(
          "app-route-folder-structure",
          rel,
          1,
          `Hook "${base}" must live inside a hooks/ directory (not components/).`,
        );
      } else if (
        base.endsWith(".ts") &&
        !isNextReserved &&
        base !== "index.ts" &&
        !isHookFile &&
        !rel.includes("/utils/")
      ) {
        add(
          "app-route-folder-structure",
          rel,
          1,
          `Non-hook .ts file "${base}" must live inside a utils/ directory (not components/).`,
        );
      } else if (
        base.endsWith(".tsx") &&
        !isNextReserved &&
        !rel.includes("/components/")
      ) {
        add(
          "app-route-folder-structure",
          rel,
          1,
          `Component "${base}" must live inside a components/ directory.`,
        );
      }
    }

    if (!rel.startsWith("src/app/") && rel.startsWith("src/")) {
      const base = path.basename(rel);
      const isValidFilename = rel.startsWith("src/controllers/")
        ? KEBAB_CONTROLLER_FILENAME_RE.test(base) ||
          KEBAB_FILENAME_RE.test(base)
        : rel.startsWith("src/services/")
          ? KEBAB_SERVICE_FILENAME_RE.test(base) || KEBAB_FILENAME_RE.test(base)
          : KEBAB_FILENAME_RE.test(base);
      const scopeDir = `src/${rel.slice("src/".length).split("/")[0]}/`;
      if (!isValidFilename) {
        add(
          "kebab-case-filenames",
          rel,
          1,
          `Filename "${base}" under ${scopeDir} must use kebab-case.`,
        );
      }
      const subDirs = rel.slice("src/".length).split("/").slice(0, -1);
      for (const seg of subDirs) {
        if (!KEBAB_SEGMENT_RE.test(seg)) {
          add(
            "kebab-case-filenames",
            rel,
            1,
            `Directory segment "${seg}" under ${scopeDir} must use kebab-case.`,
          );
        }
      }
    }

    // no-use-client-in-route-shells: forbid "use client" in src/app/**/layout.tsx and src/app/**/page.tsx
    if (rel.startsWith("src/app/")) {
      const base = path.basename(rel);
      if (base === "layout.tsx" || base === "page.tsx") {
        const hasUseClient = sf.statements.some(
          (st) =>
            ts.isExpressionStatement(st) &&
            ts.isStringLiteral(st.expression) &&
            st.expression.text === "use client",
        );
        if (hasUseClient) {
          add(
            "no-use-client-in-route-shells",
            rel,
            1,
            `Route shell "${rel}" must remain a Server Component (remove "use client" and delegate interactive UI to a colocated components/*.tsx file).`,
          );
        }
      }
    }

    // max-component-lines-and-declarations: module-aware line caps (UI primitives 350/500, components/pages 450/650) + max 2 top-level JSX-returning components per .tsx
    if (
      (rel.startsWith("src/app/") || rel.startsWith("src/components/")) &&
      rel.endsWith(".tsx")
    ) {
      const lineCount = sf.getFullText().split(/\r?\n/).length;
      const compLimits = getComponentLineLimits(rel);
      if (lineCount > compLimits.max) {
        add(
          "max-component-lines-and-declarations",
          rel,
          1,
          `${compLimits.kind} file "${rel}" has ${lineCount} lines (hard cap ${compLimits.max}); split into smaller focused components.`,
        );
      } else if (lineCount > compLimits.warn) {
        addWarning(
          "max-component-lines-and-declarations",
          rel,
          1,
          `${compLimits.kind} file "${rel}" has ${lineCount} lines (soft target ${compLimits.warn}, hard cap ${compLimits.max}).`,
        );
      }
      let jsxComponentCount = 0;
      for (const st of sf.statements) {
        if (
          ts.isFunctionDeclaration(st) &&
          st.body &&
          nodeContainsJsx(st.body)
        ) {
          jsxComponentCount += 1;
        } else if (ts.isVariableStatement(st)) {
          for (const decl of st.declarationList.declarations) {
            const init = decl.initializer
              ? unwrapServiceContainer(decl.initializer)
              : null;
            if (
              init &&
              (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) &&
              nodeContainsJsx(init.body)
            ) {
              jsxComponentCount += 1;
            }
          }
        }
      }
      if (jsxComponentCount > MAX_COMPONENTS_PER_FILE) {
        add(
          "max-component-lines-and-declarations",
          rel,
          1,
          `Component file "${rel}" declares ${jsxComponentCount} top-level JSX-returning components (max ${MAX_COMPONENTS_PER_FILE}); extract helper components into separate files.`,
        );
      }
    }

    if (rel.startsWith("src/components/")) {
      const base = path.basename(rel);
      const isHookFile = /^use(?:[A-Z]|-)/.test(base) && base.endsWith(".ts");
      const parts = rel.split("/");
      if (base.endsWith(".tsx") && parts.length > 4) {
        add(
          "components-folder-structure",
          rel,
          1,
          `Nested component "${rel}" is forbidden; keep all .tsx components flat directly under src/components/{ui,shell,shared}/ (or colocate route-specific components under src/app/.../<route>/components/).`,
        );
      } else if (isHookFile && !rel.includes("/hooks/")) {
        add(
          "components-folder-structure",
          rel,
          1,
          `Hook "${base}" under src/components/ must live inside a hooks/ directory.`,
        );
      } else if (
        base.endsWith(".ts") &&
        base !== "index.ts" &&
        !isHookFile &&
        !rel.includes("/utils/")
      ) {
        add(
          "components-folder-structure",
          rel,
          1,
          `Non-hook .ts file "${base}" under src/components/ must live inside a utils/ directory.`,
        );
      }
    }
    const alsTypeNames = collectAsyncLocalStorageTypeNames(sf);
    const isHttpErrorMapper =
      /^src\/lib\/errors\/.*(?:http|mapper).*\.ts$/.test(rel);
    const isDomainErrorScope =
      isAnyServiceFile ||
      isAnyControllerFile ||
      rel.startsWith("src/lib/supabase/") ||
      rel === "src/lib/errors/index.ts" ||
      rel === "src/lib/errors/app-errors.ts" ||
      (rel.startsWith("src/lib/errors/") && !isHttpErrorMapper) ||
      (rel.startsWith("src/lib/") &&
        !rel.startsWith("src/lib/security/") &&
        !isHttpErrorMapper);

    const domainSlug = isController
      ? path.basename(rel, ".controller.ts")
      : isService
        ? path.basename(rel, ".service.ts")
        : null;
    const expectedExportName = domainSlug
      ? `${kebabToCamel(domainSlug)}${isController ? "Controller" : "Service"}`
      : null;

    // Rule 1 & 2: Namespaced single export for controllers & services
    const exportedMemberRefNames = new Set();
    if (isController || isService) {
      const ruleId = isController
        ? "controller-namespace-export"
        : "service-namespace-export";
      const exportedValueNames = [];

      for (const stmt of sf.statements) {
        if (ts.isFunctionDeclaration(stmt) && hasExportModifier(stmt)) {
          const fnName = stmt.name?.text ?? "<anonymous>";
          exportedValueNames.push({
            name: fnName,
            node: stmt,
            kind: "function",
          });
        } else if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (ts.isIdentifier(decl.name)) {
              exportedValueNames.push({
                name: decl.name.text,
                node: decl,
                kind: "const",
              });
              const unwrappedContainer = decl.initializer
                ? unwrapServiceContainer(decl.initializer)
                : null;
              if (
                decl.name.text === expectedExportName &&
                unwrappedContainer &&
                ts.isObjectLiteralExpression(unwrappedContainer)
              ) {
                const targetToKeys = new Map();
                for (const prop of unwrappedContainer.properties) {
                  let targetIdent = null;
                  if (
                    ts.isShorthandPropertyAssignment(prop) &&
                    ts.isIdentifier(prop.name)
                  ) {
                    targetIdent = prop.name.text;
                    exportedMemberRefNames.add(targetIdent);
                  } else if (
                    ts.isPropertyAssignment(prop) &&
                    ts.isIdentifier(prop.initializer)
                  ) {
                    targetIdent = prop.initializer.text;
                    exportedMemberRefNames.add(targetIdent);
                  }
                  if (targetIdent && prop.name && ts.isIdentifier(prop.name)) {
                    const existingKey = targetToKeys.get(targetIdent);
                    if (existingKey) {
                      add(
                        "no-duplicate-method-aliases",
                        rel,
                        getLine(sf, prop),
                        `Method "${prop.name.text}" on "${expectedExportName}" is a duplicate alias of "${existingKey}" (both point to "${targetIdent}"); keep only one canonical method.`,
                      );
                    } else {
                      targetToKeys.set(targetIdent, prop.name.text);
                    }
                  }
                  if (
                    (ts.isMethodDeclaration(prop) ||
                      ts.isPropertyAssignment(prop) ||
                      ts.isShorthandPropertyAssignment(prop)) &&
                    prop.name &&
                    ts.isIdentifier(prop.name)
                  ) {
                    const msg = getCrudVerbViolation(
                      prop.name.text,
                      "Method",
                      domainSlug,
                      expectedExportName,
                      { isController, isService, serviceDomainSlugs },
                    );
                    if (msg) {
                      add("standard-crud-verbs", rel, getLine(sf, prop), msg);
                    }
                  }
                }
              }
            }
          }
        }
      }

      const hasExpected = exportedValueNames.some(
        (e) => e.name === expectedExportName && e.kind === "const",
      );

      for (const exp of exportedValueNames) {
        if (exp.name !== expectedExportName || exp.kind === "function") {
          add(
            ruleId,
            rel,
            getLine(sf, exp.node),
            `Export "${exp.name}" violates namespaced export rule (ADR-0011 #${isController ? "1" : "2"}); export a single "${expectedExportName}" object instead of standalone functions/helpers.`,
          );
        }

        // Rule 10: Banned CRUD verb prefixes on exported functions
        const expViolation = getCrudVerbViolation(
          exp.name,
          "Export",
          domainSlug,
          expectedExportName,
          { isController, isService, serviceDomainSlugs },
        );
        if (expViolation) {
          add("standard-crud-verbs", rel, getLine(sf, exp.node), expViolation);
        }
      }

      if (!hasExpected && exportedValueNames.length === 0) {
        add(
          ruleId,
          rel,
          1,
          `Missing expected namespaced export "${expectedExportName}" (ADR-0011 #${isController ? "1" : "2"}).`,
        );
      }
    }

    // max-module-lines across services, controllers, non-generated src/lib/**, and src/utils/** (module-aware caps)
    if (
      isAnyServiceFile ||
      isAnyControllerFile ||
      (isLibFile && !rel.endsWith(".d.ts")) ||
      isUtilsFile
    ) {
      const lineCount = sf.getFullText().split(/\r?\n/).length;
      const modLimits = getModuleLineLimits(rel, isUtilsFile);
      if (lineCount > modLimits.max) {
        add(
          "max-module-lines",
          rel,
          1,
          `${modLimits.kind} has ${lineCount} lines (hard cap ${modLimits.max}) (ADR-0011 #27); split multi-domain god-files into focused single-domain modules.`,
        );
      } else if (lineCount > modLimits.warn) {
        addWarning(
          "max-module-lines",
          rel,
          1,
          `${modLimits.kind} has ${lineCount} lines (soft target ${modLimits.warn}, hard cap ${modLimits.max}); consider splitting if it spans multiple domains.`,
        );
      }
    }

    // src/utils/** purity: no-console-log + no-mutable-module-state-in-utils
    if (isUtilsFile) {
      for (const st of sf.statements) {
        if (ts.isVariableStatement(st)) {
          const flags = st.declarationList.flags;
          const isConst = Boolean(flags & ts.NodeFlags.Const);
          for (const decl of st.declarationList.declarations) {
            const varName = ts.isIdentifier(decl.name)
              ? decl.name.text
              : decl.name.getText(sf);
            if (!isConst) {
              add(
                "no-mutable-module-state-in-utils",
                rel,
                getLine(sf, decl),
                `Top-level mutable "${varName}" (let/var) is forbidden in src/utils/; keep utilities pure and stateless.`,
              );
            } else if (decl.initializer) {
              const init = decl.initializer;
              const isMutableCollection =
                ts.isNewExpression(init) &&
                ts.isIdentifier(init.expression) &&
                (init.expression.text === "Map" ||
                  init.expression.text === "Set" ||
                  init.expression.text === "WeakMap" ||
                  init.expression.text === "WeakSet");
              const isAsConst =
                ts.isAsExpression(init) &&
                ts.isTypeReferenceNode(init.type) &&
                init.type.typeName.getText(sf) === "const";
              const isFrozen =
                ts.isCallExpression(init) &&
                ts.isPropertyAccessExpression(init.expression) &&
                ts.isIdentifier(init.expression.expression) &&
                init.expression.expression.text === "Object" &&
                init.expression.name.text === "freeze";
              const unwrappedInit = unwrapServiceContainer(init);
              const isEmptyMutableCache =
                !isAsConst &&
                !isFrozen &&
                unwrappedInit &&
                ((ts.isObjectLiteralExpression(unwrappedInit) &&
                  unwrappedInit.properties.length === 0) ||
                  (ts.isArrayLiteralExpression(unwrappedInit) &&
                    unwrappedInit.elements.length === 0));
              const isMutatedSeededCache =
                !isAsConst &&
                !isFrozen &&
                unwrappedInit &&
                (ts.isObjectLiteralExpression(unwrappedInit) ||
                  ts.isArrayLiteralExpression(unwrappedInit)) &&
                (new RegExp(
                  `\\b${varName}\\s*(?:\\[[^\\]]+\\]|\\.[a-zA-Z0-9_$]+)\\s*=`,
                ).test(sf.getFullText()) ||
                  new RegExp(
                    `\\b${varName}\\.(?:push|pop|splice|shift|unshift|sort|reverse|set|delete|clear)\\s*\\(`,
                  ).test(sf.getFullText()));
              if (
                isMutableCollection ||
                isEmptyMutableCache ||
                isMutatedSeededCache
              ) {
                add(
                  "no-mutable-module-state-in-utils",
                  rel,
                  getLine(sf, decl),
                  `Top-level mutable cache/state "${varName}" is forbidden in src/utils/; utilities must remain pure and stateless.`,
                );
              }
            }
          }
        }
      }
      const walkUtilsConsole = (n) => {
        if (
          ts.isCallExpression(n) &&
          ts.isPropertyAccessExpression(n.expression) &&
          ts.isIdentifier(n.expression.expression) &&
          n.expression.expression.text === "console"
        ) {
          add(
            "no-console-log",
            rel,
            getLine(sf, n),
            `console.${n.expression.name.text}() is forbidden in src/utils/.`,
          );
        }
        ts.forEachChild(n, walkUtilsConsole);
      };
      walkUtilsConsole(sf);
    }

    // Rule 17 & 19: No server UI formatters or HTTP rate-limit imports in services/controllers
    if (isAnyServiceFile || isAnyControllerFile) {
      for (const stmt of sf.statements) {
        if (
          ts.isImportDeclaration(stmt) &&
          ts.isStringLiteral(stmt.moduleSpecifier)
        ) {
          const mod = stmt.moduleSpecifier.text;
          if (SERVER_UI_FORMATTER_MODULES.has(mod)) {
            add(
              "no-server-ui-formatters",
              rel,
              getLine(sf, stmt),
              `Server module imports UI formatter "${mod}" (ADR-0011 #15); aesthetic/currency formatting belongs strictly on the client.`,
            );
          }
          if (HTTP_MIDDLEWARE_ONLY_MODULES.has(mod)) {
            add(
              "no-service-rate-limit",
              rel,
              getLine(sf, stmt),
              `Module imports HTTP middleware concern "${mod}" (ADR-0011 #25); rate-limiting belongs strictly in the HTTP route/middleware layer.`,
            );
          }
        }
      }
    }

    // Rule 20: No hand-rolled validate*/normalize* helpers inside services
    if (isService) {
      for (const stmt of sf.statements) {
        if (ts.isFunctionDeclaration(stmt) && stmt.name) {
          const fnName = stmt.name.text;
          if (/^(?:validate|normalize)[A-Z]/.test(fnName)) {
            add(
              "no-duplicate-service-validation",
              rel,
              getLine(sf, stmt),
              `Hand-rolled "${fnName}()" inside service (ADR-0011 #26); validate once with inline Zod schemas inside the calling controller action (no hoisted or shared lib Zod schemas).`,
            );
          }
        }
      }
    }

    // Collect local controller helpers that catch RecordNotFoundError and return a fallback parameter
    const controllerNotFoundFallbackHelpers = new Set();
    if (isAnyControllerFile) {
      for (const stmt of sf.statements) {
        if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
          const paramNames = new Set(
            stmt.parameters
              .filter((p) => ts.isIdentifier(p.name))
              .map((p) => p.name.text),
          );
          if (paramNames.size === 0) continue;
          let returnsParamOnNotFound = false;
          function scanFallbackCatch(n) {
            if (returnsParamOnNotFound) return;
            if (ts.isCatchClause(n) && hasRecordNotFoundRethrow(n.block)) {
              function scanReturn(rn) {
                if (
                  ts.isReturnStatement(rn) &&
                  rn.expression &&
                  ts.isIdentifier(rn.expression) &&
                  paramNames.has(rn.expression.text)
                ) {
                  returnsParamOnNotFound = true;
                }
                ts.forEachChild(rn, scanReturn);
              }
              scanReturn(n.block);
            }
            ts.forEachChild(n, scanFallbackCatch);
          }
          scanFallbackCatch(stmt.body);
          if (returnsParamOnNotFound) {
            controllerNotFoundFallbackHelpers.add(stmt.name.text);
          }
        }
      }
    }

    // Collect local named silent catch helpers (e.g. `const noop = () => {};` or `const swallow = () => null;`)
    const localSilentCatchFns = new Set();
    for (const stmt of sf.statements) {
      if (
        ts.isFunctionDeclaration(stmt) &&
        stmt.name &&
        stmt.body &&
        isSilentCatchBlock(stmt.body)
      ) {
        localSilentCatchFns.add(stmt.name.text);
      } else if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (
            ts.isIdentifier(decl.name) &&
            decl.initializer &&
            isSilentCatchCallback(decl.initializer)
          ) {
            localSilentCatchFns.add(decl.name.text);
          }
        }
      }
    }

    // Track Supabase query result variables for SCN-191 (`const res = await supabase.from(...); if (res.error) ...`)
    const supabaseResultVars = new Set();
    const isClientHttpOwnedFile =
      (rel.startsWith("src/app/") && !rel.startsWith("src/app/api/")) ||
      rel.startsWith("src/components/") ||
      rel.startsWith("src/hooks/") ||
      rel.startsWith("src/stores/") ||
      rel.startsWith("src/lib/api/");
    const nsAliasesForFile = fileNamespaceAliases.get(rel);
    const namedBindingsForFile = fileNamedImportBindings.get(rel);

    // AST walk for all remaining rules
    function visit(node, loopDepth, inAnyMapOrLoop = false) {
      // Track member accesses on named object imports (`import { obj } from "./foo"; obj.member`)
      if (
        namedBindingsForFile &&
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        namedBindingsForFile.has(node.expression.text)
      ) {
        const { targetRel, origName } = namedBindingsForFile.get(
          node.expression.text,
        );
        const memberKey = `${origName}.${node.name.text}`;
        let symMap = importedSymbolsByTarget.get(targetRel);
        if (!symMap) {
          symMap = new Map();
          importedSymbolsByTarget.set(targetRel, symMap);
        }
        let symCallers = symMap.get(memberKey);
        if (!symCallers) {
          symCallers = new Set();
          symMap.set(memberKey, symCallers);
        }
        symCallers.add(rel);
      }
      if (
        namedBindingsForFile &&
        ts.isVariableDeclaration(node) &&
        ts.isObjectBindingPattern(node.name) &&
        node.initializer &&
        ts.isIdentifier(node.initializer) &&
        namedBindingsForFile.has(node.initializer.text)
      ) {
        const { targetRel, origName } = namedBindingsForFile.get(
          node.initializer.text,
        );
        let symMap = importedSymbolsByTarget.get(targetRel);
        if (!symMap) {
          symMap = new Map();
          importedSymbolsByTarget.set(targetRel, symMap);
        }
        for (const el of node.name.elements) {
          const propName = el.propertyName
            ? ts.isIdentifier(el.propertyName) ||
              ts.isStringLiteral(el.propertyName)
              ? el.propertyName.text
              : null
            : ts.isIdentifier(el.name)
              ? el.name.text
              : null;
          if (!propName) continue;
          const memberKey = `${origName}.${propName}`;
          let symCallers = symMap.get(memberKey);
          if (!symCallers) {
            symCallers = new Set();
            symMap.set(memberKey, symCallers);
          }
          symCallers.add(rel);
        }
      }
      // SCN-187: Track member accesses on namespace imports (`import * as ns from "./foo"; ns.bar`)
      if (
        nsAliasesForFile &&
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        nsAliasesForFile.has(node.expression.text)
      ) {
        const targetRel = nsAliasesForFile.get(node.expression.text);
        const memberName = node.name.text;
        let symMap = importedSymbolsByTarget.get(targetRel);
        if (!symMap) {
          symMap = new Map();
          importedSymbolsByTarget.set(targetRel, symMap);
        }
        let symCallers = symMap.get(memberName);
        if (!symCallers) {
          symCallers = new Set();
          symMap.set(memberName, symCallers);
        }
        symCallers.add(rel);
      }

      // Rule 11: No silent catch across src/** (partitioned with verify-client-http-contracts.mjs per SCN-183)
      if (ts.isCatchClause(node) && isSilentCatchBlock(node.block)) {
        const isClientFetchTry =
          isClientHttpOwnedFile &&
          ts.isTryStatement(node.parent) &&
          containsClientFetchCall(node.parent.tryBlock);
        if (!isClientFetchTry) {
          add(
            "no-silent-catch",
            rel,
            getLine(sf, node),
            "Silent/empty catch block is forbidden (ADR-0011 #12); propagate errors or explicitly log/report them.",
          );
        }
      }
      if (
        isAnyControllerFile &&
        ts.isCatchClause(node) &&
        hasRecordNotFoundRethrow(node.block)
      ) {
        const blockText = node.block.getText(sf);
        const returnsEmptyArray =
          /(?:return\s*\[\s*\]|:\s*\[\s*\]|=\s*\[\s*\])/.test(blockText);
        const swallowsListNotFound =
          ts.isTryStatement(node.parent) &&
          /\.list[A-Za-z0-9_]*\s*\(/.test(node.parent.tryBlock.getText(sf)) &&
          !/\bthrow\s+new\s+[A-Z][A-Za-z0-9_]*Error\b/.test(blockText);
        if (returnsEmptyArray || swallowsListNotFound) {
          add(
            "no-empty-fallback-return",
            rel,
            getLine(sf, node),
            "Catching RecordNotFoundError to return or fall through to an empty-array fallback in controller is forbidden; let RecordNotFoundError (404) propagate to the frontend.",
          );
        }
      }
      if (
        isAnyControllerFile &&
        controllerNotFoundFallbackHelpers.size > 0 &&
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        controllerNotFoundFallbackHelpers.has(node.expression.text)
      ) {
        const argsText = node.arguments.map((a) => a.getText(sf)).join(" ");
        if (
          /\[\s*\]/.test(argsText) ||
          /\.list[A-Za-z0-9_]*\s*\(/.test(argsText)
        ) {
          add(
            "no-empty-fallback-return",
            rel,
            getLine(sf, node),
            `Helper "${node.expression.text}(...)" swallows RecordNotFoundError into an empty-array fallback in controller; let RecordNotFoundError (404) propagate to the frontend.`,
          );
        }
      }
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "then" &&
        node.arguments.length >= 2
      ) {
        const rejectArg = unwrapParens(node.arguments[1]);
        const isSilentReject =
          isSilentCatchCallback(rejectArg) ||
          (rejectArg &&
            ts.isIdentifier(rejectArg) &&
            localSilentCatchFns.has(rejectArg.text));
        const isClientFetchThen =
          isClientHttpOwnedFile &&
          containsClientFetchCall(node.expression.expression);
        if (isSilentReject && !isClientFetchThen) {
          add(
            "no-silent-catch",
            rel,
            getLine(sf, node),
            "Silent .then(onFulfilled, () => ...) rejection handler is forbidden (ADR-0011 #12).",
          );
        }
      }
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "catch" &&
        node.arguments.length >= 1
      ) {
        const catchArg = unwrapParens(node.arguments[0]);
        const isSilentCatchArg =
          isSilentCatchCallback(catchArg) ||
          (catchArg &&
            ts.isIdentifier(catchArg) &&
            localSilentCatchFns.has(catchArg.text));
        const isClientFetchCatch =
          isClientHttpOwnedFile &&
          containsClientFetchCall(node.expression.expression);
        if (isSilentCatchArg && !isClientFetchCatch) {
          add(
            "no-silent-catch",
            rel,
            getLine(sf, node),
            "Silent .catch(() => ... ) handler is forbidden (ADR-0011 #12).",
          );
        } else if (
          isController &&
          (ts.isArrowFunction(node.arguments[0]) ||
            ts.isFunctionExpression(node.arguments[0])) &&
          ts.isBlock(node.arguments[0].body) &&
          hasRecordNotFoundRethrow(node.arguments[0].body) &&
          /(?:return\s*\[\s*\]|:\s*\[\s*\]|=\s*\[\s*\])/.test(
            node.arguments[0].body.getText(sf),
          )
        ) {
          add(
            "no-empty-fallback-return",
            rel,
            getLine(sf, node),
            "Catching RecordNotFoundError in .catch(...) to return an empty-array fallback in controller is forbidden; let RecordNotFoundError (404) propagate to the frontend.",
          );
        }
      }

      // Anti-evasion: forbid `void <identifier>;` dead-code discards in controllers & services
      if (
        (isAnyControllerFile || isAnyServiceFile) &&
        ts.isExpressionStatement(node) &&
        ts.isVoidExpression(node.expression) &&
        ts.isIdentifier(unwrapParens(node.expression.expression))
      ) {
        const discardedName = unwrapParens(node.expression.expression).text;
        add(
          "no-void-discard-evasion",
          rel,
          getLine(sf, node),
          `Discarding variable "${discardedName}" via "void ${discardedName};" is forbidden in controllers/services (indicates dead DTO anchoring or ignored validated input).`,
        );
      }

      // Rule 15: No mutant types/interfaces outside src/types/ and src/dto/
      // - src/services/** & src/controllers/**: strictly forbidden (except AsyncLocalStorage / *Client plumbing)
      // - src/utils/** & src/lib/**: allow local utility/infra helper types (so ESLint explicit-module-boundary-types
      //   doesn't deadlock with dto-server-anchored), but forbid DTO/entity-shaped names (*Request/*Response/*Resource/*Output/*Dto/*Entity/*Row)
      // - src/components/** & src/app/**: allow *Props and *ContextValue interfaces in .tsx only
      const isClientOrAppFile =
        rel.startsWith("src/components/") || rel.startsWith("src/app/");
      const isReactPropsOrContextType =
        isClientOrAppFile &&
        rel.endsWith(".tsx") &&
        ts.isInterfaceDeclaration(node) &&
        (node.name.text.endsWith("Props") ||
          node.name.text.endsWith("ContextValue"));
      const isAllowedUtilOrLibHelperType =
        (isUtilsFile || isLibFile) &&
        (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) &&
        !FORBIDDEN_LOCAL_HELPER_TYPE_SUFFIX_RE.test(node.name.text);
      if (
        (isAnyServiceFile ||
          isAnyControllerFile ||
          isUtilsFile ||
          isLibFile ||
          isClientOrAppFile) &&
        (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) &&
        !isSessionCachePlumbingType(node, alsTypeNames) &&
        !isReactPropsOrContextType &&
        !isAllowedUtilOrLibHelperType
      ) {
        const hint =
          isUtilsFile || isLibFile
            ? "DTO/entity-named types belong in src/dto/ or src/types/ (ADR-0011 #18)."
            : isClientOrAppFile
              ? "reuse server-anchored DTOs from src/dto/, primitives, inline parameter types, or *Props/*ContextValue interfaces in .tsx (ADR-0011 #18)."
              : "is forbidden outside src/types/ and src/dto/ (ADR-0011 #18).";
        add(
          "no-mutant-types",
          rel,
          getLine(sf, node),
          `Local ${ts.isInterfaceDeclaration(node) ? "interface" : "type"} "${node.name.text}" — ${hint}`,
        );
      }

      // Note: Rule 28 (error contracts & HTTP status codes) is canonically enforced by verify-error-contracts.mjs (SCN-181).

      // Rule 7: No unused _request parameter in controllers & services
      if (
        (isAnyControllerFile || isAnyServiceFile) &&
        ts.isParameter(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "_request"
      ) {
        add(
          "no-unused-request-param",
          rel,
          getLine(sf, node),
          `Unused "_request" parameter indicates a dead/fake Request DTO (ADR-0011 #8); remove it.`,
        );
      }

      // Service-only checks (Rules 3, 4, 5, 6)
      if (isService) {
        // Rule 3: No if (!supabase) or if (!userId) boilerplate
        if (ts.isIfStatement(node)) {
          if (isNullCheckCondition(node.expression, "supabase")) {
            add(
              "no-session-null-boilerplate",
              rel,
              getLine(sf, node),
              'Redundant "if (!supabase)" guard in service (ADR-0011 #3); getRequestSupabaseClient() must fail fast.',
            );
          } else if (
            isNullCheckCondition(node.expression, "userId") &&
            !/\bthrow\s+new\s+UnauthenticatedError\b/.test(
              node.thenStatement.getText(sf),
            )
          ) {
            add(
              "no-session-null-boilerplate",
              rel,
              getLine(sf, node),
              'Redundant "if (!userId)" guard in service (ADR-0011 #4); getAuthenticatedUserId() must fail fast.',
            );
          } else if (isEmptyArrayCheck(node.expression)) {
            const thenText = node.thenStatement.getText(sf);
            if (/\breturn\b/.test(thenText)) {
              add(
                "no-empty-fallback-return",
                rel,
                getLine(sf, node),
                "Manual empty-array fallback return in service (ADR-0011 #6); empty results should be handled at the Supabase layer (404).",
              );
            }
          }
        }

        // Rule 3b: Silent fallback for adminSupabase ?? supabase
        if (
          ts.isBinaryExpression(node) &&
          node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
          node.left.getText(sf).includes("admin") &&
          node.right.getText(sf).includes("supabase")
        ) {
          add(
            "no-session-null-boilerplate",
            rel,
            getLine(sf, node),
            "Silent fallback from admin Supabase client to RLS client is forbidden (ADR-0011 #21); fail fast if admin env is missing.",
          );
        }

        // Rule 4: Raw destructured { ..., error } = await supabase.from(...) OR `const res = await supabase.from(...); if (res.error)` (SCN-191)
        if (
          ts.isVariableDeclaration(node) &&
          node.initializer &&
          ts.isAwaitExpression(node.initializer)
        ) {
          const initText = node.initializer.expression.getText(sf);
          if (/\.from\s*\(/.test(initText)) {
            if (ts.isObjectBindingPattern(node.name)) {
              const hasErrorBinding = node.name.elements.some(
                (el) =>
                  (el.propertyName?.getText(sf) ?? el.name.getText(sf)) ===
                  "error",
              );
              if (hasErrorBinding) {
                add(
                  "no-raw-supabase-error-checks",
                  rel,
                  getLine(sf, node),
                  "Manual destructuring of Supabase query { error } in service (ADR-0011 #5); handle query errors centrally in the Supabase layer.",
                );
              }
            } else if (ts.isIdentifier(node.name)) {
              supabaseResultVars.add(node.name.text);
            }
          }
        }
        if (
          ts.isPropertyAccessExpression(node) &&
          node.name.text === "error" &&
          ts.isIdentifier(node.expression) &&
          supabaseResultVars.has(node.expression.text)
        ) {
          add(
            "no-raw-supabase-error-checks",
            rel,
            getLine(sf, node),
            `Manual inspection of Supabase query "${node.expression.text}.error" in service (ADR-0011 #5 / SCN-191); handle query errors centrally in the Supabase layer.`,
          );
        }
      }

      // Rule 6: Single-table ownership per domain service (including any src/lib/** calling .from())
      if (
        (isService ||
          (isLibFile && rel !== "src/lib/security/rate-limit.ts")) &&
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "from" &&
        !(
          ts.isPropertyAccessExpression(node.expression.expression) &&
          node.expression.expression.name.text === "storage"
        ) &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const tableName = node.arguments[0].text;
        const queries = serviceTableQueries.get(rel) ?? [];
        queries.push({ tableName, line: getLine(sf, node) });
        serviceTableQueries.set(rel, queries);
        const owners = tableOwners.get(tableName) ?? new Set();
        owners.add(rel);
        tableOwners.set(tableName, owners);
      }

      // Rule 14b: Controller thinness (no .slice() pagination, for/while loops, or in-memory .find/.filter by ID in controllers)
      if (isController) {
        if (
          ts.isForStatement(node) ||
          ts.isForOfStatement(node) ||
          ts.isForInStatement(node) ||
          ts.isWhileStatement(node)
        ) {
          add(
            "no-controller-pagination-or-engines",
            rel,
            getLine(sf, node),
            "Imperative loop inside controller (ADR-0011 #17); keep controllers thin and move data processing/calculations into services.",
          );
        }
        if (
          ts.isConditionalExpression(node) &&
          containsDbOrServiceCall(node.whenTrue) &&
          containsDbOrServiceCall(node.whenFalse)
        ) {
          add(
            "no-controller-query-branching",
            rel,
            getLine(sf, node),
            "Controller branches between multiple service queries; pass optional filters into a single service query method instead.",
          );
        }
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          (node.expression.name.text === "find" ||
            node.expression.name.text === "filter") &&
          node.arguments.length >= 1 &&
          (ts.isArrowFunction(node.arguments[0]) ||
            ts.isFunctionExpression(node.arguments[0])) &&
          /\.\s*id\s*===?/.test(node.arguments[0].getText(sf))
        ) {
          add(
            "no-controller-in-memory-lookup",
            rel,
            getLine(sf, node),
            `In-memory .${node.expression.name.text}() by ID inside controller is forbidden; query via the service's getById()/getBy*() method instead.`,
          );
        }
      }

      // Note: Rule 13 (magic domain strings) is canonically enforced by verify-typed-constants.mjs (SCN-182).

      // Rule 16: No N+1 DB/service queries inside loops or .map(async ...)
      const isLoopNode =
        ts.isForStatement(node) ||
        ts.isForOfStatement(node) ||
        ts.isForInStatement(node) ||
        ts.isWhileStatement(node);

      const isAnyMapCall =
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        (node.expression.name.text === "map" ||
          node.expression.name.text === "forEach" ||
          node.expression.name.text === "flatMap" ||
          node.expression.name.text === "reduce") &&
        node.arguments.length >= 1 &&
        (ts.isArrowFunction(node.arguments[0]) ||
          ts.isFunctionExpression(node.arguments[0]));

      const isAsyncMapCallback =
        isAnyMapCall &&
        Boolean(
          node.arguments[0].modifiers?.some(
            (m) => m.kind === ts.SyntaxKind.AsyncKeyword,
          ),
        );

      // Also catch Promise.all(items.map((x) => service.get(x))) without explicit `async`/`await` inside callback
      if (
        (isController || isService || isLibFile) &&
        isAnyMapCall &&
        !isAsyncMapCallback &&
        node.expression.name.text === "map" &&
        containsDbOrServiceCall(node.arguments[0].body)
      ) {
        add(
          "no-n-plus-one-queries",
          rel,
          getLine(sf, node),
          "DB/service call inside .map(...) creates N+1 queries (ADR-0011 #20); batch with .in(...) or a Postgres RPC.",
        );
      }

      if (
        (isController || isService) &&
        inAnyMapOrLoop &&
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "from" &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text.endsWith("Resource")
      ) {
        const resourceName = node.expression.expression.text;
        add(
          "prefer-resource-from-many",
          rel,
          getLine(sf, node),
          `Calling ${resourceName}.from(...) inside .map() or a loop is forbidden (ADR-0011); use ${resourceName}.fromMany(...) instead.`,
        );
      }

      if (
        (isController || isService || isLibFile) &&
        ts.isAwaitExpression(node) &&
        loopDepth > 0 &&
        containsDbOrServiceCall(node.expression)
      ) {
        add(
          "no-n-plus-one-queries",
          rel,
          getLine(sf, node),
          "Awaited DB/service query inside a loop or .map(async ...) (ADR-0011 #20); batch with .in(...) or a Postgres RPC.",
        );
      }

      const nextLoopDepth =
        isLoopNode || isAsyncMapCallback ? loopDepth + 1 : loopDepth;
      const nextInAnyMapOrLoop = inAnyMapOrLoop || isLoopNode || isAnyMapCall;
      ts.forEachChild(node, (child) =>
        visit(child, nextLoopDepth, nextInAnyMapOrLoop),
      );
    }

    // Collect internal (non-exported, non-endpoint) helper functions and code-block candidates
    if (isController || isService) {
      if (isService && domainSlug !== "session") {
        const localFnMap = new Map();
        for (const stmt of sf.statements) {
          if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
            localFnMap.set(stmt.name.text, stmt);
          }
        }
        for (const fnName of exportedMemberRefNames) {
          const fnDecl = localFnMap.get(fnName);
          if (fnDecl && !functionTouchesDbOrIo(sf, fnDecl, localFnMap)) {
            add(
              "no-pure-utils-in-service",
              rel,
              getLine(sf, fnDecl),
              `Exported service method "${fnName}" does not touch the database or external I/O; move shared pure logic to src/utils/ or src/lib/ (if used by 2+ modules) or inline single-caller logic at its call site.`,
            );
          }
        }
      }
      if (isController) {
        const orphanServices = new Map();
        for (const stmt of sf.statements) {
          if (
            ts.isImportDeclaration(stmt) &&
            ts.isStringLiteral(stmt.moduleSpecifier)
          ) {
            const mod = stmt.moduleSpecifier.text;
            const match = /^@\/services\/([a-z0-9-]+)\.service$/.exec(mod);
            if (!match) continue;
            const svcSlug = match[1];
            if (
              svcSlug !== domainSlug &&
              !SHARED_CROSS_CUTTING_SERVICES.has(svcSlug)
            ) {
              if (!controllerDomainSlugs.has(svcSlug)) {
                orphanServices.set(`${kebabToCamel(svcSlug)}Service`, svcSlug);
              } else {
                add(
                  "controller-single-domain",
                  rel,
                  getLine(sf, stmt),
                  `Controller "${domainSlug}.controller.ts" imports sibling domain service "${svcSlug}.service.ts" (SCN-185); keep each controller scoped to its own domain plus shared services (session, users, transactions, group-members).`,
                );
              }
            }
          }
        }
        if (orphanServices.size > 0) {
          for (const stmt of sf.statements) {
            if (
              ts.isFunctionDeclaration(stmt) &&
              stmt.name &&
              stmt.body &&
              exportedMemberRefNames.has(stmt.name.text)
            ) {
              const bodyText = stmt.body.getText(sf);
              for (const [svcVar, svcSlug] of orphanServices.entries()) {
                if (new RegExp(`\\b${svcVar}\\.`).test(bodyText)) {
                  add(
                    "missing-controller-module",
                    rel,
                    getLine(sf, stmt),
                    `Method "${stmt.name.text}" in "${domainSlug}.controller.ts" drives "${svcSlug}.service.ts" which has no matching controller; extract into "src/controllers/${svcSlug}.controller.ts".`,
                  );
                }
              }
            }
          }
        }
      }
      for (const stmt of sf.statements) {
        if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
          collectDuplicateBlockCandidates(sf, stmt, rel, blockCandidates);
          if (
            !hasExportModifier(stmt) &&
            !exportedMemberRefNames.has(stmt.name.text)
          ) {
            const startLine = getLine(sf, stmt);
            const endLine =
              sf.getLineAndCharacterOfPosition(stmt.getEnd()).line + 1;
            const lineSpan = endLine - startLine + 1;
            const externalRefs = countExternalIdentifierRefs(
              sf,
              stmt,
              stmt.name.text,
            );
            internalHelpers.push({
              file: rel,
              line: startLine,
              lineSpan,
              externalRefs,
              name: stmt.name.text,
              normalizedBody: normalizeFunctionBody(sf, stmt),
            });
          }
        }
      }
    }

    if (isLibFile || isUtilsFile) {
      const isInfraLib =
        rel.startsWith("src/lib/supabase/") ||
        rel.startsWith("src/lib/security/") ||
        rel.startsWith("src/lib/errors/") ||
        rel.startsWith("src/lib/auth/");
      const isTrackableExportScope =
        (isLibFile &&
          (!isInfraLib ||
            rel === "src/lib/errors/index.ts" ||
            rel === "src/lib/errors/app-errors.ts")) ||
        isUtilsFile;
      for (const stmt of sf.statements) {
        if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
          const externalRefs = countExternalIdentifierRefs(
            sf,
            stmt,
            stmt.name.text,
          );
          if (!hasExportModifier(stmt)) {
            const startLine = getLine(sf, stmt);
            const endLine =
              sf.getLineAndCharacterOfPosition(stmt.getEnd()).line + 1;
            internalHelpers.push({
              file: rel,
              line: startLine,
              lineSpan: endLine - startLine + 1,
              externalRefs,
              name: stmt.name.text,
              normalizedBody: normalizeFunctionBody(sf, stmt),
            });
          } else if (isTrackableExportScope) {
            libExportedFunctions.push({
              file: rel,
              line: getLine(sf, stmt),
              name: stmt.name.text,
              internalRefs: externalRefs,
              kind: isUtilsFile ? "utils" : "lib",
            });
          }
        } else if (
          ts.isVariableStatement(stmt) &&
          hasExportModifier(stmt) &&
          isTrackableExportScope
        ) {
          for (const decl of stmt.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
            const init = unwrapServiceContainer(decl.initializer);
            if (
              init &&
              (ts.isArrowFunction(init) ||
                ts.isFunctionExpression(init) ||
                ts.isObjectLiteralExpression(init))
            ) {
              const externalRefs = countExternalIdentifierRefs(
                sf,
                stmt,
                decl.name.text,
              );
              libExportedFunctions.push({
                file: rel,
                line: getLine(sf, decl),
                name: decl.name.text,
                internalRefs: externalRefs,
                kind: isUtilsFile ? "utils" : "lib",
              });
              if (ts.isObjectLiteralExpression(init)) {
                for (const prop of init.properties) {
                  let memberName = null;
                  let isFnMember = false;
                  if (
                    ts.isMethodDeclaration(prop) &&
                    prop.name &&
                    (ts.isIdentifier(prop.name) ||
                      ts.isStringLiteral(prop.name))
                  ) {
                    memberName = prop.name.text;
                    isFnMember = true;
                  } else if (
                    ts.isPropertyAssignment(prop) &&
                    (ts.isIdentifier(prop.name) ||
                      ts.isStringLiteral(prop.name))
                  ) {
                    const pInit = unwrapServiceContainer(prop.initializer);
                    if (
                      pInit &&
                      (ts.isArrowFunction(pInit) ||
                        ts.isFunctionExpression(pInit))
                    ) {
                      memberName = prop.name.text;
                      isFnMember = true;
                    }
                  } else if (ts.isShorthandPropertyAssignment(prop)) {
                    memberName = prop.name.text;
                    isFnMember = true;
                  }
                  if (isFnMember && memberName) {
                    libExportedFunctions.push({
                      file: rel,
                      line: getLine(sf, prop),
                      name: `${decl.name.text}.${memberName}`,
                      parentObjectName: decl.name.text,
                      internalRefs: 0,
                      kind: isUtilsFile ? "utils" : "lib",
                    });
                  }
                }
              }
            }
          }
        }
      }
    }

    if (rel.startsWith("src/app/") || rel.startsWith("src/components/")) {
      for (const stmt of sf.statements) {
        if (
          ts.isFunctionDeclaration(stmt) &&
          stmt.name &&
          stmt.body &&
          !hasExportModifier(stmt) &&
          /^[a-z]/.test(stmt.name.text)
        ) {
          const startLine = getLine(sf, stmt);
          const endLine =
            sf.getLineAndCharacterOfPosition(stmt.getEnd()).line + 1;
          internalHelpers.push({
            file: rel,
            line: startLine,
            lineSpan: endLine - startLine + 1,
            externalRefs: countExternalIdentifierRefs(sf, stmt, stmt.name.text),
            name: stmt.name.text,
            normalizedBody: normalizeFunctionBody(sf, stmt),
            skipSingleUseCheck: true,
          });
        }
      }
    }

    visit(sf, 0);
  }

  // Rule 18 (CSS): No comments in src/**/*.css
  for (const cssFullPath of walkCssFiles(srcDir)) {
    const cssRel = toPosixRel(rootDir, cssFullPath);
    const cssText = fs.readFileSync(cssFullPath, "utf8");
    for (const comment of scanCssComments(cssText)) {
      add(
        "no-comments",
        cssRel,
        comment.line,
        `Comment is forbidden in src/** (ADR-0011 #24): ${comment.preview}`,
      );
    }
  }

  // Rule 21: Detect duplicated internal helper functions across controllers & services
  const helpersByName = new Map();
  const helpersByBody = new Map();
  for (const helper of internalHelpers) {
    const byName = helpersByName.get(helper.name) ?? [];
    byName.push(helper);
    helpersByName.set(helper.name, byName);

    if (helper.normalizedBody.length >= 80) {
      const byBody = helpersByBody.get(helper.normalizedBody) ?? [];
      byBody.push(helper);
      helpersByBody.set(helper.normalizedBody, byBody);
    }
  }

  const reportedHelperKeys = new Set();
  for (const [fnName, group] of helpersByName.entries()) {
    const distinctFiles = new Set(group.map((h) => h.file));
    if (distinctFiles.size < 2) continue;
    for (const helper of group) {
      const key = `${helper.file}:${helper.line}:${helper.name}`;
      reportedHelperKeys.add(key);
      const others = group
        .filter((o) => o.file !== helper.file)
        .slice(0, 3)
        .map((o) => `${path.basename(o.file)}:${o.line}`);
      const moreCount = distinctFiles.size - 1 - others.length;
      const suffix = moreCount > 0 ? ` (+${moreCount} more)` : "";
      add(
        "no-duplicate-helpers",
        helper.file,
        helper.line,
        `Duplicate internal helper "${fnName}" also defined in ${others.join(", ")}${suffix}; extract to src/utils/ or src/lib/.`,
      );
    }
  }

  for (const group of helpersByBody.values()) {
    const distinctFiles = new Set(group.map((h) => h.file));
    if (distinctFiles.size < 2) continue;
    for (const helper of group) {
      const key = `${helper.file}:${helper.line}:${helper.name}`;
      if (reportedHelperKeys.has(key)) continue;
      reportedHelperKeys.add(key);
      const other = group.find((o) => o.file !== helper.file);
      add(
        "no-duplicate-helpers",
        helper.file,
        helper.line,
        `Internal helper "${helper.name}" duplicates "${other.name}" in ${other.file}:${other.line}; extract to src/utils/ or src/lib/.`,
      );
    }
  }

  // Rule 22: Detect duplicated code blocks (same file -> local helper; across files -> src/utils/ or src/lib/)
  const reportedHelperFnKeys = new Set(
    Array.from(reportedHelperKeys).map((k) => {
      const parts = k.split(":");
      return `${parts[0]}:${parts[parts.length - 1]}`;
    }),
  );
  const blocksByNorm = new Map();
  for (const cand of blockCandidates) {
    if (reportedHelperFnKeys.has(`${cand.file}:${cand.fnName}`)) continue;
    const list = blocksByNorm.get(cand.normalized) ?? [];
    list.push(cand);
    blocksByNorm.set(cand.normalized, list);
  }

  const dupBlockFindings = [];
  for (const group of blocksByNorm.values()) {
    const distinctFiles = new Set(group.map((c) => c.file));
    const distinctFnKeys = new Set(group.map((c) => `${c.file}:${c.fnName}`));
    if (distinctFnKeys.size < 2) continue;

    if (distinctFiles.size >= 2) {
      for (const cand of group) {
        const others = group
          .filter((o) => o.file !== cand.file)
          .slice(0, 2)
          .map((o) => `${path.basename(o.file)}:${o.startLine}`);
        dupBlockFindings.push({
          ...cand,
          message: `Similar logic (${cand.lineCount} lines) in "${cand.fnName}()" is duplicated across files (${others.join(", ")}); extract to src/utils/ or src/lib/.`,
        });
      }
    } else {
      for (const cand of group) {
        const otherFns = Array.from(
          new Set(
            group
              .filter((o) => o.fnName !== cand.fnName)
              .map((o) => `"${o.fnName}()"`),
          ),
        );
        if (otherFns.length === 0) continue;
        dupBlockFindings.push({
          ...cand,
          message: `Similar logic (${cand.lineCount} lines) in "${cand.fnName}()" is duplicated in ${otherFns.join(", ")} in this file; extract to a local helper function.`,
        });
      }
    }
  }

  // Keep only non-overlapping block findings per (file, fnName)
  dupBlockFindings.sort((a, b) => b.normalized.length - a.normalized.length);
  const acceptedBlockSpans = [];
  for (const finding of dupBlockFindings) {
    const overlaps = acceptedBlockSpans.some(
      (s) =>
        s.file === finding.file &&
        s.fnName === finding.fnName &&
        finding.startPos < s.endPos &&
        finding.endPos > s.startPos,
    );
    if (overlaps) continue;
    acceptedBlockSpans.push(finding);
    add(
      "no-duplicate-blocks",
      finding.file,
      finding.startLine,
      finding.message,
    );
  }

  // Note: Orphan/unused modules (Rule 23) are canonically enforced by knip (SCN-184).
  for (const fullPath of allSrcFiles) {
    const rel = toPosixRel(rootDir, fullPath);
    const base = path.basename(rel);
    const isNextEntry =
      rel.startsWith("src/app/") && NEXT_APP_RESERVED_FILES.has(base);
    const isTopLevelEntry =
      rel === "src/proxy.ts" ||
      rel === "src/middleware.ts" ||
      rel === "src/types/database.ts" ||
      rel.endsWith(".d.ts");
    if (isNextEntry || isTopLevelEntry) continue;
    if (!importedRelTargets.has(rel)) continue;

    // Rule 24: Flag non-infrastructure src/lib/ and src/utils/ modules imported by only a single file in src/
    const isInfraLib =
      rel.startsWith("src/lib/supabase/") ||
      rel.startsWith("src/lib/security/") ||
      rel.startsWith("src/lib/errors/") ||
      rel.startsWith("src/lib/auth/");
    if (
      (rel.startsWith("src/lib/") && !isInfraLib) ||
      rel.startsWith("src/utils/")
    ) {
      const callers = importedByFiles.get(rel);
      if (callers && callers.size === 1) {
        const [onlyCaller] = [...callers];
        const isUtils = rel.startsWith("src/utils/");
        add(
          isUtils ? "no-single-caller-utils" : "no-single-caller-lib",
          rel,
          1,
          `Module "${rel}" is only imported by "${onlyCaller}"; inline single-caller helpers instead of elevating them to ${isUtils ? "src/utils/" : "src/lib/"}.`,
        );
      }
    }
  }

  // Rule 25: Flag exported functions in shared src/lib/ and src/utils/ modules used by <= 1 file in src/
  // Namespace import member accesses (ns.fn) are tracked in importedSymbolsByTarget (SCN-187).
  for (const expFn of libExportedFunctions) {
    const modCallers = importedByFiles.get(expFn.file);
    if (!modCallers || modCallers.size <= 1) continue; // Already flagged by Rule 23/24
    if (expFn.internalRefs > 0) continue; // Used internally by other exports in same module
    const symMapForFile = importedSymbolsByTarget.get(expFn.file);
    // For object-literal members (`obj.member`), only enforce if at least one member of `obj` is accessed directly
    if (expFn.parentObjectName) {
      const prefix = `${expFn.parentObjectName}.`;
      const hasAnyMemberAccess = symMapForFile
        ? [...symMapForFile.keys()].some((k) => k.startsWith(prefix))
        : false;
      if (!hasAnyMemberAccess) continue;
    }
    const symCallers = symMapForFile?.get(expFn.name);
    const callerCount = symCallers ? symCallers.size : 0;
    if (callerCount <= 1) {
      const onlyCaller =
        symCallers && callerCount === 1 ? [...symCallers][0] : null;
      const ruleId =
        expFn.kind === "utils"
          ? "no-single-caller-utils-export"
          : "no-single-caller-lib-export";
      add(
        ruleId,
        expFn.file,
        expFn.line,
        onlyCaller
          ? `Exported function "${expFn.name}" in "${expFn.file}" is only imported by "${onlyCaller}" in src/; inline it into "${onlyCaller}" instead of keeping a single-caller ${expFn.kind} export.`
          : `Exported function "${expFn.name}" in "${expFn.file}" is never imported in src/; remove unused export.`,
      );
    }
  }

  // Rule 25b: no-single-route-shared-component (deterministic anti-drift guard for src/components/shared/)
  // Resolve transitive consumer buckets in src/** (strictly excluding tests/**).
  {
    const resolveRouteBucket = (importerRel) => {
      if (importerRel.startsWith("src/components/shell/")) return "shell";
      if (
        importerRel.startsWith("src/app/") &&
        !importerRel.startsWith("src/app/api/")
      ) {
        const sub = importerRel.slice("src/app/".length);
        const markerIdx = sub.search(/(?:^|\/)(?:components|hooks|utils)\//);
        if (markerIdx >= 0) {
          const prefix = sub.slice(0, markerIdx).replace(/\/$/, "");
          return `route:${prefix || "root"}`;
        }
        const dir = path.posix.dirname(sub);
        return `route:${dir === "." ? "root" : dir}`;
      }
      return null;
    };

    const resolveSharedBuckets = (targetRel, visited = new Set()) => {
      const buckets = new Set();
      if (visited.has(targetRel)) return buckets;
      visited.add(targetRel);
      const callers = importedByFiles.get(targetRel);
      if (!callers) return buckets;
      for (const caller of callers) {
        if (caller.startsWith("src/components/shared/")) {
          const parentBuckets = resolveSharedBuckets(caller, visited);
          for (const b of parentBuckets) buckets.add(b);
        } else {
          const b = resolveRouteBucket(caller);
          if (b) buckets.add(b);
          else if (caller.startsWith("src/")) buckets.add(`other:${caller}`);
        }
      }
      return buckets;
    };

    for (const fullPath of allSrcFiles) {
      const rel = toPosixRel(rootDir, fullPath);
      if (!rel.startsWith("src/components/shared/")) continue;
      const callers = importedByFiles.get(rel);
      if (!callers || callers.size === 0) continue; // 0 production consumers handled by orphan/Knip check
      const buckets = resolveSharedBuckets(rel);
      if (buckets.size === 1) {
        const [onlyBucket] = [...buckets];
        if (onlyBucket.startsWith("route:")) {
          const routeSlug = onlyBucket.slice("route:".length);
          add(
            "no-single-route-shared-component",
            rel,
            1,
            `Shared module "${rel}" is only consumed by a single route ("${routeSlug}"); colocate it under src/app/${routeSlug}/ instead of src/components/shared/.`,
          );
        }
      }
    }
  }

  // Rule 26 & 27: src/types/ must contain ONLY 1:1 DB entities + enums/constants,
  // and DB entities may only be imported in src/services/ and src/dto/
  const dbTableNames = new Set();
  const dbRowEntityToTable = new Map(); // entityTypeName -> tableName
  const typeSlugToTable = new Map(); // src/types/<slug>.ts -> tableName
  const dbTypesPath = path.join(srcDir, "types", "database.ts");
  if (fs.existsSync(dbTypesPath)) {
    const dbSf = parseSourceFile(dbTypesPath);
    function visitDbTypes(node) {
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
            dbTableNames.add(tableName);
            for (const sub of tblMember.type.members) {
              if (
                ts.isPropertySignature(sub) &&
                ts.isIdentifier(sub.name) &&
                sub.name.text === "Row" &&
                sub.type
              ) {
                const rowText = sub.type.getText(dbSf);
                const asRowMatch = rowText.match(
                  /\bAsRow<\s*([A-Za-z0-9_]+)\s*>/,
                );
                const directMatch = rowText.match(/^([A-Z][A-Za-z0-9_]+)$/);
                const entityName = asRowMatch?.[1] ?? directMatch?.[1];
                if (entityName) {
                  dbRowEntityToTable.set(entityName, tableName);
                }
              }
            }
          }
        }
      }
      ts.forEachChild(node, visitDbTypes);
    }
    visitDbTypes(dbSf);
  }

  function findMatchingDbTable(slug, entityDecls) {
    const snake = slug.replace(/-/g, "_");
    if (dbTableNames.has(snake)) return snake;
    for (const decl of entityDecls) {
      const tbl = dbRowEntityToTable.get(decl.name);
      if (tbl) return tbl;
    }
    return null;
  }

  for (const fullPath of allSrcFiles) {
    const rel = toPosixRel(rootDir, fullPath);
    if (
      !rel.startsWith("src/types/") ||
      rel === "src/types/database.ts" ||
      rel === "src/types/index.ts"
    ) {
      continue;
    }
    const sf = parseSourceFile(fullPath);
    const symMap = new Map();
    typeSymbolKindByTarget.set(rel, symMap);

    let hasEntityDeclaration = false;
    let firstEntityLine = 1;
    const constNames = new Set();
    const entityDecls = [];

    for (const stmt of sf.statements) {
      if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) {
            constNames.add(decl.name.text);
            symMap.set(decl.name.text, "const_or_enum");
          }
        }
      }
    }

    for (const stmt of sf.statements) {
      if (ts.isInterfaceDeclaration(stmt) && hasExportModifier(stmt)) {
        hasEntityDeclaration = true;
        if (firstEntityLine === 1) firstEntityLine = getLine(sf, stmt);
        symMap.set(stmt.name.text, "entity");
        entityDecls.push({
          name: stmt.name.text,
          line: getLine(sf, stmt),
          kind: "interface",
          node: stmt,
        });
      } else if (ts.isTypeAliasDeclaration(stmt) && hasExportModifier(stmt)) {
        const typeText = stmt.type.getText(sf);
        const isEnumFromConst = /\btypeof\s+[A-Za-z0-9_]+/.test(typeText);
        if (isEnumFromConst) {
          symMap.set(stmt.name.text, "const_or_enum");
        } else {
          hasEntityDeclaration = true;
          if (firstEntityLine === 1) firstEntityLine = getLine(sf, stmt);
          symMap.set(stmt.name.text, "entity");
          entityDecls.push({
            name: stmt.name.text,
            line: getLine(sf, stmt),
            kind: "type",
            node: stmt,
          });
        }
      } else if (ts.isEnumDeclaration(stmt) && hasExportModifier(stmt)) {
        symMap.set(stmt.name.text, "const_or_enum");
      }
    }

    if (hasEntityDeclaration && dbTableNames.size > 0) {
      const slug = path.basename(rel, ".ts");
      const matchedTable = findMatchingDbTable(slug, entityDecls);
      if (matchedTable) {
        typeSlugToTable.set(slug, matchedTable);
      }
      if (!matchedTable) {
        add(
          "types-db-only-and-constants",
          rel,
          firstEntityLine,
          `Type file "${rel}" exports non-enum interfaces/types without a matching table in src/types/database.ts; src/types/ may only contain 1:1 DB entities and enums/constants (move non-DB shapes to src/dto/).`,
        );
      } else {
        const baseEntityDecls = entityDecls.filter(
          (d) => !/(?:Insert|Update)$/.test(d.name),
        );
        if (baseEntityDecls.length > 1) {
          const tableNorm = matchedTable
            .replace(/_/g, "")
            .replace(/ies$/, "y")
            .replace(/s$/, "")
            .toLowerCase();
          const primary =
            baseEntityDecls.find((d) => d.name.toLowerCase() === tableNorm) ??
            baseEntityDecls[baseEntityDecls.length - 1];
          for (const decl of baseEntityDecls) {
            if (decl !== primary) {
              add(
                "types-db-only-and-constants",
                rel,
                decl.line,
                `Sub-object/item type "${decl.name}" in "${rel}" must be inlined directly on "${primary.name}" instead of declaring a separate exported type.`,
              );
            }
          }
        }
      }
    }
  }

  // Dynamic single-table ownership verification across all src/services/*.service.ts
  for (const [svcRel, queries] of serviceTableQueries.entries()) {
    const svcSlug = path.basename(svcRel, ".service.ts");
    const expectedTable =
      typeSlugToTable.get(svcSlug) ??
      (dbTableNames.has(svcSlug.replace(/-/g, "_"))
        ? svcSlug.replace(/-/g, "_")
        : null);
    const distinctTables = Array.from(new Set(queries.map((q) => q.tableName)));
    if (distinctTables.length > 1) {
      const primaryTable = expectedTable ?? distinctTables[0];
      for (const q of queries) {
        if (q.tableName !== primaryTable) {
          add(
            "single-table-service-ownership",
            svcRel,
            q.line,
            `${path.basename(svcRel)} queries multiple tables (${distinctTables.join(", ")}) (ADR-0011 #7); each service may own at most one table.`,
          );
        }
      }
    } else if (dbTableNames.size > 0) {
      for (const q of queries) {
        if (expectedTable && q.tableName !== expectedTable) {
          add(
            "single-table-service-ownership",
            svcRel,
            q.line,
            `${path.basename(svcRel)} queries foreign table "${q.tableName}" (ADR-0011 #7); expected owned table "${expectedTable}".`,
          );
        } else if (!expectedTable) {
          add(
            "single-table-service-ownership",
            svcRel,
            q.line,
            `${path.basename(svcRel)} has no matching domain table in src/types/database.ts but directly queries "${q.tableName}" (ADR-0011 #7); orchestrate via the table's owning service instead.`,
          );
        }
      }
    }
  }
  for (const [tableName, owners] of tableOwners.entries()) {
    if (owners.size > 1) {
      const ownerList = Array.from(owners).sort();
      for (const svcRel of ownerList) {
        const firstHit = serviceTableQueries
          .get(svcRel)
          ?.find((q) => q.tableName === tableName);
        add(
          "single-table-service-ownership",
          svcRel,
          firstHit?.line ?? 1,
          `Table "${tableName}" is queried by multiple services (${ownerList.join(", ")}) (ADR-0011 #7); assign single-table ownership to one service.`,
        );
      }
    }
  }

  // Resolve src/types/index.ts re-exports for entity classification
  const indexKindMap = new Map();
  for (const reexp of typeIndexReexports) {
    const srcKind = typeSymbolKindByTarget
      .get(reexp.sourceRel)
      ?.get(reexp.origName);
    if (srcKind) indexKindMap.set(reexp.exportName, srcKind);
  }
  typeSymbolKindByTarget.set("src/types/index.ts", indexKindMap);

  for (const imp of typeImportRecords) {
    const kind = typeSymbolKindByTarget
      .get(imp.resolvedTarget)
      ?.get(imp.symbolName);
    if (kind === "entity") {
      const guidance = isClientDtoConsumer(imp.file)
        ? `client modules must not import from src/types/; use server-anchored DTO types from @/dto/* (or indexed properties like ExpenseResource["splitMethod"]) instead.`
        : `use DTO types (*Request/*Output/*Resource/*Response) or as-const enums/constants instead.`;
      add(
        "no-entity-outside-service-or-dto",
        imp.file,
        imp.line,
        `Entity type "${imp.symbolName}" from "${imp.resolvedTarget}" may only be imported in src/services/ or src/dto/; ${guidance}`,
      );
    }
  }

  // Rule 29: Ensure every DTO file and every client-imported DTO symbol in src/dto/ is server-anchored
  // (used directly by src/controllers/, src/services/, or src/app/api/, or transitively referenced by one that is).
  const dtoRefsFrom = new Map(); // "rel::name" -> Set<"rel::name">
  for (const [key, decl] of dtoDeclsByKey.entries()) {
    const out = new Set();
    dtoRefsFrom.set(key, out);
    function collectDtoRefs(node) {
      if (ts.isIdentifier(node)) {
        const sameKey = `${decl.rel}::${node.text}`;
        if (sameKey !== key && dtoDeclsByKey.has(sameKey)) {
          out.add(sameKey);
        } else if (decl.fileImports.has(node.text)) {
          const imp = decl.fileImports.get(node.text);
          const impKey = `${imp.targetRel}::${imp.origName}`;
          if (dtoDeclsByKey.has(impKey)) {
            out.add(impKey);
          }
        }
      }
      ts.forEachChild(node, collectDtoRefs);
    }
    for (const declNode of decl.nodes) {
      collectDtoRefs(declNode);
    }
  }
  for (const reexp of dtoReexports) {
    const fromKey = `${reexp.fromRel}::${reexp.exportName}`;
    const toKey = `${reexp.targetRel}::${reexp.origName}`;
    let out = dtoRefsFrom.get(fromKey);
    if (!out) {
      out = new Set();
      dtoRefsFrom.set(fromKey, out);
    }
    out.add(toKey);
  }
  for (const star of dtoStarReexports) {
    for (const sym of dtoExportedSymbolsByFile.get(star.targetRel) ?? []) {
      const fromKey = `${star.fromRel}::${sym}`;
      const toKey = `${star.targetRel}::${sym}`;
      let out = dtoRefsFrom.get(fromKey);
      if (!out) {
        out = new Set();
        dtoRefsFrom.set(fromKey, out);
      }
      out.add(toKey);
    }
  }

  const serverAnchoredDtoFiles = new Set();
  const serverAnchoredDtoSymbols = new Set();
  const dtoSymbolQueue = [];
  const dtoFileQueue = [];

  for (const dtoRel of dtoFileSet) {
    const callers = importedByFiles.get(dtoRel);
    if (!callers) continue;
    const backendCallers = [...callers].filter(isBackendDtoConsumer);
    if (backendCallers.length === 0) continue;

    if (!serverAnchoredDtoFiles.has(dtoRel)) {
      serverAnchoredDtoFiles.add(dtoRel);
      dtoFileQueue.push(dtoRel);
    }

    const symMap = importedSymbolsByTarget.get(dtoRel);
    if (symMap) {
      for (const [symName, symCallers] of symMap.entries()) {
        if ([...symCallers].some(isBackendDtoConsumer)) {
          const k = `${dtoRel}::${symName}`;
          if (!serverAnchoredDtoSymbols.has(k)) {
            serverAnchoredDtoSymbols.add(k);
            dtoSymbolQueue.push(k);
          }
        }
      }
    }

    if (backendNamespaceImportedTargets.has(dtoRel)) {
      for (const symName of dtoExportedSymbolsByFile.get(dtoRel) ?? []) {
        const k = `${dtoRel}::${symName}`;
        if (!serverAnchoredDtoSymbols.has(k)) {
          serverAnchoredDtoSymbols.add(k);
          dtoSymbolQueue.push(k);
        }
      }
    }
  }

  // Propagate file-level anchoring across src/dto/ -> src/dto/ imports
  while (dtoFileQueue.length > 0) {
    const curFile = dtoFileQueue.shift();
    for (const depFile of dtoFileImports.get(curFile) ?? []) {
      if (!serverAnchoredDtoFiles.has(depFile)) {
        serverAnchoredDtoFiles.add(depFile);
        dtoFileQueue.push(depFile);
      }
    }
  }

  // Propagate symbol-level anchoring across DTO type/re-export references
  while (dtoSymbolQueue.length > 0) {
    const curKey = dtoSymbolQueue.shift();
    const sepIdx = curKey.indexOf("::");
    if (sepIdx !== -1) {
      const curRel = curKey.slice(0, sepIdx);
      if (!serverAnchoredDtoFiles.has(curRel)) {
        serverAnchoredDtoFiles.add(curRel);
      }
    }
    for (const nextKey of dtoRefsFrom.get(curKey) ?? []) {
      if (!serverAnchoredDtoSymbols.has(nextKey)) {
        serverAnchoredDtoSymbols.add(nextKey);
        dtoSymbolQueue.push(nextKey);
      }
    }
  }

  for (const { rel } of dtoSourceFiles) {
    if (path.basename(rel, ".ts") === "index") continue;

    // File-level guard: a DTO file must be used on the server (directly or via another server DTO)
    if (!serverAnchoredDtoFiles.has(rel)) {
      const clientCallers = [...(importedByFiles.get(rel) ?? [])]
        .filter(isClientDtoConsumer)
        .sort();
      const callerNote =
        clientCallers.length > 0
          ? ` (imported only by client files such as ${clientCallers.slice(0, 2).join(", ")}${clientCallers.length > 2 ? `, +${clientCallers.length - 2} more` : ""})`
          : "";
      add(
        "dto-server-anchored",
        rel,
        1,
        `DTO module "${rel}" is never used on the server (src/controllers/, src/services/, or src/app/api/)${callerNote}; src/dto/ is strictly for server-anchored API/domain contracts — delete client/UI DTO files and reuse existing server DTOs, primitives, inline parameter types, or component *Props instead.`,
      );
      continue;
    }

    // Symbol-level guard: even inside a valid server DTO file, every client-imported DTO symbol must be server-anchored
    const symMap = importedSymbolsByTarget.get(rel);
    if (!symMap) continue;
    for (const [symName, callers] of symMap.entries()) {
      const clientCallers = [...callers].filter(isClientDtoConsumer).sort();
      if (clientCallers.length === 0) continue;
      const key = `${rel}::${symName}`;
      if (serverAnchoredDtoSymbols.has(key)) continue;
      const decl = dtoDeclsByKey.get(key);
      if (decl && !decl.isTypeDecl) continue;
      const line = decl?.line ?? 1;
      const callerSample = `${clientCallers.slice(0, 2).join(", ")}${clientCallers.length > 2 ? ` (+${clientCallers.length - 2} more)` : ""}`;
      add(
        "dto-server-anchored",
        rel,
        line,
        `DTO "${symName}" is imported by client code (${callerSample}) but is never used on the server (src/controllers/, src/services/, or src/app/api/); do not place client-only UI/composite state types in src/dto/ (even under *Request/*Response/*Resource names) — bind the contract on the server or reuse existing server DTOs directly.`,
      );
    }
  }

  // Rule 22: Flag single-use internal helper functions (unnecessary boilerplate)
  for (const helper of internalHelpers) {
    if (helper.skipSingleUseCheck) continue;
    const key = `${helper.file}:${helper.line}:${helper.name}`;
    if (reportedHelperKeys.has(key)) continue;
    if (helper.externalRefs <= 1) {
      add(
        "no-single-use-helpers",
        helper.file,
        helper.line,
        `Internal helper "${helper.name}" (${helper.lineSpan} lines) is only used ${helper.externalRefs === 0 ? "0 times" : "once"} in this file; inline it instead of adding single-use boilerplate.`,
      );
    }
  }

  const paths = Array.isArray(options.paths) ? options.paths : [];
  const rule = options.rule ?? null;
  const scopedViolations = violations.filter((v) => {
    if (rule && v.ruleId !== rule) return false;
    if (paths.length > 0 && !matchesPathPrefix(v.file, paths)) return false;
    return true;
  });
  const scopedWarnings = warnings.filter((w) => {
    if (rule && w.ruleId !== rule) return false;
    if (paths.length > 0 && !matchesPathPrefix(w.file, paths)) return false;
    return true;
  });

  return {
    ok: scopedViolations.length === 0,
    totalViolations: scopedViolations.length,
    totalWarnings: scopedWarnings.length,
    violations: scopedViolations,
    warnings: scopedWarnings,
  };
}

function parseCliArgs(argv) {
  const args = {
    root: process.cwd(),
    json: false,
    verbose: false,
    rule: null,
    paths: [],
  };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg.startsWith("--root=")) args.root = arg.slice("--root=".length);
    else if (arg.startsWith("--rule=")) args.rule = arg.slice("--rule=".length);
    else if (arg.startsWith("--path=")) {
      const raw = arg.slice("--path=".length);
      for (const p of raw.split(",")) {
        const norm = p.trim().replace(/\\/g, "/").replace(/^\.\//, "");
        if (norm) args.paths.push(norm);
      }
    }
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const rootDir = path.resolve(args.root);
  const result = runArchitecturePatternAudit(rootDir, {
    paths: args.paths,
    rule: args.rule,
  });

  const filtered = result.violations;

  const byRule = new Map();
  for (const v of filtered) {
    const list = byRule.get(v.ruleId) ?? [];
    list.push(v);
    byRule.set(v.ruleId, list);
  }

  const filteredWarnings = result.warnings ?? [];
  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: filtered.length === 0,
          totalViolations: filtered.length,
          totalWarnings: filteredWarnings.length,
          summaryByRule: Object.fromEntries(
            Array.from(byRule.entries()).map(([k, list]) => [k, list.length]),
          ),
          violations: filtered,
          warnings: filteredWarnings,
        },
        null,
        2,
      ),
    );
  } else if (filtered.length === 0) {
    console.log(
      `[tier1:arch-patterns] PASS — 0 architecture pattern violations found${filteredWarnings.length > 0 ? ` (${filteredWarnings.length} warning(s))` : ""}.`,
    );
    for (const w of filteredWarnings) {
      console.log(`  [WARN] ${w.file}:${w.line} (${w.ruleId}) — ${w.message}`);
    }
  } else {
    console.log(
      `[tier1:arch-patterns] FAIL — ${filtered.length} violation(s) across ${byRule.size} rule(s):\n`,
    );
    const maxPerRule = args.verbose ? Infinity : 5;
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

  process.exit(filtered.length === 0 ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
