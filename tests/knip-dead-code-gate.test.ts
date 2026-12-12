import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = process.cwd();
const KNIP_CONFIG_PATH = path.join(REPO_ROOT, "knip.json");
const KNIP_BIN_SCRIPT = path.join(REPO_ROOT, "node_modules", "knip", "bin", "knip.js");
const PACKAGE_JSON_PATH = path.join(REPO_ROOT, "package.json");
const WORKFLOW_PATH = path.join(
  REPO_ROOT,
  ".github",
  "workflows",
  "tier1-aspect-router.yml",
);
const TIER1_RUNNER_CLI = path.join(
  REPO_ROOT,
  "verifications",
  "tier1",
  "run-tier1-local.mjs",
);

const tempDirs: string[] = [];

function stripJsonComments(raw: string): string {
  return raw
    .split(/\r?\n/)
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n");
}

function createFixtureProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "knip-gate-fixture-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

function runKnipInDir(cwd: string): {
  status: number | null;
  stdout: string;
  stderr: string;
} {
  const proc = spawnSync(process.execPath, [KNIP_BIN_SCRIPT, "--no-progress"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60_000,
  });
  return {
    status: proc.status,
    stdout: proc.stdout || "",
    stderr: proc.stderr || "",
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Knip dead-code gate configuration and CI wiring (#262)", () => {
  it("configures Next.js App Router and Playwright plugins and locks cleaned categories to error", () => {
    const raw = fs.readFileSync(KNIP_CONFIG_PATH, "utf8");
    const parsed = JSON.parse(stripJsonComments(raw)) as {
      next?: { config?: string[] };
      playwright?: { config?: string[] };
      rules?: Record<string, string>;
    };

    expect(parsed.next?.config).toContain("next.config.ts");
    expect(parsed.playwright?.config).toEqual(
      expect.arrayContaining([
        "playwright.config.ts",
        "verifications/tier1/a11y/playwright.a11y.config.ts",
      ]),
    );

    expect(parsed.rules?.files).toBe("error");
    expect(parsed.rules?.dependencies).toBe("error");
    expect(parsed.rules?.devDependencies).toBe("error");
    expect(parsed.rules?.unlisted).toBe("error");
    expect(parsed.rules?.binaries).toBe("error");
    expect(parsed.rules?.unresolved).toBe("error");
  });

  it("documents a reason comment immediately above every ignore entry in knip.json", () => {
    const raw = fs.readFileSync(KNIP_CONFIG_PATH, "utf8");
    const lines = raw.split(/\r?\n/);
    const ignoreKeys = [
      "ignore",
      "ignoreFiles",
      "ignoreDependencies",
      "ignoreBinaries",
      "ignoreUnresolved",
    ];

    let inIgnoreArray = false;
    let checkedEntries = 0;

    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (
        ignoreKeys.some((key) =>
          new RegExp(`^"${key}"\\s*:\\s*\\[`).test(trimmed),
        )
      ) {
        inIgnoreArray = !trimmed.includes("]");
        continue;
      }

      if (!inIgnoreArray) continue;
      if (trimmed.startsWith("]")) {
        inIgnoreArray = false;
        continue;
      }
      if (!trimmed || trimmed.startsWith("//")) continue;

      if (/^"[^"]+",?$/.test(trimmed)) {
        checkedEntries += 1;
        const prevLine = (lines[i - 1] ?? "").trim();
        expect(
          prevLine.startsWith("//") && prevLine.length > 5,
          `Missing documented // reason comment directly above knip.json ignore entry: ${trimmed}`,
        ).toBe(true);
      }
    }

    expect(checkedEntries).toBeGreaterThan(0);
  });

  it("exposes an npm knip script without --max-issues and enforces Knip in CI and Tier 1 runner", () => {
    const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, "utf8")) as {
      scripts?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    expect(pkg.devDependencies?.knip).toBeDefined();
    expect(pkg.scripts?.knip).toBe("knip");
    expect(pkg.scripts?.knip).not.toContain("--max-issues");

    const workflow = fs.readFileSync(WORKFLOW_PATH, "utf8");
    expect(workflow).toContain("'knip.json'");
    expect(workflow).toContain("npx --no-install knip");
    expect(workflow).not.toContain("--max-issues");

    const listProc = spawnSync(
      process.execPath,
      [TIER1_RUNNER_CLI, "--list", "--json"],
      {
        cwd: REPO_ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    expect(listProc.status).toBe(0);
    const listJson = JSON.parse(listProc.stdout) as {
      gates: string[];
      aspectGates: Record<string, string[]>;
    };
    expect(listJson.gates).toContain("knip");
    expect(listJson.aspectGates.architecture).toContain("knip");
  });
});

