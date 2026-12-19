#!/usr/bin/env node
/**
 * verifications/tier1/arch/check-agents-md-drift.mjs
 *
 * Deterministic Tier 1 drift guard & sync generator for AGENTS.md.
 * Uses ONLY Node 18+ built-ins (zero external installs).
 *
 * Modes:
 *   --check (default): Read-only CI/runner gate. Verifies that:
 *     1. AGENTS.md exists and contains the generated sync markers.
 *     2. The <!-- BEGIN GENERATED:tier1-sync --> block matches live constants,
 *        aspects, and checklists extracted from verifications/ byte-for-byte.
 *     3. Every referenced `verifications/...` path in AGENTS.md exists on disk.
 *     4. TypeScript code snippets in AGENTS.md obey core Tier 1 contracts
 *        (authSession.getUserId(), no suppressions, no raw fetch, no database.ts in services).
 *     5. AGENTS.md stays within the 250-line context-efficiency ceiling.
 *   --write: Updates ONLY the <!-- BEGIN GENERATED:tier1-sync --> block in place
 *        (appending it if markers are absent), preserving all human-authored sections.
 *
 * Exports:
 *   - buildGeneratedSyncBlock(rootDir)
 *   - auditAgentsMdDrift(rootDir, options)
 *   - syncAgentsMd(rootDir, options)
 *
 * CLI usage:
 *   node verifications/tier1/arch/check-agents-md-drift.mjs [--root=.] [--agents-file=AGENTS.md] [--check | --write] [--json]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BEGIN_MARKER = "<!-- BEGIN GENERATED:tier1-sync -->";
export const END_MARKER = "<!-- END GENERATED:tier1-sync -->";
export const MAX_AGENTS_MD_LINES = 250;

function readTextIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, "utf8");
}

function matchInt(text, constName, fallback) {
  if (!text) return fallback;
  const re = new RegExp(`const\\s+${constName}\\s*=\\s*(\\d+)\\s*;`);
  const m = text.match(re);
  return m ? Number(m[1]) : fallback;
}

function matchRegexLiteral(text, constName, fallback) {
  if (!text) return fallback;
  const re = new RegExp(`const\\s+${constName}\\s*=\\s*(/[^\\n;]+/);`);
  const m = text.match(re);
  return m ? m[1] : fallback;
}

function extractStringSet(text, constName) {
  if (!text) return [];
  const re = new RegExp(
    `const\\s+${constName}\\s*=\\s*new\\s+Set\\s*\\(\\s*\\[([\\s\\S]*?)\\]\\s*\\)`,
  );
  const m = text.match(re);
  if (!m) return [];
  return Array.from(m[1].matchAll(/["']([^"']+)["']/g), (hit) => hit[1]);
}

function extractGateOrder(runnerText) {
  if (!runnerText) return [];
  const m = runnerText.match(
    /export\s+const\s+GATE_ORDER\s*=\s*\[([\s\S]*?)\];/,
  );
  if (!m) return [];
  return Array.from(m[1].matchAll(/["']([^"']+)["']/g), (hit) => hit[1]);
}

function extractAspects(runnerText) {
  if (!runnerText) return [];
  const m = runnerText.match(
    /export\s+const\s+ASPECT_GATE_MAP\s*=\s*\{([\s\S]*?)\};/,
  );
  if (!m) return [];
  return Array.from(
    m[1].matchAll(/(?:["']([a-z0-9-]+)["']|([a-z0-9-]+))\s*:\s*\[/gi),
    (hit) => hit[1] || hit[2],
  );
}

function extractStrykerMinScore(strykerCheckText) {
  if (!strykerCheckText) return 70;
  const m = strykerCheckText.match(/minScore\s*=\s*(\d+)|default\s+(\d+)%/i);
  return m ? Number(m[1] || m[2]) : 70;
}

function extractChecklistSummary(rootDir) {
  const dir = path.join(rootDir, "verifications", "checklists");
  if (!fs.existsSync(dir)) return [];
  const entries = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
    .sort();
  return entries.map((filename) => {
    const raw = fs.readFileSync(path.join(dir, filename), "utf8");
    const aspect =
      (raw.match(/^aspect:\s*["']?([^\s"']+)["']?/m) || [])[1] ||
      filename.replace(/\.ya?ml$/, "");
    const specAnchor =
      (raw.match(/^spec_anchor:\s*["']?([^\s"']+)["']?/m) || [])[1] || "n/a";
    const criteriaCount = (raw.match(/^\s*-\s+id:\s+/gm) || []).length;
    return { aspect, specAnchor, criteriaCount };
  });
}

function extractAuthGuardMethod(authGuardText) {
  if (!authGuardText) return "authSession.getUserId()";
  if (authGuardText.includes("authSession.getUserId()")) {
    return "authSession.getUserId()";
  }
  return "authSession.getUserId()";
}

/**
 * Builds the deterministic Markdown sync block directly from live files under `verifications/`.
 */
