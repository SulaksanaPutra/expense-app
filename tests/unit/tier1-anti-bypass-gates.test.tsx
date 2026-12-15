import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = process.cwd();
const SUPPRESSION_GATE_CLI = path.join(
  REPO_ROOT,
  "verifications",
  "tier1",
  "semgrep",
  "check-suppressions.mjs",
);
const STUB_SCANNER_CLI = path.join(
  REPO_ROOT,
  "verifications",
  "tier1",
  "semgrep",
  "check-production-stubs.mjs",
);
const TIER1_RUNNER_CLI = path.join(
  REPO_ROOT,
  "verifications",
  "tier1",
  "run-tier1-local.mjs",
);

const tempDirs: string[] = [];

function createFixtureProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tier1-anti-bypass-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

interface CliRunResult {
  status: number | null;
  stdout: string;
  stderr: string;
  json: Record<string, unknown> | null;
}

function runCli(scriptPath: string, args: string[]): CliRunResult {
  const proc = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(proc.stdout) as Record<string, unknown>;
  } catch {
    parsed = null;
  }
  return {
    status: proc.status,
    stdout: proc.stdout,
    stderr: proc.stderr,
    json: parsed,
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

describe("Tier 1 Suppression Escape-Hatch Gate (check-suppressions.mjs CLI)", () => {
  it("exits 0 on a clean fixture project and ignores suppression words inside string literals", () => {
    const root = createFixtureProject({
      "src/lib/clean.ts": `
export const docs = "Never use eslint-disable, @ts-ignore, @ts-expect-error, @ts-nocheck, nosemgrep, Stryker disable, or v8 ignore in comments.";
export function add(a: number, b: number): number {
  return a + b;
}
`,
      "tests/clean.test.ts": `
export const sample = \`// eslint-disable-next-line
// @ts-ignore
/* istanbul ignore next */\`;
`,
    });

    const res = runCli(SUPPRESSION_GATE_CLI, [`--root=${root}`, "--json"]);
    expect(res.status).toBe(0);
    expect(res.json?.ok).toBe(true);
    expect(res.json?.violations).toEqual([]);
  });

  const suppressionCases: Array<{
    name: string;
    file: string;
    content: string;
    expectedRule: string;
  }> = [
    {
      name: "eslint-disable-next-line",
      file: "src/lib/a.ts",
      content: "// eslint-disable-next-line @typescript-eslint/no-explicit-any\nexport const x: any = 1;\n",
      expectedRule: "eslint-disable",
    },
    {
      name: "block eslint-disable",
      file: "src/lib/b.ts",
      content: "/* eslint-disable */\nexport const x = 1;\n",
      expectedRule: "eslint-disable",
    },
    {
      name: "JSX eslint-disable comment",
      file: "src/components/Widget.tsx",
      content: "export function Widget() { return <div>{/* eslint-disable-next-line */}<span>Hi</span></div>; }\n",
      expectedRule: "eslint-disable",
    },
    {
      name: "@ts-expect-error",
      file: "src/lib/c.ts",
      content: "// @ts-expect-error bypass type check\nexport const x: number = 'bad';\n",
      expectedRule: "ts-expect-error",
    },
    {
      name: "@ts-ignore",
      file: "src/lib/d.ts",
      content: "// @ts-ignore\nexport const x: number = 'bad';\n",
      expectedRule: "ts-ignore",
    },
    {
      name: "@ts-nocheck",
      file: "src/lib/e.ts",
      content: "// @ts-nocheck\nexport const x = 1;\n",
      expectedRule: "ts-nocheck",
    },
    {
      name: "nosemgrep",
      file: "src/services/f.service.ts",
      content: "// nosemgrep: tenant-isolation\nexport const q = 1;\n",
      expectedRule: "nosemgrep",
    },
    {
      name: "Stryker disable next-line",
      file: "src/utils/g.ts",
      content: "// Stryker disable next-line all\nexport const fee = 100;\n",
      expectedRule: "stryker-disable",
    },
    {
      name: "Stryker disable block comment",
      file: "src/utils/h.ts",
      content: "/* Stryker disable ArithmeticOperator */\nexport const fee = 100;\n",
      expectedRule: "stryker-disable",
    },
    {
      name: "v8 ignore",
      file: "src/lib/i.ts",
      content: "/* v8 ignore next */\nexport const fallback = 1;\n",
      expectedRule: "coverage-ignore",
    },
    {
      name: "c8 ignore",
      file: "src/lib/j.ts",
      content: "/* c8 ignore start */\nexport const fallback = 1;\n",
      expectedRule: "coverage-ignore",
    },
    {
      name: "istanbul ignore",
      file: "src/lib/k.ts",
      content: "/* istanbul ignore next */\nexport const fallback = 1;\n",
      expectedRule: "coverage-ignore",
    },
  ];

  for (const tc of suppressionCases) {
    it(`exits 1 when unbaselined ${tc.name} is added`, () => {
      const root = createFixtureProject({
        [tc.file]: tc.content,
      });

      const res = runCli(SUPPRESSION_GATE_CLI, [`--root=${root}`, "--json"]);
      expect(res.status).toBe(1);
      expect(res.json?.ok).toBe(false);
      const violations = (res.json?.violations as Array<{ rule: string }>) ?? [];
      expect(violations.some((v) => v.rule === tc.expectedRule)).toBe(true);
    });
  }

  it("allows an explicitly baselined suppression and enforces strictly shrink-only allowlist rules", () => {
    const baselineAllowlist = JSON.stringify(
      {
        schemaVersion: 1,
        maxTotalCount: 1,
        entries: [
          {
            file: "src/lib/legacy.ts",
            rule: "ts-ignore",
            count: 1,
            reason: "Legacy third-party typing gap tracked for removal",
          },
        ],
      },
      null,
      2,
    );

    // 1. Matching baseline passes (exit 0)
    const rootPass = createFixtureProject({
      "src/lib/legacy.ts": "// @ts-ignore\nexport const x = 1;\n",
      "verifications/tier1/semgrep/suppression-allowlist.json": baselineAllowlist,
      "baseline.json": baselineAllowlist,
    });
    const passRes = runCli(SUPPRESSION_GATE_CLI, [
      `--root=${rootPass}`,
      "--baseline-allowlist=baseline.json",
      "--json",
    ]);
    expect(passRes.status).toBe(0);
    expect(passRes.json?.ok).toBe(true);

    // 2. Adding a second suppression in code beyond baselined count fails (exit 1)
    const rootExceeded = createFixtureProject({
      "src/lib/legacy.ts": "// @ts-ignore\n// @ts-ignore\nexport const x = 1;\n",
      "verifications/tier1/semgrep/suppression-allowlist.json": baselineAllowlist,
      "baseline.json": baselineAllowlist,
    });
    const exceededRes = runCli(SUPPRESSION_GATE_CLI, [
      `--root=${rootExceeded}`,
      "--baseline-allowlist=baseline.json",
      "--json",
    ]);
    expect(exceededRes.status).toBe(1);

    // 3. Adding a new entry to allowlist vs baseline fails (exit 1)
    const addedEntryAllowlist = JSON.stringify(
      {
        schemaVersion: 1,
        maxTotalCount: 2,
        entries: [
          {
            file: "src/lib/legacy.ts",
            rule: "ts-ignore",
            count: 1,
            reason: "Legacy third-party typing gap tracked for removal",
          },
          {
            file: "src/lib/new.ts",
            rule: "eslint-disable",
            count: 1,
            reason: "Attempted new escape hatch",
          },
        ],
      },
      null,
      2,
    );
    const rootAddedEntry = createFixtureProject({
      "src/lib/legacy.ts": "// @ts-ignore\nexport const x = 1;\n",
      "src/lib/new.ts": "// eslint-disable-next-line\nexport const y = 2;\n",
      "verifications/tier1/semgrep/suppression-allowlist.json": addedEntryAllowlist,
      "baseline.json": baselineAllowlist,
    });
    const addedEntryRes = runCli(SUPPRESSION_GATE_CLI, [
      `--root=${rootAddedEntry}`,
      "--baseline-allowlist=baseline.json",
      "--json",
    ]);
    expect(addedEntryRes.status).toBe(1);
    const addedRules = (
      (addedEntryRes.json?.violations as Array<{ rule: string }>) ?? []
    ).map((v) => v.rule);
    expect(addedRules).toContain("allowlist-new-entry-forbidden");
    expect(addedRules).toContain("allowlist-shrink-only-violation");

    // 4. Increasing count on an existing allowlist entry fails (exit 1)
    const bumpedCountAllowlist = JSON.stringify(
      {
        schemaVersion: 1,
        maxTotalCount: 2,
        entries: [
          {
            file: "src/lib/legacy.ts",
            rule: "ts-ignore",
            count: 2,
            reason: "Bumped count",
          },
        ],
      },
      null,
      2,
    );
    const rootBumped = createFixtureProject({
      "src/lib/legacy.ts": "// @ts-ignore\n// @ts-ignore\nexport const x = 1;\n",
      "verifications/tier1/semgrep/suppression-allowlist.json": bumpedCountAllowlist,
      "baseline.json": baselineAllowlist,
    });
    const bumpedRes = runCli(SUPPRESSION_GATE_CLI, [
      `--root=${rootBumped}`,
      "--baseline-allowlist=baseline.json",
      "--json",
    ]);
    expect(bumpedRes.status).toBe(1);
    const bumpedRules = (
      (bumpedRes.json?.violations as Array<{ rule: string }>) ?? []
    ).map((v) => v.rule);
    expect(bumpedRules).toContain("allowlist-count-increased");

    // 5. Shrinking allowlist (removing entry & dropping maxTotalCount to 0) passes (exit 0)
    const shrunkAllowlist = JSON.stringify(
      {
        schemaVersion: 1,
        maxTotalCount: 0,
        entries: [],
      },
      null,
      2,
    );
    const rootShrunk = createFixtureProject({
      "src/lib/legacy.ts": "export const x = 1;\n",
      "verifications/tier1/semgrep/suppression-allowlist.json": shrunkAllowlist,
      "baseline.json": baselineAllowlist,
    });
    const shrunkRes = runCli(SUPPRESSION_GATE_CLI, [
      `--root=${rootShrunk}`,
      "--baseline-allowlist=baseline.json",
      "--json",
    ]);
    expect(shrunkRes.status).toBe(0);
    expect(shrunkRes.json?.ok).toBe(true);
  });

  it("exits 0 against the current repository baseline", () => {
    const res = runCli(SUPPRESSION_GATE_CLI, [
      `--root=${REPO_ROOT}`,
      `--baseline-allowlist=${path.join(REPO_ROOT, "verifications", "tier1", "semgrep", "suppression-allowlist.json")}`,
      "--json",
    ]);
    expect(res.status).toBe(0);
    expect(res.json?.ok).toBe(true);
  });
});

describe("Tier 1 JSX-Safe Production Stub Scanner (check-production-stubs.mjs CLI)", () => {
  it("exits 0 on clean production files including React <input placeholder='...' /> and Debt Simplification copy", () => {
    const root = createFixtureProject({
      "src/components/EmailField.tsx": `
export interface EmailFieldProps {
  placeholder?: string;
}

export function EmailField({ placeholder = "you@example.com" }: EmailFieldProps) {
  return (
    <input
      type="email"
      placeholder={placeholder}
      className="placeholder:text-outline"
    />
  );
}
`,
      "src/components/SearchBox.tsx": `
export function SearchBox() {
  return <input placeholder="Search expenses, merchants, or split groups..." />;
}
`,
      "src/components/BalancesCard.tsx": `
export function BalancesCard({ simplifiedTransfers }: { simplifiedTransfers: unknown[] }) {
  return (
    <section aria-label="About Simplified Peer Balances">
      <p>Inspect each member's net position and simplified transfers for the selected group.</p>
      <span>{simplifiedTransfers.length}</span>
    </section>
  );
}
`,
      "tests/example.test.ts": `
import { vi } from "vitest";
// TODO: test helper
export const mockUsers = vi.fn(() => "placeholder for now");
`,
    });

    const res = runCli(STUB_SCANNER_CLI, [`--root=${root}`, "--json"]);
    expect(res.status).toBe(0);
    expect(res.json?.ok).toBe(true);
    expect(res.json?.violations).toEqual([]);
  });

  const stubCases: Array<{
    name: string;
    file: string;
    content: string;
    expectedRule: string;
  }> = [
    {
      name: '"for now" in comment',
      file: "src/services/expenses.service.ts",
      content: "// return empty array for now\nexport const list = () => [];\n",
      expectedRule: "stub-for-now",
    },
    {
      name: '"for now" in string',
      file: "src/controllers/expenses.controller.ts",
      content: 'export const msg = "Skipping verification for now";\n',
      expectedRule: "stub-for-now",
    },
    {
      name: '"for simplicity" in comment',
      file: "src/services/groups.service.ts",
      content: "// hardcode USD for simplicity\nexport const currency = 'USD';\n",
      expectedRule: "stub-for-simplicity",
    },
    {
      name: '"simplified" in comment',
      file: "src/services/settlements.service.ts",
      content: "// simplified calculation\nexport const calc = () => 0;\n",
      expectedRule: "stub-simplified",
    },
    {
      name: '"simplified" in stub string',
      file: "src/lib/fx.ts",
      content: 'export const mode = "simplified implementation";\n',
      expectedRule: "stub-simplified",
    },
    {
      name: '"in a real implementation" in comment',
      file: "src/services/auth.service.ts",
      content: "// in a real implementation this would verify the token\nexport const verify = () => true;\n",
      expectedRule: "stub-in-a-real-implementation",
    },
    {
      name: '"as a fallback" in comment',
      file: "src/lib/session.ts",
      content: "// return default user as a fallback\nexport const getUser = () => null;\n",
      expectedRule: "stub-as-a-fallback",
    },
    {
      name: "TODO in comment",
      file: "src/controllers/groups.controller.ts",
      content: "// TODO: enforce membership check\nexport const check = () => true;\n",
      expectedRule: "stub-todo",
    },
    {
      name: "TODO in string",
      file: "src/services/reports.service.ts",
      content: 'export function run() { throw new Error("TODO: implement report export"); }\n',
      expectedRule: "stub-todo",
    },
    {
      name: "vitest import in production code",
      file: "src/services/mocked.service.ts",
      content: 'import { vi } from "vitest";\nexport const fn = vi.fn();\n',
      expectedRule: "stub-mock-in-production",
    },
    {
      name: "vi.mock call in production code",
      file: "src/lib/bad.ts",
      content: 'declare const vi: { mock: (s: string) => void };\nvi.mock("./real");\n',
      expectedRule: "stub-mock-in-production",
    },
    {
      name: "mockData identifier in production code",
      file: "src/services/demo.service.ts",
      content: "export const mockData = [{ id: '1' }];\n",
      expectedRule: "stub-mock-in-production",
    },
    {
      name: "stub response comment in production code",
      file: "src/app/api/demo/route.ts",
      content: "// stub response until backend is wired\nexport const GET = () => new Response('ok');\n",
      expectedRule: "stub-mock-in-production",
    },
    {
      name: "placeholder in TSX comment",
      file: "src/components/Panel.tsx",
      content: "export function Panel() { return <div>{/* placeholder until chart ships */}<span>Chart</span></div>; }\n",
      expectedRule: "stub-placeholder",
    },
    {
      name: "placeholder in non-JSX server service string",
      file: "src/services/billing.service.ts",
      content: 'export function getReceiptUrl(): string { return "placeholder"; }\n',
      expectedRule: "stub-placeholder",
    },
    {
      name: "placeholder identifier in non-JSX server API route",
      file: "src/app/api/demo/route.ts",
      content: "export const placeholderPayload = { ok: true };\n",
      expectedRule: "stub-placeholder",
    },
  ];

  for (const tc of stubCases) {
    it(`exits 1 when ${tc.name} is introduced`, () => {
      const root = createFixtureProject({
        [tc.file]: tc.content,
      });

      const res = runCli(STUB_SCANNER_CLI, [`--root=${root}`, "--json"]);
      expect(res.status).toBe(1);
      expect(res.json?.ok).toBe(false);
      const violations = (res.json?.violations as Array<{ rule: string }>) ?? [];
      expect(violations.some((v) => v.rule === tc.expectedRule)).toBe(true);
    });
  }

  it("exits 0 against the current repository baseline and via run-tier1-local.mjs", () => {
    const directRes = runCli(STUB_SCANNER_CLI, [`--root=${REPO_ROOT}`, "--json"]);
    expect(directRes.status).toBe(0);
    expect(directRes.json?.ok).toBe(true);

    const runnerRes = runCli(TIER1_RUNNER_CLI, [
      "--gate=suppression-gate,production-stub-scan",
      "--json",
    ]);
    expect(runnerRes.status).toBe(0);
    expect(runnerRes.json?.ok).toBe(true);
    expect(runnerRes.json?.passedGates).toEqual([
      "suppression-gate",
      "production-stub-scan",
    ]);
  });
});