describe("Knip locked category ratchet deterministic CLI behavior", () => {
  const repoKnipRules = (
    JSON.parse(
      stripJsonComments(fs.readFileSync(KNIP_CONFIG_PATH, "utf8")),
    ) as { rules: Record<string, string> }
  ).rules;

  function makeBaseFixtureFiles(extra: Record<string, string> = {}): Record<string, string> {
    return {
      ".gitignore": "_trusted_verifications/\n",
      "package.json": JSON.stringify(
        {
          name: "knip-fixture",
          private: true,
          type: "module",
          dependencies: {
            "used-pkg": "1.0.0",
          },
        },
        null,
        2,
      ),
      "node_modules/used-pkg/package.json": JSON.stringify({
        name: "used-pkg",
        version: "1.0.0",
        main: "index.js",
      }),
      "node_modules/used-pkg/index.js": "export const value = 1;\n",
      "knip.json": JSON.stringify(
        {
          entry: ["src/index.ts"],
          project: ["src/**/*.ts"],
          rules: repoKnipRules,
        },
        null,
        2,
      ),
      "src/index.ts": `import { value } from "used-pkg";\nimport { helper } from "./helper";\nconsole.log(value, helper());\n`,
      "src/helper.ts": `export function helper(): number { return 42; }\nexport const warnOnlyUnusedExport = 1;\n`,
      ...extra,
    };
  }

  it("exits 0 on a clean fixture even with gitignored _trusted_verifications files present", () => {
    const dir = createFixtureProject(
      makeBaseFixtureFiles({
        "_trusted_verifications/verifications/tier1/arch/policy.mjs":
          "export const policy = true;\n",
      }),
    );

    const res = runKnipInDir(dir);
    expect(res.status).toBe(0);
  });

  it("exits non-zero deterministically when an unused file is introduced", () => {
    const dir = createFixtureProject(
      makeBaseFixtureFiles({
        "src/orphan-dead-file.ts": "export const dead = true;\n",
      }),
    );

    const res = runKnipInDir(dir);
    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain("src/orphan-dead-file.ts");
  });

  it("exits non-zero deterministically when an unused dependency is introduced", () => {
    const dir = createFixtureProject(
      makeBaseFixtureFiles({
        "package.json": JSON.stringify(
          {
            name: "knip-fixture",
            private: true,
            type: "module",
            dependencies: {
              "used-pkg": "1.0.0",
              "unused-dep-pkg": "1.0.0",
            },
          },
          null,
          2,
        ),
        "node_modules/unused-dep-pkg/package.json": JSON.stringify({
          name: "unused-dep-pkg",
          version: "1.0.0",
          main: "index.js",
        }),
        "node_modules/unused-dep-pkg/index.js": "export const unused = 0;\n",
      }),
    );

    const res = runKnipInDir(dir);
    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain("unused-dep-pkg");
  });

  it("exits non-zero deterministically when an unused devDependency is introduced", () => {
    const dir = createFixtureProject(
      makeBaseFixtureFiles({
        "package.json": JSON.stringify(
          {
            name: "knip-fixture",
            private: true,
            type: "module",
            dependencies: {
              "used-pkg": "1.0.0",
            },
            devDependencies: {
              "unused-dev-pkg": "1.0.0",
            },
          },
          null,
          2,
        ),
        "node_modules/unused-dev-pkg/package.json": JSON.stringify({
          name: "unused-dev-pkg",
          version: "1.0.0",
          main: "index.js",
        }),
        "node_modules/unused-dev-pkg/index.js": "export const unusedDev = 0;\n",
      }),
    );

    const res = runKnipInDir(dir);
    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain("unused-dev-pkg");
  });
});