export function buildGeneratedSyncBlock(rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const runnerText = readTextIfExists(
    path.join(resolvedRoot, "verifications/tier1/run-tier1-local.mjs"),
  );
  const archPatternsText = readTextIfExists(
    path.join(
      resolvedRoot,
      "verifications/tier1/arch/verify-architecture-patterns.mjs",
    ),
  );
  const layerText = readTextIfExists(
    path.join(
      resolvedRoot,
      "verifications/tier1/arch/verify-layer-boundaries.mjs",
    ),
  );
  const strykerCheckText = readTextIfExists(
    path.join(
      resolvedRoot,
      "verifications/tier1/business-logic/check-stryker-per-file.mjs",
    ),
  );
  const authGuardText = readTextIfExists(
    path.join(
      resolvedRoot,
      "verifications/tier1/api/verify-controller-auth-guards.mjs",
    ),
  );

  const gates = extractGateOrder(runnerText);
  const aspects = extractAspects(runnerText);
  const libCategories = extractStringSet(layerText, "ALLOWED_LIB_CATEGORIES");
  const ctrlWarn = matchInt(
    archPatternsText,
    "MAX_CONTROLLER_OR_SERVICE_WARN_LINES",
    350,
  );
  const ctrlMax = matchInt(
    archPatternsText,
    "MAX_CONTROLLER_OR_SERVICE_LINES",
    600,
  );
  const compWarn = matchInt(archPatternsText, "MAX_COMPONENT_WARN_LINES", 300);
  const compMax = matchInt(archPatternsText, "MAX_COMPONENT_LINES", 450);
  const maxComps = matchInt(archPatternsText, "MAX_COMPONENTS_PER_FILE", 2);
  const bannedVerbs = matchRegexLiteral(
    archPatternsText,
    "BANNED_VERB_PREFIX_RE",
    "/^(append|fetch|load|build)(?:[A-Z]|$)/i",
  );
  const dtoSuffix = matchRegexLiteral(
    archPatternsText,
    "ALLOWED_DTO_SUFFIX_RE",
    "/(?:Output|Request|Resource|Response)$/",
  );
  const strykerMin = extractStrykerMinScore(strykerCheckText);
  const authMethod = extractAuthGuardMethod(authGuardText);
  const checklists = extractChecklistSummary(resolvedRoot);

  const lines = [
    BEGIN_MARKER,
    "### Auto-synced Tier 1 contract parameters",
    "",
    "| Contract | Enforced Value |",
    "| :--- | :--- |",
    `| Routed aspects (${aspects.length}) | ${aspects.map((a) => `\`${a}\``).join(", ") || "n/a"} |`,
    `| Tier 1 gate count | ${gates.length} gates in \`verifications/tier1/run-tier1-local.mjs\` |`,
    `| Allowed \`src/lib/\` categories | ${libCategories.map((c) => `\`${c}\``).join(", ") || "n/a"} |`,
    `| Controller / service line limit | Warn \`${ctrlWarn}\`, hard max \`${ctrlMax}\` |`,
    `| UI component limit | Warn \`${compWarn}\`, hard max \`${compMax}\`, max \`${maxComps}\` components/file |`,
    `| Allowed DTO suffixes | \`${dtoSuffix}\` |`,
    `| Banned method verb prefixes | \`${bannedVerbs}\` |`,
    `| Required controller auth call | \`await ${authMethod}\` |`,
    `| Stryker per-file mutation floor | \`>= ${strykerMin}%\` |`,
    "",
  ];

  if (checklists.length > 0) {
    lines.push("| Checklist Aspect | Spec Anchor | Criteria |");
    lines.push("| :--- | :--- | :--- |");
    for (const c of checklists) {
      lines.push(
        `| \`${c.aspect}\` | \`${c.specAnchor}\` | ${c.criteriaCount} |`,
      );
    }
    lines.push("");
  }

  lines.push(END_MARKER);
  return lines.join("\n");
}

