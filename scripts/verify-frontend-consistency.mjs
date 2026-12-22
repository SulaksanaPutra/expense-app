import fs from "node:fs";
import path from "node:path";

const DEFAULT_ROOT = process.cwd();
const SCAN_DIRS = ["src/app", "src/components"];
const API_DIR_PREFIX = "src/app/api/";
const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const HTTP_UTIL_PATH = "src/utils/http.ts";
const HONO_ROUTE_FILE = "src/app/api/[[...route]]/route.ts";

const COLOR_FILE_ALLOWLIST = new Set([
  "src/app/global-error.tsx",
  "src/components/shared/google-mark.tsx",
]);

const WHITE_FALLBACK_BASENAME_ALLOWLIST = new Set([
  "ai-report-inspector.ts",
  "ai-helper-inspector.ts",
]);

const BANNED_FORMAT_HELPERS = [
  "formatSplitLabel",
  "stepCycleSlugSafe",
  "formatShortDate",
  "formatMinorUnitsPlain",
  "formatMinorPlain",
  "formatMinorUnitsForInput",
];

function normalizePosix(p) {
  return p.replace(/\\/g, "/");
}

function parseArgs(argv) {
  let root = DEFAULT_ROOT;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      json = true;
    } else if (arg === "--root" && i + 1 < argv.length) {
      root = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith("--root=")) {
      root = path.resolve(arg.slice("--root=".length));
    }
  }
  return { root, json };
}

function walkFiles(dirPath, rootDir, out) {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const abs = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      walkFiles(abs, rootDir, out);
    } else if (entry.isFile()) {
      const rel = normalizePosix(path.relative(rootDir, abs));
      if (rel.startsWith(API_DIR_PREFIX)) continue;
      const ext = path.extname(entry.name);
      if (!CODE_EXTENSIONS.has(ext)) continue;
      out.push({ abs, rel });
    }
  }
}

/**
 * Strips JS/TS comments while preserving newlines and string literals.
 * Optionally blanks out string literal contents (keeping quotes/newlines)
 * so code-level regex checks don't false-positive on text inside strings.
 */
