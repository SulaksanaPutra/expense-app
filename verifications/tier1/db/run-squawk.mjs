#!/usr/bin/env node
/**
 * verifications/tier1/db/run-squawk.mjs
 *
 * Cross-platform Tier 1 Squawk PostgreSQL 17 migration lock-safety runner.
 * Runs diff-scoped on added/modified migrations (or all migrations with --all)
 * so local Tier 1 runs and CI execute the exact same Squawk check with zero duplication.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const args = {
    config: path.join(__dirname, ".squawk.toml"),
    root: process.cwd(),
    all: false,
  };
  for (const arg of argv) {
    if (arg.startsWith("--config=")) {
      args.config = arg.slice("--config=".length);
    } else if (arg.startsWith("--root=")) {
      args.root = path.resolve(arg.slice("--root=".length));
    } else if (arg === "--all") {
      args.all = true;
    }
  }
  return args;
}

function runGit(gitArgs, cwd) {
  try {
    return execFileSync("git", gitArgs, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function listAllMigrations(rootDir) {
  const dir = path.join(rootDir, "supabase", "migrations");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => path.posix.join("supabase", "migrations", f));
}

function collectTargetMigrations(rootDir, checkAll) {
  if (checkAll) {
    return listAllMigrations(rootDir);
  }

  const eventName = process.env.GITHUB_EVENT_NAME || "";
  const baseRef = process.env.GITHUB_BASE_REF || "";
  const isCi = process.env.CI === "true";

  const files = new Set();

  if (eventName === "pull_request" && baseRef) {
    const hasBase = runGit(
      ["rev-parse", "--verify", "--quiet", `origin/${baseRef}`],
      rootDir,
    );
    if (!hasBase) {
      runGit(["fetch", "--no-tags", "--depth=1", "origin", baseRef], rootDir);
    }
    const diffOut = runGit(
      [
        "diff",
        "--name-only",
        "--diff-filter=AM",
        `origin/${baseRef}...HEAD`,
        "--",
        "supabase/migrations/*.sql",
      ],
      rootDir,
    );
    for (const line of diffOut.split(/\r?\n/)) {
      if (line.trim()) files.add(line.trim());
    }
  } else {
    if (!isCi) {
      const statusOut = runGit(
        ["status", "--porcelain", "--", "supabase/migrations"],
        rootDir,
      );
      for (const line of statusOut.split(/\r?\n/)) {
        if (!line || line.length < 4) continue;
        const status = line.slice(0, 2);
        if (status.includes("D")) continue;
        const rawPath = line.slice(3).trim();
        const filePath = rawPath.includes(" -> ")
          ? rawPath.split(" -> ").pop().trim()
          : rawPath;
        if (filePath.endsWith(".sql")) files.add(filePath);
      }
    }

    if (files.size === 0) {
      const hasPrev = runGit(
        ["rev-parse", "--verify", "--quiet", "HEAD~1"],
        rootDir,
      );
      if (hasPrev) {
        const diffOut = runGit(
          [
            "diff",
            "--name-only",
            "--diff-filter=AM",
            "HEAD~1..HEAD",
            "--",
            "supabase/migrations/*.sql",
          ],
          rootDir,
        );
        for (const line of diffOut.split(/\r?\n/)) {
          if (line.trim()) files.add(line.trim());
        }
      }
    }
  }

  return Array.from(files)
    .filter((f) => f.endsWith(".sql") && fs.existsSync(path.join(rootDir, f)))
    .sort();
}

function main() {
  const { config, root, all } = parseArgs(process.argv.slice(2));
  const targets = collectTargetMigrations(root, all);

  if (targets.length === 0) {
    console.log(
      "[tier1:squawk] PASS — no added or modified SQL migration files detected.",
    );
    process.exit(0);
  }

  console.log(
    `[tier1:squawk] Running Squawk (--pg-version=17) on ${targets.length} migration(s): ${targets.join(" ")}`,
  );

  const isWin = process.platform === "win32";
  const npxArgs = [
    "--yes",
    "squawk-cli@2.75.0",
    "--pg-version=17",
    "--config",
    config,
    ...targets,
  ];

  const result = spawnSync(isWin ? "npx.cmd" : "npx", npxArgs, {
    cwd: root,
    stdio: "inherit",
    shell: isWin,
  });

  if (result.error) {
    console.error(
      `[tier1:squawk] Failed to launch squawk-cli: ${result.error.message}`,
    );
    process.exit(1);
  }

  process.exit(result.status ?? 1);
}

main();
