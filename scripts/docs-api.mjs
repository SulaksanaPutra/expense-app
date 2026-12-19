import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = process.cwd();
const CATCHALL_ROUTE_PATH = path.join(
  ROOT,
  "src",
  "app",
  "api",
  "[[...route]]",
  "route.ts",
);
const PUBLIC_ALLOWLIST_PATH = path.join(
  ROOT,
  "verifications",
  "tier1",
  "api",
  "public-endpoints-allowlist.json",
);
const OPENAPI_OUTPUT_PATH = path.join(
  ROOT,
  "docs",
  "architecture",
  "openapi.json",
);
const ROUTES_MD_OUTPUT_PATH = path.join(
  ROOT,
  "docs",
  "architecture",
  "api-routes.md",
);

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const METHOD_LOWER_SET = new Set(["get", "post", "put", "patch", "delete"]);

const STATUS_DESCRIPTIONS = {
  200: "OK",
  201: "Created",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  500: "Internal Server Error",
  501: "Not Implemented",
  503: "Service Unavailable",
};

function asciiCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function getStringLiteralText(node) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return null;
}

function toOpenApiPath(rawPath, basePath) {
  const withLeadingSlash = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const fullPath =
    basePath &&
    !withLeadingSlash.startsWith(`${basePath}/`) &&
    withLeadingSlash !== basePath
      ? `${basePath}${withLeadingSlash === "/" ? "" : withLeadingSlash}`
      : withLeadingSlash;

  // Convert Hono :param segments to OpenAPI {param}
  return fullPath.replace(/:([A-Za-z0-9_]+)(?:\{[^}]+\})?/g, "{$1}");
}

function extractPathParams(openApiPath) {
  const params = [];
  const re = /\{([^}]+)\}/g;
  let match;
  while ((match = re.exec(openApiPath)) !== null) {
    params.push(match[1]);
  }
  return params;
}

const DEFAULT_PUBLIC_OPERATIONS = [
  "GET /api/health",
  "GET /api/ready",
  "GET /api/auth/callback",
  "POST /api/auth/magic-link",
  "POST /api/auth/oauth/google",
  "GET /api/auth/passkey",
  "POST /api/auth/passkey",
  "POST /api/auth/passkey/{action}",
  "POST /api/auth/sign-out",
  "GET /api/dev/demo-login",
];

function loadPublicOperationsAllowlist() {
  const publicOps = new Set(DEFAULT_PUBLIC_OPERATIONS);
  if (!fs.existsSync(PUBLIC_ALLOWLIST_PATH)) {
    return publicOps;
  }
  const raw = JSON.parse(fs.readFileSync(PUBLIC_ALLOWLIST_PATH, "utf8"));
  const ops = Array.isArray(raw?.operations) ? raw.operations : [];
  for (const entry of ops) {
    if (
      entry &&
      typeof entry.method === "string" &&
      typeof entry.path === "string"
    ) {
      publicOps.add(`${entry.method.toUpperCase()} ${entry.path}`);
    }
  }
  return publicOps;
}

/**
 * Indexes all DTO type aliases/interfaces under `src/dto/*.ts` and all controller
 * method return types under `src/controllers/*.controller.ts` so `200`/`201`
 * OpenAPI response schemas reflect the actual TypeScript contract (`data: T[]` vs `data: T`).
 */