function extractFencedCodeBlocks(markdown) {
  const blocks = [];
  const re = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(markdown)) !== null) {
    const lang = (m[1] || "").toLowerCase();
    const code = m[2] || "";
    const startLine = markdown.slice(0, m.index).split("\n").length;
    blocks.push({ lang, code, startLine });
  }
  return blocks;
}

/**
 * Read-only Tier 1 drift audit for AGENTS.md.
 */
export function auditAgentsMdDrift(rootDir, options = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const agentsRel = options.agentsFile || "AGENTS.md";
  const agentsPath = path.isAbsolute(agentsRel)
    ? agentsRel
    : path.join(resolvedRoot, agentsRel);
  const violations = [];

  if (!fs.existsSync(agentsPath)) {
    violations.push({
      rule: "agents-md-exists",
      file: agentsRel,
      detail: `Missing ${agentsRel}. Run "node verifications/tier1/arch/check-agents-md-drift.mjs --write" after creating it.`,
    });
    return { ok: false, file: agentsRel, violations };
  }

  const content = fs.readFileSync(agentsPath, "utf8");
  const lineCount = content.split("\n").length;
  if (lineCount > MAX_AGENTS_MD_LINES) {
    violations.push({
      rule: "max-agents-md-lines",
      file: agentsRel,
      detail: `${agentsRel} has ${lineCount} lines (max ${MAX_AGENTS_MD_LINES}). Trim prose and link to docs/specs/*.md to protect agent context budget.`,
    });
  }

  // 1. Check sync markers and exact generated block parity
  const beginIdx = content.indexOf(BEGIN_MARKER);
  const endIdx = content.indexOf(END_MARKER);
  const expectedBlock = buildGeneratedSyncBlock(resolvedRoot);

  if (beginIdx === -1 || endIdx === -1 || endIdx < beginIdx) {
    violations.push({
      rule: "sync-markers-present",
      file: agentsRel,
      detail: `Missing "${BEGIN_MARKER}" / "${END_MARKER}" markers. Run "node verifications/tier1/arch/check-agents-md-drift.mjs --write".`,
    });
  } else {
    const actualBlock = content
      .slice(beginIdx, endIdx + END_MARKER.length)
      .replace(/\r\n/g, "\n");
    if (actualBlock !== expectedBlock) {
      violations.push({
        rule: "generated-block-in-sync",
        file: agentsRel,
        detail: `AGENTS.md Tier 1 sync block drifted from verifications/. Run "node verifications/tier1/arch/check-agents-md-drift.mjs --write" to update.`,
      });
    }
  }

  // 2. Verify all referenced `verifications/...` paths exist on disk
  const verifPathMatches = new Set(
    Array.from(
      content.matchAll(/`(verifications\/[A-Za-z0-9_./-]+)`/g),
      (m) => m[1],
    ).filter((p) => !p.includes("*") && !p.endsWith("/")),
  );
  for (const relPath of verifPathMatches) {
    if (!fs.existsSync(path.join(resolvedRoot, relPath))) {
      violations.push({
        rule: "referenced-verification-path-exists",
        file: agentsRel,
        detail: `Referenced verification file "${relPath}" does not exist on disk.`,
      });
    }
  }

  // 3. Validate TypeScript code snippets inside AGENTS.md against core Tier 1 contracts
  const blocks = extractFencedCodeBlocks(content);
  for (const block of blocks) {
    if (!["ts", "tsx", "typescript"].includes(block.lang)) continue;
    const code = block.code;

    if (
      /\b(?:eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck|nosemgrep)\b/.test(
        code,
      )
    ) {
      violations.push({
        rule: "snippet-no-suppressions",
        file: agentsRel,
        line: block.startLine,
        detail: `Code snippet at line ${block.startLine} contains a forbidden suppression directive.`,
      });
    }

    if (/\bauthService\.requireSession\s*\(/.test(code)) {
      violations.push({
        rule: "snippet-auth-guard-contract",
        file: agentsRel,
        line: block.startLine,
        detail: `Code snippet at line ${block.startLine} uses deprecated "authService.requireSession()"; use "await authSession.getUserId()".`,
      });
    }

    if (
      /\bController\b/.test(code) &&
      /\basync\s+[a-zA-Z0-9_]+\s*\(/.test(code)
    ) {
      if (!/\bawait\s+authSession\.getUserId\s*\(\s*\)/.test(code)) {
        violations.push({
          rule: "snippet-controller-requires-session-service",
          file: agentsRel,
          line: block.startLine,
          detail: `Controller snippet at line ${block.startLine} must authenticate via "await authSession.getUserId()".`,
        });
      }
      if (!/\bparseInput\s*\(/.test(code)) {
        violations.push({
          rule: "snippet-controller-requires-parse-input",
          file: agentsRel,
          line: block.startLine,
          detail: `Controller snippet at line ${block.startLine} must validate inputs via "parseInput(z.object(...), ...)".`,
        });
      }
    }

    if (
      /(?:^|[^\w.])fetch\s*\(/.test(code) &&
      !/fetchJsonOr(?:EmptyList|Null)/.test(code)
    ) {
      violations.push({
        rule: "snippet-no-raw-fetch",
        file: agentsRel,
        line: block.startLine,
        detail: `Client snippet at line ${block.startLine} uses raw fetch(); use fetchJsonOrEmptyList / fetchJsonOrNull.`,
      });
    }
  }

  return {
    ok: violations.length === 0,
    file: agentsRel,
    lineCount,
    violations,
  };
}

/**
 * Updates ONLY the generated Tier 1 sync block inside AGENTS.md.
 */
export function syncAgentsMd(rootDir, options = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const agentsRel = options.agentsFile || "AGENTS.md";
  const agentsPath = path.isAbsolute(agentsRel)
    ? agentsRel
    : path.join(resolvedRoot, agentsRel);
  const generatedBlock = buildGeneratedSyncBlock(resolvedRoot);

  let content;
  try {
    content = fs.readFileSync(agentsPath, "utf8").replace(/\r\n/g, "\n");
  } catch (err) {
    if (err && err.code === "ENOENT") {
      throw new Error(`Cannot sync missing file: ${agentsPath}`);
    }
    throw err;
  }
  const beginIdx = content.indexOf(BEGIN_MARKER);
  const endIdx = content.indexOf(END_MARKER);

  let updated;
  if (beginIdx !== -1 && endIdx !== -1 && endIdx > beginIdx) {
    updated =
      content.slice(0, beginIdx) +
      generatedBlock +
      content.slice(endIdx + END_MARKER.length);
  } else {
    updated = `${content.trimEnd()}\n\n${generatedBlock}\n`;
  }

  const changed = updated !== content;
  if (changed) {
    const tmpPath = `${agentsPath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    try {
      fs.writeFileSync(tmpPath, updated, { encoding: "utf8", flag: "wx" });
      fs.renameSync(tmpPath, agentsPath);
    } catch (err) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup errors if temp file was never created or already renamed
      }
      throw err;
    }
  }
  return { file: agentsRel, changed };
}

function parseArgs(argv) {
  const opts = {
    root: ".",
    agentsFile: "AGENTS.md",
    mode: "check",
    json: false,
  };
  for (const arg of argv) {
    if (arg === "--write") opts.mode = "write";
    else if (arg === "--check") opts.mode = "check";
    else if (arg === "--json") opts.json = true;
    else if (arg.startsWith("--root=")) opts.root = arg.slice("--root=".length);
    else if (arg.startsWith("--agents-file="))
      opts.agentsFile = arg.slice("--agents-file=".length);
  }
  return opts;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.mode === "write") {
    const res = syncAgentsMd(opts.root, { agentsFile: opts.agentsFile });
    if (opts.json) {
      console.log(JSON.stringify({ ok: true, mode: "write", ...res }, null, 2));
    } else {
      console.log(
        res.changed
          ? `Updated ${res.file} Tier 1 sync block.`
          : `${res.file} is already up to date.`,
      );
    }
    process.exit(0);
  }

  const report = auditAgentsMdDrift(opts.root, { agentsFile: opts.agentsFile });
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.ok) {
    console.log(
      `[PASS] ${report.file} is in sync with Tier 1 verifiers (${report.lineCount} lines).`,
    );
  } else {
    console.error(
      `[FAIL] ${report.file} has ${report.violations.length} drift violation(s):`,
    );
    for (const v of report.violations) {
      console.error(
        `  - [${v.rule}] ${v.file}${v.line ? `:${v.line}` : ""}: ${v.detail}`,
      );
    }
  }
  process.exit(report.ok ? 0 : 1);
}
