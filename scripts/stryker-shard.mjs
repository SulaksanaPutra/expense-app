#!/usr/bin/env node
/**
 * scripts/stryker-shard.mjs
 *
 * Helper for sharding StrykerJS across multiple VMs to build and safely merge
 * `reports/stryker-incremental.json` with Linux (LF) line endings and remapped
 * test IDs (preventing numeric test-ID collisions between shards).
 *
 * Commands:
 *   node scripts/stryker-shard.mjs list --shards=4
 *   node scripts/stryker-shard.mjs run --shard=1/4 [--concurrency=4] [--out=reports/shards/incremental-1.json] [--fresh] [--dry-run]
 *   node scripts/stryker-shard.mjs merge --inputs=reports/shards/incremental-1.json,reports/shards/incremental-2.json [--out=reports/stryker-incremental.json]
 *   node scripts/stryker-shard.mjs normalize [--file=reports/stryker-incremental.json]
 *
 * Notes:
 *   - Run shards on Linux (or WSL/Docker) so file bytes match ubuntu-latest CI.
 *   - `normalize` converts stored CRLF `\r\n` line endings to LF `\n` inside
 *     `source` strings without touching mutant results.
 *   - `merge` assigns fresh sequential IDs to deduplicated tests and remaps
 *     every mutant's `coveredBy` and `killedBy` arrays accordingly.
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const STRYKER_CONFIG = "verifications/tier1/business-logic/stryker.config.mjs";
const DEFAULT_INCREMENTAL_FILE = "reports/stryker-incremental.json";
const MUTATE_ROOTS = [
  "src/utils",
  "src/lib",
  "src/services",
  "src/controllers",
  "src/app/api",
];
const EXCLUDED_FILES = new Set([
  "src/utils/design-tokens.ts",
  "src/lib/supabase/admin.ts",
  "src/lib/supabase/server.ts",
]);

function normalizeLf(value) {
  return typeof value === "string" ? value.replace(/\r\n/g, "\n") : value;
}

function toPosix(filePath) {
  return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

function escapeGlobBrackets(filePath) {
  return filePath.replace(/([\\[\]])/g, "\\$1");
}

function parseArgs(argv) {
  const args = { _: [] };
  for (const token of argv) {
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq === -1) {
        args[token.slice(2)] = true;
      } else {
        args[token.slice(2, eq)] = token.slice(eq + 1);
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function collectMutateFiles() {
  const found = [];
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
      if (
        entry.name.endsWith(".test.ts") ||
        entry.name.endsWith(".spec.ts") ||
        entry.name.endsWith(".d.ts") ||
        entry.name === "index.ts"
      ) {
        continue;
      }
      const rel = toPosix(path.relative(process.cwd(), full));
      if (EXCLUDED_FILES.has(rel)) continue;
      const size = fs.statSync(full).size;
      found.push({ path: rel, size });
    }
  }
  for (const root of MUTATE_ROOTS) {
    walk(root);
  }
  // Sort largest-first for balanced bin packing, tie-break by path for determinism.
  found.sort((a, b) => b.size - a.size || a.path.localeCompare(b.path));
  return found;
}

function splitIntoShards(files, shardCount) {
  if (!Number.isInteger(shardCount) || shardCount < 1) {
    throw new Error(`--shards must be a positive integer (got ${shardCount}).`);
  }
  const shards = Array.from({ length: shardCount }, () => ({
    bytes: 0,
    files: [],
  }));
  // Greedy LPT (Longest Processing Time first) bin packing by file byte size.
  for (const file of files) {
    let lightest = shards[0];
    for (const shard of shards) {
      if (shard.bytes < lightest.bytes) lightest = shard;
    }
    lightest.files.push(file.path);
    lightest.bytes += file.size;
  }
  for (const shard of shards) {
    shard.files.sort();
  }
  return shards;
}

function parseShardSpec(spec) {
  const match = String(spec || "").match(/^(\d+)\/(\d+)$/);
  if (!match) {
    throw new Error(
      `Invalid --shard format "${spec}". Expected "<index>/<total>", e.g. 1/4.`,
    );
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (index < 1 || index > total) {
    throw new Error(`Shard index ${index} out of range for total ${total}.`);
  }
  return { index, total };
}

function testCanonicalKey(filePath, test) {
  const line = test?.location?.start?.line ?? "";
  const col = test?.location?.start?.column ?? "";
  return `${filePath}::${test?.name ?? ""}::${line}:${col}`;
}

function summarizeReport(report) {
  const files = Object.keys(report.files || {});
  const testFiles = Object.keys(report.testFiles || {});
  let totalTests = 0;
  for (const tf of testFiles) {
    totalTests += (report.testFiles[tf]?.tests || []).length;
  }
  let totalMutants = 0;
  let staticMutants = 0;
  const byStatus = {};
  for (const f of files) {
    for (const m of report.files[f]?.mutants || []) {
      totalMutants += 1;
      if (m.static) staticMutants += 1;
      byStatus[m.status] = (byStatus[m.status] || 0) + 1;
    }
  }
  return {
    files: files.length,
    testFiles: testFiles.length,
    tests: totalTests,
    mutants: totalMutants,
    staticMutants,
    byStatus,
  };
}

function cmdList(args) {
  const shardCount = Number(args.shards ?? 4);
  const files = collectMutateFiles();
  const shards = splitIntoShards(files, shardCount);
  console.log(
    `Total mutate files: ${files.length} across ${shardCount} shard(s)\n`,
  );
  shards.forEach((shard, idx) => {
    const kb = (shard.bytes / 1024).toFixed(1);
    console.log(
      `Shard ${idx + 1}/${shardCount}: ${shard.files.length} files (${kb} KB)`,
    );
    console.log(shard.files.join(","));
    console.log("");
  });
}

function cmdRun(args) {
  const { index, total } = parseShardSpec(args.shard);
  const files = collectMutateFiles();
  const shards = splitIntoShards(files, total);
  const shard = shards[index - 1];
  const outFile = toPosix(
    args.out || `reports/shards/incremental-${index}-of-${total}.json`,
  );
  fs.mkdirSync(path.dirname(outFile), { recursive: true });

  const strykerArgs = [
    "--no-install",
    "stryker",
    "run",
    STRYKER_CONFIG,
    "--mutate",
    shard.files.map(escapeGlobBrackets).join(","),
    "--incremental",
    "--incrementalFile",
    outFile,
  ];
  if (args.concurrency) {
    strykerArgs.push("--concurrency", String(args.concurrency));
  }
  if (args.fresh) {
    strykerArgs.push("--force");
  }

  console.log(
    `[stryker-shard] Shard ${index}/${total}: ${shard.files.length} files (${(shard.bytes / 1024).toFixed(1)} KB) -> ${outFile}`,
  );
  if (args["dry-run"]) {
    console.log(
      `[stryker-shard] Dry run command:\nnpx ${strykerArgs.join(" ")}`,
    );
    return;
  }

  const npxBin = process.platform === "win32" ? "npx.cmd" : "npx";
  const result = spawnSync(npxBin, strykerArgs, {
    stdio: "inherit",
    env: { ...process.env, API_TEST_USE_REAL_DB: "false" },
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function cmdMerge(args) {
  const rawInputs = String(args.inputs || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawInputs.length === 0) {
    throw new Error("Provide --inputs=<file1.json,file2.json,...>.");
  }
  const outFile = toPosix(args.out || DEFAULT_INCREMENTAL_FILE);

  const mergedFiles = {};
  const mergedTestFiles = {};
  const canonicalToNewTestId = Object.create(null);
  let nextTestId = 0;
  let nextMutantId = 0;
  let baseReport = null;
  let droppedRefs = 0;

  for (const inputPath of rawInputs) {
    if (!fs.existsSync(inputPath)) {
      throw new Error(`Shard file not found: ${inputPath}`);
    }
    const shard = JSON.parse(fs.readFileSync(inputPath, "utf8"));
    if (!baseReport) {
      baseReport = shard;
    }

    // 1. Merge testFiles and build oldTestId -> newTestId map for this shard.
    const oldToNewTestId = Object.create(null);
    for (const [rawTestPath, testEntry] of Object.entries(
      shard.testFiles || {},
    )) {
      const testPath = toPosix(rawTestPath);
      if (!mergedTestFiles[testPath]) {
        mergedTestFiles[testPath] = {
          tests: [],
          source: normalizeLf(testEntry.source),
        };
      }
      const existingByKey = new Map(
        mergedTestFiles[testPath].tests.map((t) => [
          testCanonicalKey(testPath, t),
          t.id,
        ]),
      );
      for (const test of testEntry.tests || []) {
        const key = testCanonicalKey(testPath, test);
        let newId = canonicalToNewTestId[key];
        if (!newId) {
          newId = String(nextTestId++);
          canonicalToNewTestId[key] = newId;
        }
        oldToNewTestId[String(test.id)] = newId;
        if (!existingByKey.has(key)) {
          existingByKey.set(key, newId);
          mergedTestFiles[testPath].tests.push({
            ...test,
            id: newId,
          });
        }
      }
    }

    const remapIds = (ids) => {
      if (!Array.isArray(ids)) return undefined;
      const seen = new Set();
      for (const id of ids) {
        const mapped = oldToNewTestId[String(id)];
        if (!mapped) {
          droppedRefs += 1;
          continue;
        }
        seen.add(mapped);
      }
      return Array.from(seen);
    };

    // 2. Merge files and remap mutant coveredBy/killedBy + assign unique mutant IDs.
    for (const [rawFilePath, fileEntry] of Object.entries(shard.files || {})) {
      const filePath = toPosix(rawFilePath);
      if (mergedFiles[filePath]) {
        console.warn(
          `[stryker-shard] Warning: duplicate file "${filePath}" from ${inputPath}; overwriting with later shard.`,
        );
      }
      const remappedMutants = (fileEntry.mutants || []).map((m) => ({
        ...m,
        id: String(nextMutantId++),
        ...(m.coveredBy !== undefined
          ? { coveredBy: remapIds(m.coveredBy) }
          : {}),
        ...(m.killedBy !== undefined ? { killedBy: remapIds(m.killedBy) } : {}),
      }));
      mergedFiles[filePath] = {
        ...fileEntry,
        source: normalizeLf(fileEntry.source),
        mutants: remappedMutants,
      };
    }
  }

  const merged = {
    ...(baseReport.schemaVersion
      ? { schemaVersion: baseReport.schemaVersion }
      : {}),
    ...(baseReport.thresholds ? { thresholds: baseReport.thresholds } : {}),
    ...(baseReport.projectRoot ? { projectRoot: baseReport.projectRoot } : {}),
    ...(baseReport.config ? { config: baseReport.config } : {}),
    ...(baseReport.framework ? { framework: baseReport.framework } : {}),
    files: mergedFiles,
    testFiles: mergedTestFiles,
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(merged), "utf8");
  console.log(
    `[stryker-shard] Merged ${rawInputs.length} shard(s) -> ${outFile}`,
  );
  if (droppedRefs > 0) {
    console.warn(
      `[stryker-shard] Dropped ${droppedRefs} dangling coveredBy/killedBy reference(s).`,
    );
  }
  console.log(JSON.stringify(summarizeReport(merged), null, 2));
}

function cmdNormalize(args) {
  const file = toPosix(args.file || DEFAULT_INCREMENTAL_FILE);
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") {
      throw new Error(`File not found: ${file}`);
    }
    throw error;
  }
  const report = JSON.parse(raw);
  let normalizedFiles = 0;
  let normalizedTestFiles = 0;
  for (const entry of Object.values(report.files || {})) {
    if (typeof entry.source === "string" && entry.source.includes("\r\n")) {
      entry.source = normalizeLf(entry.source);
      normalizedFiles += 1;
    }
  }
  for (const entry of Object.values(report.testFiles || {})) {
    if (typeof entry.source === "string" && entry.source.includes("\r\n")) {
      entry.source = normalizeLf(entry.source);
      normalizedTestFiles += 1;
    }
  }
  const tmpFile = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(report), {
      encoding: "utf8",
      flag: "wx",
    });
    fs.renameSync(tmpFile, file);
  } catch (error) {
    fs.rmSync(tmpFile, { force: true });
    throw error;
  }
  console.log(
    `[stryker-shard] Normalized LF line endings in ${file}: ${normalizedFiles} source file(s), ${normalizedTestFiles} test file(s).`,
  );
  console.log(JSON.stringify(summarizeReport(report), null, 2));
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0];

try {
  if (command === "list") cmdList(args);
  else if (command === "run") cmdRun(args);
  else if (command === "merge") cmdMerge(args);
  else if (command === "normalize") cmdNormalize(args);
  else {
    console.error(
      "Usage: node scripts/stryker-shard.mjs <list|run|merge|normalize> [options]",
    );
    process.exit(1);
  }
} catch (error) {
  console.error(
    `[stryker-shard] ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