function buildControllerResponseSchemaIndex() {
  const dtoDir = path.join(ROOT, "src", "dto");
  const controllersDir = path.join(ROOT, "src", "controllers");

  // Map typeName -> "array-envelope" | "object-envelope" | "direct-object"
  const dtoShapeByType = new Map();

  if (fs.existsSync(dtoDir)) {
    for (const entry of fs.readdirSync(dtoDir)) {
      if (!entry.endsWith(".ts")) continue;
      const fullPath = path.join(dtoDir, entry);
      const src = fs.readFileSync(fullPath, "utf8");
      const sf = ts.createSourceFile(
        fullPath,
        src,
        ts.ScriptTarget.Latest,
        true,
      );

      for (const stmt of sf.statements) {
        if (ts.isTypeAliasDeclaration(stmt)) {
          const name = stmt.name.text;
          const typeNode = stmt.type;
          if (
            ts.isTypeReferenceNode(typeNode) &&
            ts.isIdentifier(typeNode.typeName) &&
            typeNode.typeName.text === "ApiResponse" &&
            typeNode.typeArguments &&
            typeNode.typeArguments.length >= 1
          ) {
            const firstArg = typeNode.typeArguments[0];
            const isArray =
              ts.isArrayTypeNode(firstArg) ||
              (ts.isTypeReferenceNode(firstArg) &&
                ts.isIdentifier(firstArg.typeName) &&
                (firstArg.typeName.text === "Array" ||
                  firstArg.typeName.text === "ReadonlyArray"));
            dtoShapeByType.set(
              name,
              isArray ? "array-envelope" : "object-envelope",
            );
          } else {
            dtoShapeByType.set(name, "direct-object");
          }
        } else if (ts.isInterfaceDeclaration(stmt)) {
          const name = stmt.name.text;
          const extendsApiResp = stmt.heritageClauses?.some((hc) =>
            hc.types.some(
              (t) =>
                ts.isIdentifier(t.expression) &&
                t.expression.text === "ApiResponse",
            ),
          );
          if (extendsApiResp) {
            const apiClause = stmt.heritageClauses
              ?.flatMap((hc) => hc.types)
              .find(
                (t) =>
                  ts.isIdentifier(t.expression) &&
                  t.expression.text === "ApiResponse",
              );
            const firstArg = apiClause?.typeArguments?.[0];
            const isArray =
              Boolean(firstArg) &&
              (ts.isArrayTypeNode(firstArg) ||
                (ts.isTypeReferenceNode(firstArg) &&
                  ts.isIdentifier(firstArg.typeName) &&
                  (firstArg.typeName.text === "Array" ||
                    firstArg.typeName.text === "ReadonlyArray")));
            dtoShapeByType.set(
              name,
              isArray ? "array-envelope" : "object-envelope",
            );
          } else {
            const dataProp = stmt.members.find(
              (m) =>
                ts.isPropertySignature(m) &&
                ts.isIdentifier(m.name) &&
                m.name.text === "data" &&
                m.type,
            );
            if (dataProp && ts.isPropertySignature(dataProp) && dataProp.type) {
              const isArray =
                ts.isArrayTypeNode(dataProp.type) ||
                (ts.isTypeReferenceNode(dataProp.type) &&
                  ts.isIdentifier(dataProp.type.typeName) &&
                  (dataProp.type.typeName.text === "Array" ||
                    dataProp.type.typeName.text === "ReadonlyArray"));
              dtoShapeByType.set(
                name,
                isArray ? "array-envelope" : "object-envelope",
              );
            } else {
              dtoShapeByType.set(name, "direct-object");
            }
          }
        }
      }
    }
  }

  function classifyReturnTypeNode(typeNode, sf) {
    if (!typeNode) return null;
    let unwrapped = typeNode;
    if (
      ts.isTypeReferenceNode(unwrapped) &&
      ts.isIdentifier(unwrapped.typeName) &&
      unwrapped.typeName.text === "Promise" &&
      unwrapped.typeArguments?.length === 1
    ) {
      unwrapped = unwrapped.typeArguments[0];
    }
    if (unwrapped.kind === ts.SyntaxKind.NeverKeyword) {
      return null;
    }
    if (
      ts.isTypeReferenceNode(unwrapped) &&
      ts.isIdentifier(unwrapped.typeName)
    ) {
      const refName = unwrapped.typeName.text;
      if (refName === "ApiResponse" && unwrapped.typeArguments?.length >= 1) {
        const arg0 = unwrapped.typeArguments[0];
        const isArray =
          ts.isArrayTypeNode(arg0) ||
          (ts.isTypeReferenceNode(arg0) &&
            ts.isIdentifier(arg0.typeName) &&
            (arg0.typeName.text === "Array" ||
              arg0.typeName.text === "ReadonlyArray"));
        return isArray ? "array-envelope" : "object-envelope";
      }
      if (dtoShapeByType.has(refName)) {
        return dtoShapeByType.get(refName);
      }
    }
    const text = unwrapped.getText(sf);
    if (/\bdata\s*:[^;{}]*\[\]/.test(text)) return "array-envelope";
    if (/\bdata\s*:/.test(text)) return "object-envelope";
    return "direct-object";
  }

  // Map `${controllerVar}.${methodName}` -> shape
  const controllerMethodShapes = new Map();

  if (fs.existsSync(controllersDir)) {
    for (const entry of fs.readdirSync(controllersDir)) {
      if (!entry.endsWith(".controller.ts")) continue;
      const fullPath = path.join(controllersDir, entry);
      const src = fs.readFileSync(fullPath, "utf8");
      const sf = ts.createSourceFile(
        fullPath,
        src,
        ts.ScriptTarget.Latest,
        true,
      );

      const localFnShapes = new Map();
      for (const stmt of sf.statements) {
        if (ts.isFunctionDeclaration(stmt) && stmt.name) {
          localFnShapes.set(
            stmt.name.text,
            classifyReturnTypeNode(stmt.type, sf),
          );
        } else if (ts.isVariableStatement(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (
              ts.isIdentifier(decl.name) &&
              decl.initializer &&
              (ts.isArrowFunction(decl.initializer) ||
                ts.isFunctionExpression(decl.initializer))
            ) {
              localFnShapes.set(
                decl.name.text,
                classifyReturnTypeNode(decl.initializer.type, sf),
              );
            }
          }
        }
      }

      for (const stmt of sf.statements) {
        if (!ts.isVariableStatement(stmt)) continue;
        const isExported = stmt.modifiers?.some(
          (m) => m.kind === ts.SyntaxKind.ExportKeyword,
        );
        if (!isExported) continue;
        for (const decl of stmt.declarationList.declarations) {
          if (
            ts.isIdentifier(decl.name) &&
            decl.initializer &&
            ts.isObjectLiteralExpression(decl.initializer)
          ) {
            const controllerVar = decl.name.text;
            for (const prop of decl.initializer.properties) {
              if (ts.isShorthandPropertyAssignment(prop)) {
                const fnName = prop.name.text;
                const shape = localFnShapes.get(fnName) ?? null;
                if (shape)
                  controllerMethodShapes.set(
                    `${controllerVar}.${fnName}`,
                    shape,
                  );
              } else if (
                ts.isPropertyAssignment(prop) &&
                ts.isIdentifier(prop.name)
              ) {
                const exportName = prop.name.text;
                let shape = null;
                if (ts.isIdentifier(prop.initializer)) {
                  shape = localFnShapes.get(prop.initializer.text) ?? null;
                } else if (
                  ts.isArrowFunction(prop.initializer) ||
                  ts.isFunctionExpression(prop.initializer)
                ) {
                  shape = classifyReturnTypeNode(prop.initializer.type, sf);
                }
                if (shape)
                  controllerMethodShapes.set(
                    `${controllerVar}.${exportName}`,
                    shape,
                  );
              } else if (
                ts.isMethodDeclaration(prop) &&
                ts.isIdentifier(prop.name)
              ) {
                const shape = classifyReturnTypeNode(prop.type, sf);
                if (shape)
                  controllerMethodShapes.set(
                    `${controllerVar}.${prop.name.text}`,
                    shape,
                  );
              }
            }
          }
        }
      }
    }
  }

  return controllerMethodShapes;
}

