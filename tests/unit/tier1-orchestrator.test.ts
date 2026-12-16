import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ASPECT_GATE_MAP,
  FAST_LOOP_EXCLUDED_GATES,
  FAST_STATIC_GATES,
  GATE_ORDER,
  filterLintableFiles,
  groupGatesBySpeed,
  resolveExecutionPlan,
  shouldFallbackToFullEslint,
  shouldFallbackToFullVitest,
  summarizeGateFailureOutput,
} from "../../verifications/tier1/run-tier1-local.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

describe("Tier 1 Two-Speed Orchestrator (run-tier1-local.mjs)", () => {
  describe("Wave 1 gate registration", () => {
    it("registers all Wave 1 gates and stryker in GATE_ORDER and ASPECT_GATE_MAP", () => {
      const wave1Gates = [
        "suppression-gate",
        "production-stub-scan",
        "verify-ledger-atomicity",
        "supabase-config-validate",
        "knip",
        "stryker",
      ];

      for (const gate of wave1Gates) {
        expect(GATE_ORDER).toContain(gate);
      }

      expect(ASPECT_GATE_MAP.architecture).toEqual(
        expect.arrayContaining([
          "knip",
          "dependency-cruiser",
          "verify-ledger-atomicity",
          "suppression-gate",
          "production-stub-scan",
        ]),
      );
      expect(ASPECT_GATE_MAP.security).toEqual(
        expect.arrayContaining(["suppression-gate", "production-stub-scan"]),
      );
      expect(ASPECT_GATE_MAP["backend-api"]).toContain("verify-ledger-atomicity");
      expect(ASPECT_GATE_MAP.database).toContain("supabase-config-validate");
      expect(ASPECT_GATE_MAP["business-logic"]).toContain("stryker");

      for (const fastGate of [
        "suppression-gate",
        "production-stub-scan",
        "verify-ledger-atomicity",
        "supabase-config-validate",
      ]) {
        expect(FAST_STATIC_GATES.has(fastGate)).toBe(true);
      }

      expect(FAST_LOOP_EXCLUDED_GATES.has("knip")).toBe(true);
      expect(FAST_LOOP_EXCLUDED_GATES.has("dependency-cruiser")).toBe(true);
      expect(FAST_LOOP_EXCLUDED_GATES.has("stryker")).toBe(true);
    });
  });

  describe("fast vs full routing and Stryker exclusion", () => {
    it("uses local fast inner loop on typical changed files with cached changed-file ESLint, vitest related, incremental tsc, and stryker excluded", () => {
      const changed = ["src/utils/money.ts"];
      const plan = resolveExecutionPlan({
        aspect: null,
        gate: null,
        full: false,
        ci: false,
        changedFiles: changed,
        rootDir: REPO_ROOT,
        existingFileCheck: () => true,
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok || !plan.registry) return;

      expect(plan.mode).toBe("fast");
      expect(plan.orderedGates).not.toContain("stryker");
      expect(plan.orderedGates).not.toContain("knip");
      expect(plan.orderedGates).not.toContain("dependency-cruiser");
      expect(FAST_LOOP_EXCLUDED_GATES.has("stryker")).toBe(true);

      // Typecheck uses incremental flag in fast mode
      expect(plan.typecheckStrategy).toBe("incremental");
      expect(plan.registry.typecheck.args).toEqual(
        expect.arrayContaining(["--noEmit", "--incremental"]),
      );

      // ESLint uses local-only content cache scoped to changed files
      expect(plan.eslintStrategy).toBe("changed-cached-local-heuristic");
      expect(plan.registry.lint.type).toBe("command");
      const lintArgs = "args" in plan.registry.lint ? plan.registry.lint.args : [];
      expect(lintArgs).toEqual(
        expect.arrayContaining([
          "--max-warnings=0",
          "--cache",
          "--cache-strategy",
          "content",
          "src/utils/money.ts",
        ]),
      );
      expect(lintArgs).not.toContain(".");

      // Vitest is decoupled from Tier 1 (handled by dedicated unit-test workflow)
      expect(plan.vitestStrategy).toBe("none");
      expect(plan.orderedGates).not.toContain("vitest");
    });

    it("excludes stryker from default local runs even when business-logic aspect is triggered", () => {
      const plan = resolveExecutionPlan({
        aspect: "business-logic",
        gate: null,
        full: false,
        ci: false,
        changedFiles: ["src/lib/expenses/splits.ts"],
        rootDir: REPO_ROOT,
        existingFileCheck: () => true,
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;

      expect(plan.mode).toBe("fast");
      expect(plan.orderedGates).not.toContain("stryker");
      expect(plan.excludedGates).toContain("stryker");
    });

    it("excludes stryker from default local runs when git diff is empty (fallback-all aspects)", () => {
      const plan = resolveExecutionPlan({
        aspect: null,
        gate: null,
        full: false,
        ci: false,
        changedFiles: [],
        rootDir: REPO_ROOT,
        existingFileCheck: () => true,
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;

      expect(plan.mode).toBe("fast");
      expect(plan.orderedGates).not.toContain("stryker");
      expect(plan.excludedGates).toContain("stryker");
      expect(plan.vitestStrategy).toBe("none");
    });

    it("allows running stryker explicitly via --gate=stryker", () => {
      const plan = resolveExecutionPlan({
        aspect: null,
        gate: "stryker",
        full: false,
        ci: false,
        changedFiles: ["src/utils/money.ts"],
        rootDir: REPO_ROOT,
        existingFileCheck: () => true,
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok || !plan.registry) return;

      expect(plan.mode).toBe("full");
      expect(plan.orderedGates).toEqual(["stryker"]);
      expect(plan.excludedGates).toEqual([]);
      expect(plan.registry.stryker.args).toEqual(
        expect.arrayContaining([
          "run",
          "verifications/tier1/business-logic/stryker.config.mjs",
          "--incremental",
        ]),
      );
    });

    it("runs strictly uncached ESLint, full Vitest, knip, dependency-cruiser, and stryker for --aspect=all", () => {
      const plan = resolveExecutionPlan({
        aspect: "all",
        gate: null,
        full: false,
        ci: false,
        changedFiles: ["src/utils/money.ts"],
        rootDir: REPO_ROOT,
        existingFileCheck: () => true,
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok || !plan.registry) return;

      expect(plan.mode).toBe("full");
      expect(plan.excludedGates).toEqual([]);
      expect(plan.orderedGates).toEqual(
        expect.arrayContaining([
          "typecheck",
          "lint",
          "knip",
          "dependency-cruiser",
          "suppression-gate",
          "production-stub-scan",
          "verify-ledger-atomicity",
          "supabase-config-validate",
          "stryker",
        ]),
      );

      // Strictly uncached ESLint
      expect(plan.eslintStrategy).toBe("full-uncached");
      const allLintArgs = "args" in plan.registry.lint ? plan.registry.lint.args : [];
      expect(allLintArgs).toEqual(
        expect.arrayContaining(["--max-warnings=0", "."]),
      );
      expect(allLintArgs).not.toContain("--cache");
      expect(allLintArgs).not.toContain("--cache-strategy");

      // Vitest is decoupled from Tier 1
      expect(plan.vitestStrategy).toBe("none");
      expect(plan.orderedGates).not.toContain("vitest");
    });

    it("forces full uncached mode when CI=true even without --aspect=all", () => {
      const plan = resolveExecutionPlan({
        aspect: "business-logic",
        gate: null,
        full: false,
        ci: true,
        changedFiles: ["src/utils/money.ts"],
        rootDir: REPO_ROOT,
        existingFileCheck: () => true,
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok || !plan.registry) return;

      expect(plan.mode).toBe("full");
      expect(plan.orderedGates).toContain("stryker");
      expect(plan.eslintStrategy).toBe("full-uncached");
      const ciLintArgs = "args" in plan.registry.lint ? plan.registry.lint.args : [];
      expect(ciLintArgs).not.toContain("--cache");
      expect(plan.vitestStrategy).toBe("none");
      expect(plan.orderedGates).not.toContain("vitest");
    });

    it("supports --aspect=changed as an alias for git-diff fast routing", () => {
      const plan = resolveExecutionPlan({
        aspect: "changed",
        gate: null,
        full: false,
        ci: false,
        changedFiles: ["supabase/config.jsonc"],
        rootDir: REPO_ROOT,
        existingFileCheck: () => true,
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;

      expect(plan.mode).toBe("fast");
      expect(plan.routingSource).toBe("cli:--aspect=changed");
      expect(plan.selectedAspects).toContain("database");
      expect(plan.orderedGates).toContain("supabase-config-validate");
    });
  });

  describe("vitest related fallback triggers", () => {
    it.each([
      ["vitest.config.ts", "vitest.config.*"],
      ["vitest.config.mts", "vitest.config.*"],
      ["tsconfig.json", "tsconfig.json"],
      ["package.json", "package.json"],
      ["tests/fixtures/sample-ledger.json", "test fixtures under tests/fixtures/**"],
      ["src/lib/__fixtures__/mock-data.ts", "test fixtures under **/__fixtures__/**"],
      ["supabase/migrations/20261212000000_example.sql", "supabase/migrations/**"],
    ])("falls back to full vitest run when %s changes (%s)", (changedFile) => {
      const decision = shouldFallbackToFullVitest([changedFile]);
      expect(decision.fallback).toBe(true);
      expect(decision.matchedTriggers).toContain(changedFile);

      const plan = resolveExecutionPlan({
        aspect: "business-logic",
        gate: null,
        full: false,
        ci: false,
        changedFiles: [changedFile],
        rootDir: REPO_ROOT,
        existingFileCheck: () => true,
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok || !plan.registry) return;

      expect(plan.vitestStrategy).toBe("none");
      expect(plan.orderedGates).not.toContain("vitest");
    });

    it("keeps vitest related for ordinary source file changes", () => {
      const decision = shouldFallbackToFullVitest([
        "src/utils/money.ts",
        "src/controllers/expenses.controller.ts",
      ]);
      expect(decision.fallback).toBe(false);
      expect(decision.matchedTriggers).toEqual([]);
    });

    it("falls back to full cached ESLint when eslint.config.mjs or package.json changes", () => {
      expect(shouldFallbackToFullEslint(["eslint.config.mjs"]).fallback).toBe(true);
      expect(shouldFallbackToFullEslint(["package.json"]).fallback).toBe(true);
      expect(shouldFallbackToFullEslint(["src/utils/money.ts"]).fallback).toBe(false);
    });

    it("filters lintable files while excluding non-JS/TS and ignored paths", () => {
      const filtered = filterLintableFiles([
        "src/utils/money.ts",
        "src/app/(app)/expenses/page.tsx",
        "supabase/migrations/20261201_init.sql",
        "docs/glossary.md",
        ".next/types/app.d.ts",
        "verifications/tier1/run-tier1-local.mjs",
      ]);
      expect(filtered).toEqual([
        "src/utils/money.ts",
        "src/app/(app)/expenses/page.tsx",
        "verifications/tier1/run-tier1-local.mjs",
      ]);
    });
  });

  describe("CODEOWNERS verification perimeter", () => {
    it("protects ESLint config, knip.json, Stryker config, and all ratchet baseline/allowlist files", () => {
      const codeownersPath = path.join(REPO_ROOT, ".github", "CODEOWNERS");
      const content = fs.readFileSync(codeownersPath, "utf8");
      const rulePaths = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#"))
        .map((line) => line.split(/\s+/)[0]);

      const requiredProtectedPaths = [
        "/eslint.config.mjs",
        "/knip.json",
        "/verifications/tier1/business-logic/stryker.config.mjs",
        "/verifications/tier1/semgrep/suppression-allowlist.json",
        "/verifications/shadow-audit-ledger.json",
        "/verifications/tier1/arch/.dependency-cruiser.mjs",
        "/.github/CODEOWNERS",
      ];

      for (const requiredPath of requiredProtectedPaths) {
        expect(rulePaths).toContain(requiredPath);
      }
    });
  });

  describe("summarizeGateFailureOutput", () => {
    it("strips ANSI codes, drops stderr noise, and extracts failed Vitest tests and unhandled worker errors", () => {
      const rawVitest = [
        "\u001b[32m✓\u001b[39m tests/unit/money.test.ts (12 tests) 8ms",
        "stderr | tests/components/floating-ai-helper-ui.test.tsx > FloatingAiHelper",
        "[shell-realtime] Live event sync failed: TypeError: Failed to parse URL from /api/realtime/events",
        "  at fetchJson (src/utils/http.ts:40:21)",
        "",
        "\u001b[31mFAIL\u001b[39m tests/unit/splinter-runner.test.ts > severity filtering > ignores INFO 0005",
        "AssertionError: expected true to be false",
        "  at tests/unit/splinter-runner.test.ts:136:40",
        "  at node_modules/vitest/dist/chunk.js:12:3",
        "",
        "Unhandled Error",
        "Error: [vitest-pool]: Failed to start forks worker for test files tests/components/onboarding-tour-ui.test.tsx",
        "Caused by: Error: [vitest-pool-runner]: Timeout waiting for worker to respond",
        "",
        "Test Files  2 failed | 153 passed (155)",
        "Tests       1 failed | 1029 passed (1030)",
        "Errors      1 error",
      ].join("\n");

      const result = summarizeGateFailureOutput("vitest", rawVitest);
      expect(result.failureSummary).not.toBeNull();
      expect(result.failureSummary?.failedFiles).toEqual([
        "tests/unit/splinter-runner.test.ts",
        "tests/components/onboarding-tour-ui.test.tsx",
      ]);
      expect(result.failureSummary?.failedTests).toHaveLength(1);
      expect(result.failureSummary?.unhandledErrors).toHaveLength(1);
      expect(result.formatted).not.toContain("\u001b[");
      expect(result.formatted).not.toContain("ERR_INVALID_URL");
      expect(result.formatted).not.toContain("Live event sync failed");
      expect(result.formatted).toContain("Failed files (2):");
      expect(result.formatted).toContain("AssertionError: expected true to be false");
      expect(result.formatted).toContain("Timeout waiting for worker to respond");
    });

    it("truncates overly long generic gate output with a --verbose hint", () => {
      const raw = Array.from({ length: 100 }, (_, i) => `line-${i + 1}`).join("\n");
      const result = summarizeGateFailureOutput("lint", raw, 20);
      expect(result.failureSummary).toBeNull();
      expect(result.formatted).toContain("line-1");
      expect(result.formatted).toContain("line-100");
      expect(result.formatted).toContain("lines omitted; re-run with --verbose for full output");
    });
  });

  describe("groupGatesBySpeed", () => {
    it("orders gates into stages from fastest static gates to vitest and stryker last", () => {
      const stages = groupGatesBySpeed([
        "stryker",
        "vitest",
        "typecheck",
        "suppression-gate",
        "lint",
        "stryker-per-file",
        "a11y-dom-ids",
      ]);

      expect(stages.map((s) => s.name)).toEqual([
        "fast-static",
        "typecheck-lint-graph",
        "vitest",
        "mutation",
      ]);
      expect(stages[0]?.gates).toEqual(["suppression-gate", "a11y-dom-ids"]);
      expect(stages[1]?.gates).toEqual(["typecheck", "lint"]);
      expect(stages[2]?.gates).toEqual(["vitest"]);
      expect(stages[3]?.gates).toEqual(["stryker", "stryker-per-file"]);
    });
  });
});