function stripSource(source, { stripStrings = false } = {}) {
  const len = source.length;
  let out = "";
  let i = 0;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    // Line comment
    if (ch === "/" && next === "/") {
      out += "  ";
      i += 2;
      while (i < len && source[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        out += source[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i < len) {
        out += "  ";
        i += 2;
      }
      continue;
    }

    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += quote;
      i += 1;
      while (i < len) {
        const c = source[i];
        if (c === "\\") {
          out += stripStrings
            ? source[i + 1] === "\n"
              ? " \n"
              : "  "
            : c + (source[i + 1] ?? "");
          i += 2;
          continue;
        }
        if (c === quote) {
          out += quote;
          i += 1;
          break;
        }
        out += stripStrings ? (c === "\n" ? "\n" : " ") : c;
        i += 1;
      }
      continue;
    }

    // Template literal
    if (ch === "`") {
      out += "`";
      i += 1;
      let exprDepth = 0;
      while (i < len) {
        const c = source[i];
        if (c === "\\") {
          out += stripStrings
            ? source[i + 1] === "\n"
              ? " \n"
              : "  "
            : c + (source[i + 1] ?? "");
          i += 2;
          continue;
        }
        if (exprDepth === 0 && c === "`") {
          out += "`";
          i += 1;
          break;
        }
        if (exprDepth === 0 && c === "$" && source[i + 1] === "{") {
          out += "${";
          i += 2;
          exprDepth = 1;
          continue;
        }
        if (exprDepth > 0) {
          if (c === "{") {
            exprDepth += 1;
            out += "{";
            i += 1;
            continue;
          }
          if (c === "}") {
            exprDepth -= 1;
            out += "}";
            i += 1;
            continue;
          }
          // Inside ${...}, keep code intact (except comments which are rare)
          out += c;
          i += 1;
          continue;
        }
        out += stripStrings ? (c === "\n" ? "\n" : " ") : c;
        i += 1;
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function buildLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function getLineNumber(lineStarts, index) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= index) lo = mid + 1;
    else hi = mid - 1;
  }
  return hi + 1;
}

function getLineText(rawLines, lineNum) {
  return (rawLines[lineNum - 1] ?? "").trim();
}

function extractHonoRoutes(routeFileAbs) {
  if (!fs.existsSync(routeFileAbs)) {
    return { basePath: "/api", routes: [], regexes: [] };
  }
  const raw = fs.readFileSync(routeFileAbs, "utf8");
  const code = stripSource(raw, { stripStrings: false });

  const baseMatch =
    /new\s+Hono\s*\([^)]*\)\s*\.basePath\(\s*["']([^"']+)["']\s*\)/.exec(code);
  const basePath = baseMatch ? baseMatch[1].replace(/\/+$/, "") : "/api";

  const routeRegex =
    /\bapp\.(?:get|post|patch|put|delete|options|all)\s*\(\s*["']([^"']+)["']/g;
  const routeSet = new Set();
  let match;
  while ((match = routeRegex.exec(code)) !== null) {
    const sub = match[1].startsWith("/") ? match[1] : `/${match[1]}`;
    const full = `${basePath}${sub}`.replace(/\/+/g, "/");
    routeSet.add(full);
  }

  const routes = [...routeSet].sort();
  const regexes = routes.map((routePath) => {
    const escaped = routePath
      .split("/")
      .map((seg) => {
        if (seg.startsWith(":")) return "[^/?#]+";
        return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("/");
    return {
      routePath,
      regex: new RegExp(`^${escaped}$`),
    };
  });

  return { basePath, routes, regexes };
}

function normalizeClientApiPath(rawLiteral) {
  // Replace template interpolations ${...} with balanced brace handling
  let normalized = "";
  let i = 0;
  while (i < rawLiteral.length) {
    if (rawLiteral[i] === "$" && rawLiteral[i + 1] === "{") {
      let depth = 1;
      i += 2;
      let expr = "";
      while (i < rawLiteral.length && depth > 0) {
        if (rawLiteral[i] === "{") depth += 1;
        else if (rawLiteral[i] === "}") depth -= 1;
        if (depth > 0) expr += rawLiteral[i];
        i += 1;
      }
      // If interpolation starts a conditional query string (e.g. ${q ? `?${q}` : ""}), drop it
      if (
        expr.includes("?") &&
        (expr.includes("`?") || expr.includes('"?') || expr.includes("'?"))
      ) {
        break;
      }
      normalized += "__PARAM__";
      continue;
    }
    normalized += rawLiteral[i];
    i += 1;
  }

  // Strip query string and hash fragment
  const qIdx = normalized.indexOf("?");
  if (qIdx !== -1) normalized = normalized.slice(0, qIdx);
  const hIdx = normalized.indexOf("#");
  if (hIdx !== -1) normalized = normalized.slice(0, hIdx);

  // Trim trailing slash (except root /api)
  if (normalized.length > 1 && normalized.endsWith("/")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

function extractApiLiterals(commentStripped) {
  const results = [];
  const len = commentStripped.length;
  let i = 0;
  while (i < len) {
    const ch = commentStripped[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      let content = "";
      while (i < len) {
        if (commentStripped[i] === "\\") {
          content += commentStripped[i] + (commentStripped[i + 1] ?? "");
          i += 2;
          continue;
        }
        if (commentStripped[i] === quote) {
          i += 1;
          break;
        }
        content += commentStripped[i];
        i += 1;
      }
      if (content.startsWith("/api/")) {
        results.push({ value: content, index: start });
      }
      continue;
    }
    if (ch === "`") {
      const start = i;
      i += 1;
      let content = "";
      let depth = 0;
      while (i < len) {
        const c = commentStripped[i];
        if (c === "\\") {
          content += c + (commentStripped[i + 1] ?? "");
          i += 2;
          continue;
        }
        if (depth === 0 && c === "`") {
          i += 1;
          break;
        }
        if (depth === 0 && c === "$" && commentStripped[i + 1] === "{") {
          content += "${";
          i += 2;
          depth = 1;
          continue;
        }
        if (depth > 0) {
          if (c === "{") depth += 1;
          else if (c === "}") depth -= 1;
        }
        content += c;
        i += 1;
      }
      if (content.startsWith("/api/")) {
        results.push({ value: content, index: start });
      }
      continue;
    }
    i += 1;
  }
  return results;
}

function runChecks(rootDir) {
  const files = [];
  for (const dir of SCAN_DIRS) {
    walkFiles(path.join(rootDir, dir), rootDir, files);
  }
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  const hono = extractHonoRoutes(path.join(rootDir, HONO_ROUTE_FILE));
  const violations = [];

  const pushViolation = (rule, file, line, message, snippet) => {
    violations.push({ rule, file, line, message, snippet });
  };

  for (const { abs, rel } of files) {
    const raw = fs.readFileSync(abs, "utf8");
    const rawLines = raw.split(/\r?\n/);
    const commentStripped = stripSource(raw, { stripStrings: false });
    const codeOnly = stripSource(raw, { stripStrings: true });
    const lineStarts = buildLineStarts(raw);
    const basename = path.posix.basename(rel);

    // 1. No raw fetch()
    if (rel !== HTTP_UTIL_PATH) {
      const fetchRe = /(?<![A-Za-z0-9_.$])fetch\s*\(/g;
      let m;
      while ((m = fetchRe.exec(codeOnly)) !== null) {
        const line = getLineNumber(lineStarts, m.index);
        pushViolation(
          "no-raw-fetch",
          rel,
          line,
          "Raw fetch() call found; use fetchJson/fetchResponse from src/utils/http.ts",
          getLineText(rawLines, line),
        );
      }
    }

    // 2. No raw .json()
    if (rel !== HTTP_UTIL_PATH) {
      const jsonRe = /\.json\s*\(/g;
      let m;
      while ((m = jsonRe.exec(codeOnly)) !== null) {
        const line = getLineNumber(lineStarts, m.index);
        pushViolation(
          "no-raw-json",
          rel,
          line,
          "Raw .json() call found; use parseJsonSafe or fetchJson from src/utils/http.ts",
          getLineText(rawLines, line),
        );
      }
    }

    // 3. No duplicate parseJsonResponse helpers
    if (rel !== HTTP_UTIL_PATH) {
      const dupParseRe =
        /\b(?:function\s+parseJsonResponse|(?:const|let|var)\s+parseJsonResponse\s*=\s*(?:async\s*)?(?:function|\())/g;
      let m;
      while ((m = dupParseRe.exec(codeOnly)) !== null) {
        const line = getLineNumber(lineStarts, m.index);
        pushViolation(
          "no-duplicate-parse-json-response",
          rel,
          line,
          "Duplicate parseJsonResponse helper; use parseJsonSafe from src/utils/http.ts",
          getLineText(rawLines, line),
        );
      }
    }

    // 4. Client /api/... routes match registered Hono routes
    const apiLiterals = extractApiLiterals(commentStripped);
    for (const lit of apiLiterals) {
      const normalized = normalizeClientApiPath(lit.value);
      if (!normalized.startsWith("/api/")) continue;
      // Ignore bare trailing dynamic prefix like /api/__PARAM__ if not a route pattern? Still check!
      const matched = hono.regexes.some((entry) =>
        entry.regex.test(normalized),
      );
      if (!matched) {
        const line = getLineNumber(lineStarts, lit.index);
        pushViolation(
          "api-route-contracts",
          rel,
          line,
          `Client API path "${normalized}" does not match any registered Hono route in ${HONO_ROUTE_FILE}`,
          getLineText(rawLines, line),
        );
      }
    }

    // 5. No inline React Query queryKey: [...] arrays
    const queryKeyRe = /\bqueryKey\s*:\s*\[/g;
    {
      let m;
      while ((m = queryKeyRe.exec(codeOnly)) !== null) {
        const line = getLineNumber(lineStarts, m.index);
        pushViolation(
          "no-inline-query-key",
          rel,
          line,
          "Inline queryKey array found; use query key factories from src/utils/query-keys.ts",
          getLineText(rawLines, line),
        );
      }
    }

    // 6. No hardcoded hex/rgb/hsl colors (tight explicit allowlist)
    if (!COLOR_FILE_ALLOWLIST.has(rel)) {
      const hexRe =
        /#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;
      let m;
      while ((m = hexRe.exec(commentStripped)) !== null) {
        const matchStr = m[0];
        const idx = m.index;
        const before = commentStripped.slice(Math.max(0, idx - 12), idx);
        // Skip SVG url(#id) references and anchor href="#id"
        if (/url\s*\(\s*["']?$/i.test(before)) continue;
        if (/href\s*=\s*["']$/i.test(before)) continue;

        // Allow exact DOM fallback "#ffffff" in ai-report-inspector.ts / ai-helper-inspector.ts
        if (
          WHITE_FALLBACK_BASENAME_ALLOWLIST.has(basename) &&
          matchStr.toLowerCase() === "#ffffff"
        ) {
          continue;
        }

        const line = getLineNumber(lineStarts, idx);
        pushViolation(
          "no-hardcoded-colors",
          rel,
          line,
          `Hardcoded hex color "${matchStr}" found; use design tokens instead`,
          getLineText(rawLines, line),
        );
      }

      const fnColorRe = /\b(?:rgba?|hsla?)\s*\(/gi;
      while ((m = fnColorRe.exec(commentStripped)) !== null) {
        if (WHITE_FALLBACK_BASENAME_ALLOWLIST.has(basename)) {
          const tail = commentStripped.slice(m.index, m.index + 24);
          if (/^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)/i.test(tail)) {
            continue;
          }
        }
        const line = getLineNumber(lineStarts, m.index);
        pushViolation(
          "no-hardcoded-colors",
          rel,
          line,
          `Hardcoded color function "${m[0].trim()}" found; use design tokens instead`,
          getLineText(rawLines, line),
        );
      }
    }

    // 7. No duplicate/shadowed formatting helpers
    for (const helper of BANNED_FORMAT_HELPERS) {
      const helperRe = new RegExp(
        `\\b(?:function\\s+${helper}\\b|(?:const|let|var)\\s+${helper}\\s*=\\s*(?:async\\s*)?(?:function\\b|\\(|[A-Za-z0-9_]+\\s*=>))`,
        "g",
      );
      let m;
      while ((m = helperRe.exec(codeOnly)) !== null) {
        const line = getLineNumber(lineStarts, m.index);
        pushViolation(
          "no-duplicate-formatting-helpers",
          rel,
          line,
          `Banned local formatting helper "${helper}" found; import shared utility from src/utils/`,
          getLineText(rawLines, line),
        );
      }
    }

    // 8. No empty stub handlers or console.log
    const stubHandlerRe =
      /\bon[A-Z]\w*\s*=\s*\{\s*\(\s*\)\s*=>\s*\{\s*\}\s*\}/g;
    {
      let m;
      while ((m = stubHandlerRe.exec(codeOnly)) !== null) {
        const line = getLineNumber(lineStarts, m.index);
        pushViolation(
          "no-stub-handlers-or-console-log",
          rel,
          line,
          "Empty stub event handler found",
          getLineText(rawLines, line),
        );
      }
    }
    const consoleLogRe = /\bconsole\.log\s*\(/g;
    {
      let m;
      while ((m = consoleLogRe.exec(codeOnly)) !== null) {
        const line = getLineNumber(lineStarts, m.index);
        pushViolation(
          "no-stub-handlers-or-console-log",
          rel,
          line,
          "console.log() call found in frontend code",
          getLineText(rawLines, line),
        );
      }
    }

    // 9. Receipt anchor links must include format=redirect
    const hrefAttrRe =
      /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|\{((?:[^{}]|\{[^{}]*\})*)\})/g;
    {
      let m;
      while ((m = hrefAttrRe.exec(commentStripped)) !== null) {
        const expr = m[1] ?? m[2] ?? m[3] ?? "";
        if (
          expr.includes("/api/receipts") &&
          !expr.includes("format=redirect")
        ) {
          const line = getLineNumber(lineStarts, m.index);
          pushViolation(
            "receipt-links-format-redirect",
            rel,
            line,
            'Receipt href containing "/api/receipts" must include "format=redirect"',
            getLineText(rawLines, line),
          );
        }
      }
    }

    // 10. No DTO duality / backwards-compatibility fallbacks
    const dtoDualityPatterns = [
      {
        regex: /\.url\s*(?:\?\?|\|\|)\s*[^\n]*redirectUrl/g,
        desc: "Dual-shape URL fallback (.url ??/.url || ...redirectUrl)",
      },
      {
        regex: /\.redirectUrl\s*(?:\?\?|\|\|)\s*[^\n]*\.url/g,
        desc: "Dual-shape URL fallback (.redirectUrl ??/.redirectUrl || ...url)",
      },
      {
        regex: /\.redirectUrl\s*(?:\?\?|\|\|)\s*[^\n]*\.data\??\.redirectUrl/g,
        desc: "Unwrapped vs wrapped response duality (.redirectUrl ??/.redirectUrl || ...data?.redirectUrl)",
      },
      {
        regex: /details\??\.code\s*(?:\?\?|\|\|)\s*[^\n]*\.code/g,
        desc: "Dual-shape error code fallback (details?.code ??/|| ...code)",
      },
      {
        regex: /\.code\s*(?:\?\?|\|\|)\s*[^\n]*details\??\.code/g,
        desc: "Dual-shape error code fallback (.code ??/|| ...details?.code)",
      },
      {
        regex:
          /\b(?:payload|body|data|json)\b[^\n]*\.error\s*(?:\?\?|\|\|)\s*[^\n]*\.message/g,
        desc: "Dual-shape error message fallback (payload/body/data/json .error ??/|| .message)",
      },
      {
        regex: /typeof\s+\w+\.error\s*===\s*["']object["']/g,
        desc: 'Nested vs flat error shape duality (typeof x.error === "object")',
      },
    ];
    for (const pattern of dtoDualityPatterns) {
      let m;
      while ((m = pattern.regex.exec(commentStripped)) !== null) {
        const line = getLineNumber(lineStarts, m.index);
        pushViolation(
          "no-dto-duality",
          rel,
          line,
          `${pattern.desc}; consume the exact canonical DTO as-is`,
          getLineText(rawLines, line),
        );
      }
    }
  }

  return {
    scannedFiles: files.length,
    registeredRoutes: hono.routes.length,
    violations,
  };
}

function main() {
  const { root, json } = parseArgs(process.argv.slice(2));
  const result = runChecks(root);

  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `Frontend consistency check: scanned ${result.scannedFiles} files, ${result.registeredRoutes} Hono routes registered.`,
    );
    if (result.violations.length === 0) {
      console.log("PASS: 0 violations found.");
    } else {
      const byRule = new Map();
      for (const v of result.violations) {
        if (!byRule.has(v.rule)) byRule.set(v.rule, []);
        byRule.get(v.rule).push(v);
      }
      console.log(
        `FAIL: ${result.violations.length} violation(s) across ${byRule.size} rule(s):`,
      );
      for (const [rule, items] of byRule.entries()) {
        console.log(`\n[${rule}] (${items.length})`);
        for (const item of items) {
          console.log(`  ${item.file}:${item.line} - ${item.message}`);
          if (item.snippet) {
            console.log(`    ${item.snippet}`);
          }
        }
      }
    }
  }

  process.exit(result.violations.length === 0 ? 0 : 1);
}

main();