function shapeToOpenApiSchema(shape) {
  if (shape === "array-envelope") {
    return {
      type: "object",
      required: ["data"],
      properties: {
        data: {
          type: "array",
          items: { type: "object" },
        },
        meta: { type: "object" },
      },
    };
  }
  if (shape === "object-envelope") {
    return {
      type: "object",
      required: ["data"],
      properties: {
        data: { type: "object" },
        meta: { type: "object" },
      },
    };
  }
  if (shape === "direct-object") {
    return { type: "object" };
  }
  return null;
}

function extractControllerRefFromHandler(handlerNode, sourceFile) {
  if (!handlerNode) return null;
  const text = handlerNode.getText(sourceFile);
  const match = text.match(/\b([a-zA-Z0-9_$]+Controller)\.([a-zA-Z0-9_$]+)\b/);
  return match ? `${match[1]}.${match[2]}` : null;
}

function defaultStatusesForOperation(method, openApiPath, handlerNode) {
  if (openApiPath === "/api/health") return [200, 400];
  if (openApiPath === "/api/ready") return [200, 400, 503];
  if (openApiPath === "/api/auth/passkey") {
    return method === "GET" ? [200, 400, 501] : [200, 400, 409, 501];
  }

  const handlerText = handlerNode ? handlerNode.getText() : "";
  const explicitStatuses = new Set();
  const statusRe = /\bc\.json\s*\([^,]+,\s*(\d{3})\s*\)/g;
  let m;
  while ((m = statusRe.exec(handlerText)) !== null) {
    explicitStatuses.add(Number(m[1]));
  }
  const dispatchStatusMatch = handlerText.match(
    /\bdispatch(?:WithOrigin|WithDeviceMeta)?\s*\([^,]+,\s*(\d{3})\s*\)/,
  );
  if (dispatchStatusMatch) {
    explicitStatuses.add(Number(dispatchStatusMatch[1]));
  }

  const successCode = explicitStatuses.has(201)
    ? 201
    : explicitStatuses.has(200)
      ? 200
      : method === "POST"
        ? 201
        : 200;

  return [successCode, 400, 401, 403, 404, 500].sort((a, b) => a - b);
}

