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
const OPENAPI_OUTPUT_PATH = path.join(ROOT, "docs", "architecture", "openapi.json");
const ROUTES_MD_OUTPUT_PATH = path.join(ROOT, "docs", "architecture", "api-routes.md");

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const METHOD_LOWER_SET = new Set(["get", "post", "put", "patch", "delete"]);

const STATUS_DESCRIPTIONS = {
  200: "OK",
  201: "Created",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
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
    basePath && !withLeadingSlash.startsWith(`${basePath}/`) && withLeadingSlash !== basePath
      ? `${basePath}${withLeadingSlash === "/" ? "" : withLeadingSlash}`
      : withLeadingSlash;

  // Convert Hono :param segments to OpenAPI {param}
  return fullPath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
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

function defaultStatusesForOperation(method, openApiPath, handlerNode) {
  if (openApiPath === "/api/health") return [200];
  if (openApiPath === "/api/ready") return [200, 503];
  if (openApiPath === "/api/auth/passkey") return [501];

  const handlerText = handlerNode ? handlerNode.getText() : "";
  const explicitStatuses = new Set();
  const statusRe = /\bc\.json\s*\([^,]+,\s*(\d{3})\s*\)/g;
  let m;
  while ((m = statusRe.exec(handlerText)) !== null) {
    explicitStatuses.add(Number(m[1]));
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

function parseCatchAllRouteFile(filePath) {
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

  const basePathMatch = sourceText.match(/\.basePath\(\s*["']([^"']+)["']\s*\)/);
  const basePath = basePathMatch ? basePathMatch[1].replace(/\/+$/, "") : "/api";

  const operations = [];

  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "app"
    ) {
      const propName = node.expression.name.text.toLowerCase();
      if (METHOD_LOWER_SET.has(propName) && node.arguments.length >= 2) {
        const rawPath = getStringLiteralText(node.arguments[0]);
        if (rawPath) {
          const method = propName.toUpperCase();
          const openApiPath = toOpenApiPath(rawPath, basePath);
          const pathParams = extractPathParams(openApiPath);
          const firstSeg =
            openApiPath
              .replace(/^\/api\/?/, "")
              .split("/")
              .find((s) => s && !s.startsWith("{")) ?? "api";
          const handlerNode = node.arguments[node.arguments.length - 1];
          const statuses = defaultStatusesForOperation(
            method,
            openApiPath,
            handlerNode,
          );
          const responses = {};
          for (const code of statuses) {
            responses[String(code)] = {
              description: STATUS_DESCRIPTIONS[code] || `HTTP ${code}`,
            };
          }

          operations.push({
            openApiPath,
            pathParams,
            method,
            tags: [firstSeg],
            summary: `${method} ${openApiPath}`,
            statuses,
            responses,
            sourceRelative,
          });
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
  const allOperations = parseCatchAllRouteFile(CATCHALL_ROUTE_PATH);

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
      pathItem[op.method.toLowerCase()] = {
        operationId: buildOperationId(op.method, op.openApiPath),
        tags: op.tags,
        summary: op.summary,
        responses: op.responses,
      };

      markdownRows.push({
        path: op.openApiPath,
        method: op.method,
        tag: op.tags[0] || "api",
        params: pathParams.map((p) => `\`${p}\``).join(", ") || "-",
        statuses: op.statuses.join(", "),
        summary: op.summary.replace(/\|/g, "\\|"),
        source: op.sourceRelative,
      });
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
    mdLines.push(
      `| \`${row.path}\` | \`${row.method}\` | \`${row.tag}\` | ${row.params} | ${row.statuses} | ${row.summary} | \`${row.source}\` |`,
    );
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