function parseCatchAllRouteFile(
  filePath,
  controllerMethodShapes,
  publicAllowlist,
) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing catch-all route file: ${filePath}`);
  }

  const sourceText = fs.readFileSync(filePath, "utf8");
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
  );
  const sourceRelative = path.relative(ROOT, filePath).replace(/\\/g, "/");

  const basePathMatch = sourceText.match(
    /\.basePath\(\s*["']([^"']+)["']\s*\)/,
  );
  const basePath = basePathMatch
    ? basePathMatch[1].replace(/\/+$/, "")
    : "/api";

  const operations = [];

  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const propName = node.expression.name.text.toLowerCase();
      if (METHOD_LOWER_SET.has(propName) && node.arguments.length >= 2) {
        const rawPath = getStringLiteralText(node.arguments[0]);
        if (rawPath && rawPath.startsWith("/")) {
          const method = propName.toUpperCase();
          const openApiPath = toOpenApiPath(rawPath, basePath);
          const pathParams = extractPathParams(openApiPath);
          const firstSeg =
            openApiPath
              .replace(/^\/api\/?/, "")
              .split("/")
              .find((s) => s && !s.startsWith("{")) ?? "api";
          const handlerNode = node.arguments[node.arguments.length - 1];
          const controllerRef = extractControllerRefFromHandler(
            handlerNode,
            sourceFile,
          );
          const responseShape = controllerRef
            ? (controllerMethodShapes.get(controllerRef) ?? null)
            : null;
          const successSchema = shapeToOpenApiSchema(responseShape);
          const statuses = defaultStatusesForOperation(
            method,
            openApiPath,
            handlerNode,
          );
          const responses = {};
          for (const code of statuses) {
            const respEntry = {
              description: STATUS_DESCRIPTIONS[code] || `HTTP ${code}`,
            };
            if ((code === 200 || code === 201) && successSchema) {
              respEntry.content = {
                "application/json": {
                  schema: successSchema,
                },
              };
            }
            responses[String(code)] = respEntry;
          }

          const isPublic = publicAllowlist.has(`${method} ${openApiPath}`);

          operations[operations.length] = {
            openApiPath,
            pathParams,
            method,
            tags: [firstSeg],
            summary: `${method} ${openApiPath}`,
            statuses,
            responses,
            isPublic,
            sourceRelative,
          };
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return operations;
}

function buildOperationId(method, openApiPath) {
  const slug = openApiPath
    .replace(/^\/api\/?/, "")
    .replace(/[{}]/g, "")
    .split("/")
    .filter(Boolean)
    .map((part) => part.replace(/[^A-Za-z0-9]+/g, "_"))
    .join("_");
  return `${method.toLowerCase()}_${slug || "root"}`;
}

function main() {
  const controllerMethodShapes = buildControllerResponseSchemaIndex();
  const publicAllowlist = loadPublicOperationsAllowlist();
  const allOperations = parseCatchAllRouteFile(
    CATCHALL_ROUTE_PATH,
    controllerMethodShapes,
    publicAllowlist,
  );

  const byPath = new Map();
  for (const op of allOperations) {
    if (!byPath.has(op.openApiPath)) {
      byPath.set(op.openApiPath, []);
    }
    byPath.get(op.openApiPath).push(op);
  }

  const sortedPaths = Array.from(byPath.keys()).sort(asciiCompare);
  const pathsObject = {};
  const markdownRows = [];

  for (const openApiPath of sortedPaths) {
    const ops = byPath.get(openApiPath);
    ops.sort(
      (a, b) => HTTP_METHODS.indexOf(a.method) - HTTP_METHODS.indexOf(b.method),
    );

    const pathParams = ops[0].pathParams;
    const pathItem = {};
    if (pathParams.length > 0) {
      pathItem.parameters = pathParams.map((param) => ({
        name: param,
        in: "path",
        required: true,
        schema: { type: "string" },
      }));
    }

    for (const op of ops) {
      const hasRequestBody =
        op.method === "POST" || op.method === "PUT" || op.method === "PATCH";
      const opObject = {
        operationId: buildOperationId(op.method, op.openApiPath),
        tags: op.tags,
        summary: op.summary,
        ...(op.isPublic ? { security: [] } : {}),
        ...(hasRequestBody
          ? {
              requestBody: {
                required: op.method === "PATCH" || op.method === "PUT",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                    },
                  },
                },
              },
            }
          : {}),
        responses: op.responses,
      };
      pathItem[op.method.toLowerCase()] = opObject;

      markdownRows[markdownRows.length] = {
        path: op.openApiPath,
        method: op.method,
        tag: op.tags[0] || "api",
        params: pathParams.map((p) => `\`${p}\``).join(", ") || "-",
        statuses: op.statuses.join(", "),
        summary: op.summary
          .replace(/[\\|]/g, (ch) => `\\${ch}`)
          .replace(/\r?\n/g, " "),
        source: op.sourceRelative,
      };
    }

    pathsObject[openApiPath] = pathItem;
  }

  const openApiDoc = {
    openapi: "3.1.0",
    info: {
      title: "LedgerSplit API",
      version: "2.0.0",
      description:
        "Deterministic OpenAPI 3.1.0 specification generated from src/app/api/[[...route]]/route.ts.",
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
        },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: pathsObject,
  };

  const mdLines = [
    "# API Routes Reference",
    "",
    "Deterministically generated from `src/app/api/[[...route]]/route.ts` via `npm run docs:api`.",
    "",
    "- **OpenAPI Spec:** [`docs/architecture/openapi.json`](./openapi.json)",
    `- **Total Endpoints:** ${markdownRows.length} operations across ${sortedPaths.length} paths`,
    "",
    "| Path | Method | Tag | Path Params | Status Codes | Summary | Source |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const row of markdownRows) {
    mdLines[mdLines.length] =
      `| \`${row.path}\` | \`${row.method}\` | \`${row.tag}\` | ${row.params} | ${row.statuses} | ${row.summary} | \`${row.source}\` |`;
  }
  mdLines.push("");

  fs.mkdirSync(path.dirname(OPENAPI_OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(
    OPENAPI_OUTPUT_PATH,
    JSON.stringify(openApiDoc, null, 2) + "\n",
    "utf8",
  );
  fs.writeFileSync(ROUTES_MD_OUTPUT_PATH, mdLines.join("\n"), "utf8");

  console.log(
    `Generated ${path.relative(ROOT, OPENAPI_OUTPUT_PATH).replace(/\\/g, "/")} and ${path.relative(ROOT, ROUTES_MD_OUTPUT_PATH).replace(/\\/g, "/")} (${markdownRows.length} operations across ${sortedPaths.length} paths).`,
  );
}

main();
