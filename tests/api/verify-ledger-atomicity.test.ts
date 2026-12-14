import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditLedgerAtomicity } from "../../verifications/tier1/arch/verify-ledger-atomicity.mjs";

const REPO_ROOT = process.cwd();
const GATE_CLI = path.join(
  REPO_ROOT,
  "verifications",
  "tier1",
  "arch",
  "verify-ledger-atomicity.mjs",
);

const tempDirs: string[] = [];

function createFixtureProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-atomicity-gate-"));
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

function runCli(args: string[]): CliRunResult {
  const proc = spawnSync(process.execPath, [GATE_CLI, ...args], {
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

describe("Tier 1 Ledger Atomicity AST Ratchet (verify-ledger-atomicity.mjs)", () => {
  describe("Service layer checks", () => {
    it("passes for single-mutation service methods and read-only methods", () => {
      const root = createFixtureProject({
        "src/services/expenses.service.ts": `
async function list(supabase: any) {
  return await supabase.from("expenses").select("*");
}

async function create(supabase: any, payload: unknown) {
  await supabase.from("expenses").select("id");
  return await supabase.from("expenses").insert(payload);
}

async function remove(supabase: any, id: string) {
  return await supabase.from("expenses").delete().eq("id", id);
}

export const expensesService = { list, create, remove };
`,
      });

      const result = auditLedgerAtomicity(root);
      expect(result.ok).toBe(true);
      expect(result.violations).toEqual([]);
      expect(result.summary.mutatingServiceMethods).toBe(2);
    });

    it("rejects direct multi-mutations in an exported service method", () => {
      const root = createFixtureProject({
        "src/services/expenses.service.ts": `
async function createAndPatch(supabase: any, payload: unknown) {
  const created = await supabase.from("expenses").insert(payload);
  await supabase.from("expenses").update({ synced: true }).eq("id", created.id);
  return created;
}

export const expensesService = { createAndPatch };
`,
      });

      const cli = runCli([`--root=${root}`, "--json"]);
      expect(cli.status).toBe(1);
      expect(cli.json?.ok).toBe(false);
      const violations = (cli.json?.violations as Array<{ ruleId: string; id: string }>) ?? [];
      expect(violations.some((v) => v.ruleId === "service-multi-mutation" && v.id === "expensesService.createAndPatch")).toBe(true);
    });

    it("catches local variable query-builder aliases doing multiple writes", () => {
      const root = createFixtureProject({
        "src/services/expenses.service.ts": `
async function upsertThenDelete(supabase: any, payload: unknown) {
  const table = supabase.from("expenses");
  await table.upsert(payload);
  await table.delete().eq("id", "old");
}

export const expensesService = { upsertThenDelete };
`,
      });

      const result = auditLedgerAtomicity(root);
      expect(result.ok).toBe(false);
      expect(result.violations[0]?.ruleId).toBe("service-multi-mutation");
      expect(result.findings[0]?.mutationCount).toBe(2);
    });

    it("catches helper-split bypasses across private functions and repeated helper calls in services", () => {
      const root = createFixtureProject({
        "src/services/groups.service.ts": `
async function writePartA(supabase: any) {
  return await supabase.from("groups").insert({ name: "A" });
}

async function writePartB(supabase: any) {
  return await writePartBInner(supabase);
}

async function writePartBInner(supabase: any) {
  return await supabase.from("groups").update({ name: "B" });
}

async function createSplit(supabase: any) {
  await writePartA(supabase);
  await writePartB(supabase);
}

async function createRepeated(supabase: any) {
  await writePartA(supabase);
  await writePartA(supabase);
}

export const groupsService = { createSplit, createRepeated };
`,
      });

      const result = auditLedgerAtomicity(root);
      expect(result.ok).toBe(false);
      const ids = result.violations
        .filter((v) => v.ruleId === "service-multi-mutation")
        .map((v) => v.id)
        .sort();
      expect(ids).toEqual([
        "groupsService.createRepeated",
        "groupsService.createSplit",
      ]);
    });

    it("does not false-positive on Map.delete(), Set.delete(), URLSearchParams.delete(), or Array.from()", () => {
      const root = createFixtureProject({
        "src/services/fx.service.ts": `
const fxCache = new Map<string, number>();
const fxInFlight = new Map<string, Promise<number>>();
const seenSet = new Set<string>();

function evictCache(key: string) {
  fxCache.delete(key);
  fxInFlight.delete(key);
  seenSet.delete(key);
  const params = new URLSearchParams("a=1&b=2");
  params.delete("a");
  params.delete("b");
  return Array.from(seenSet);
}

async function getRate(key: string) {
  evictCache(key);
  fxCache.delete(key);
  fxInFlight.delete(key);
  return 1;
}

export const fxService = { getRate };
`,
      });

      const result = auditLedgerAtomicity(root);
      expect(result.ok).toBe(true);
      expect(result.violations).toEqual([]);
      expect(result.summary.mutatingServiceMethods).toBe(0);
    });
  });

  describe("Controller layer checks", () => {
    it("passes for single-mutation controller actions with multiple read calls and non-DB auth calls", () => {
      const root = createFixtureProject({
        "src/services/groups.service.ts": `
async function getById(supabase: any) {
  return await supabase.from("groups").select("*");
}
export const groupsService = { getById };
`,
        "src/services/transactions.service.ts": `
async function deleteAccountAtomic(supabase: any) {
  return await supabase.rpc("delete_account_atomic");
}
export const transactionsService = { deleteAccountAtomic };
`,
        "src/services/account.service.ts": `
async function remove(adminClient: any, userId: string) {
  return await adminClient.auth.admin.deleteUser(userId);
}
export const accountService = { remove };
`,
        "src/controllers/account.controller.ts": `
import { groupsService } from "@/services/groups.service";
import { transactionsService } from "@/services/transactions.service";
import { accountService } from "@/services/account.service";

async function remove(userId: string) {
  await groupsService.getById(null);
  await transactionsService.deleteAccountAtomic(null);
  await accountService.remove(null, userId);
}

export const accountController = { remove };
`,
      });

      const result = auditLedgerAtomicity(root);
      expect(result.ok).toBe(true);
      expect(result.violations).toEqual([]);
    });

    it("rejects direct multi-mutations in a controller action", () => {
      const root = createFixtureProject({
        "src/services/expenses.service.ts": `
async function create(supabase: any) {
  return await supabase.from("expenses").insert({});
}
export const expensesService = { create };
`,
        "src/services/audit-logs.service.ts": `
async function create(supabase: any) {
  return await supabase.from("group_audit_logs").insert({});
}
export const auditLogsService = { create };
`,
        "src/controllers/expenses.controller.ts": `
import { expensesService } from "@/services/expenses.service";
import { auditLogsService } from "@/services/audit-logs.service";

async function create() {
  await expensesService.create(null);
  await auditLogsService.create(null);
}

export const expensesController = { create };
`,
      });

      const cli = runCli([`--root=${root}`, "--json"]);
      expect(cli.status).toBe(1);
      expect(cli.json?.ok).toBe(false);
      const violations = (cli.json?.violations as Array<{ ruleId: string; id: string }>) ?? [];
      expect(
        violations.some(
          (v) =>
            v.ruleId === "controller-multi-mutation" &&
            v.id === "expensesController.create",
        ),
      ).toBe(true);
    });

    it("catches helper-split bypasses in controllers across private helpers", () => {
      const root = createFixtureProject({
        "src/services/group-members.service.ts": `
async function add(supabase: any) {
  return await supabase.from("group_members").insert({});
}
export const groupMembersService = { add };
`,
        "src/services/group-invites.service.ts": `
async function accept(supabase: any) {
  return await supabase.from("group_invites").update({});
}
export const groupInvitesService = { accept };
`,
        "src/controllers/group-invites.controller.ts": `
import { groupMembersService } from "@/services/group-members.service";
import { groupInvitesService } from "@/services/group-invites.service";

async function addMemberStep() {
  return await groupMembersService.add(null);
}

async function markAcceptedStep() {
  return await groupInvitesService.accept(null);
}

async function acceptSplit() {
  await addMemberStep();
  await markAcceptedStep();
}

export const groupInvitesController = { acceptSplit };
`,
      });

      const result = auditLedgerAtomicity(root);
      expect(result.ok).toBe(false);
      expect(
        result.violations.some(
          (v) =>
            v.ruleId === "controller-multi-mutation" &&
            v.id === "groupInvitesController.acceptSplit",
        ),
      ).toBe(true);
    });
  });

  describe("Shrink-only allowlist enforcement", () => {
    const baseFiles: Record<string, string> = {
      "src/services/group-members.service.ts": `
async function add(supabase: any) {
  return await supabase.from("group_members").insert({});
}
export const groupMembersService = { add };
`,
      "src/services/group-invites.service.ts": `
async function accept(supabase: any) {
  return await supabase.from("group_invites").update({});
}
export const groupInvitesService = { accept };
`,
      "src/controllers/group-invites.controller.ts": `
import { groupMembersService } from "@/services/group-members.service";
import { groupInvitesService } from "@/services/group-invites.service";

async function accept() {
  await groupMembersService.add(null);
  await groupInvitesService.accept(null);
}

export const groupInvitesController = { accept };
`,
    };

    const baselineAllowlist = {
      schemaVersion: 1,
      maxTotalCount: 1,
      entries: [
        {
          id: "groupInvitesController.accept",
          file: "src/controllers/group-invites.controller.ts",
          layer: "controller",
          mutationCount: 2,
          reason: "Legacy flow pending RPC migration.",
        },
      ],
    };

    it("passes when findings match the shrink-only allowlist baseline", () => {
      const root = createFixtureProject({
        ...baseFiles,
        "verifications/tier1/arch/ledger-atomicity-allowlist.json":
          JSON.stringify(baselineAllowlist, null, 2),
        "baseline.json": JSON.stringify(baselineAllowlist, null, 2),
      });

      const cli = runCli([
        `--root=${root}`,
        `--baseline-allowlist=${path.join(root, "baseline.json")}`,
        "--json",
      ]);
      expect(cli.status).toBe(0);
      expect(cli.json?.ok).toBe(true);
    });

    it("fails when a new entry is added to the allowlist or maxTotalCount grows", () => {
      const expandedAllowlist = {
        schemaVersion: 1,
        maxTotalCount: 2,
        entries: [
          ...baselineAllowlist.entries,
          {
            id: "expensesController.create",
            file: "src/controllers/expenses.controller.ts",
            layer: "controller",
            mutationCount: 2,
            reason: "Attempted new allowlist entry.",
          },
        ],
      };

      const root = createFixtureProject({
        ...baseFiles,
        "verifications/tier1/arch/ledger-atomicity-allowlist.json":
          JSON.stringify(expandedAllowlist, null, 2),
        "baseline.json": JSON.stringify(baselineAllowlist, null, 2),
      });

      const cli = runCli([
        `--root=${root}`,
        `--baseline-allowlist=${path.join(root, "baseline.json")}`,
        "--json",
      ]);
      expect(cli.status).toBe(1);
      expect(cli.json?.ok).toBe(false);
      const ruleIds = new Set(
        ((cli.json?.violations as Array<{ ruleId: string }>) ?? []).map(
          (v) => v.ruleId,
        ),
      );
      expect(ruleIds.has("allowlist-shrink-only-violation")).toBe(true);
      expect(ruleIds.has("allowlist-new-entry-forbidden")).toBe(true);
    });

    it("fails when an allowlisted flow grows in mutationCount in code or allowlist", () => {
      const bumpedAllowlist = {
        schemaVersion: 1,
        maxTotalCount: 1,
        entries: [
          {
            ...baselineAllowlist.entries[0],
            mutationCount: 3,
          },
        ],
      };

      const root = createFixtureProject({
        ...baseFiles,
        "src/controllers/group-invites.controller.ts": `
import { groupMembersService } from "@/services/group-members.service";
import { groupInvitesService } from "@/services/group-invites.service";

async function accept() {
  await groupMembersService.add(null);
  await groupInvitesService.accept(null);
  await groupInvitesService.accept(null);
}

export const groupInvitesController = { accept };
`,
        "verifications/tier1/arch/ledger-atomicity-allowlist.json":
          JSON.stringify(bumpedAllowlist, null, 2),
        "baseline.json": JSON.stringify(baselineAllowlist, null, 2),
      });

      const resWithBumpedAllowlist = auditLedgerAtomicity(root, {
        baselineAllowlistPath: path.join(root, "baseline.json"),
      });
      expect(resWithBumpedAllowlist.ok).toBe(false);
      expect(
        resWithBumpedAllowlist.violations.some(
          (v) => v.ruleId === "allowlist-count-increased",
        ),
      ).toBe(true);

      const resAgainstOriginal = auditLedgerAtomicity(root, {
        allowlistPath: path.join(root, "baseline.json"),
      });
      expect(resAgainstOriginal.ok).toBe(false);
      expect(
        resAgainstOriginal.violations.some(
          (v) => v.ruleId === "allowlist-mutation-count-exceeded",
        ),
      ).toBe(true);
    });

    it("passes when an allowlisted flow is fixed and the allowlist shrinks", () => {
      const shrunkAllowlist = {
        schemaVersion: 1,
        maxTotalCount: 0,
        entries: [],
      };

      const root = createFixtureProject({
        "src/services/transactions.service.ts": `
async function acceptInviteAtomic(supabase: any) {
  return await supabase.rpc("accept_invite_atomic");
}
export const transactionsService = { acceptInviteAtomic };
`,
        "src/controllers/group-invites.controller.ts": `
import { transactionsService } from "@/services/transactions.service";

async function accept() {
  await transactionsService.acceptInviteAtomic(null);
}

export const groupInvitesController = { accept };
`,
        "verifications/tier1/arch/ledger-atomicity-allowlist.json":
          JSON.stringify(shrunkAllowlist, null, 2),
        "baseline.json": JSON.stringify(baselineAllowlist, null, 2),
      });

      const cli = runCli([
        `--root=${root}`,
        `--baseline-allowlist=${path.join(root, "baseline.json")}`,
        "--json",
      ]);
      expect(cli.status).toBe(0);
      expect(cli.json?.ok).toBe(true);
    });
  });

  describe("Repository baseline smoke check", () => {
    it("exits 0 against the real repository with exactly the 5 audited legacy controller flows baselined", () => {
      const cli = runCli([`--root=${REPO_ROOT}`, "--json"]);
      expect(cli.status).toBe(0);
      expect(cli.json?.ok).toBe(true);

      const summary = cli.json?.summary as {
        totalFindings: number;
        baselinedFindings: number;
        maxTotalCount: number;
        staleAllowlistEntries: number;
        errors: number;
      };
      expect(summary.totalFindings).toBe(5);
      expect(summary.baselinedFindings).toBe(5);
      expect(summary.maxTotalCount).toBe(5);
      expect(summary.staleAllowlistEntries).toBe(0);
      expect(summary.errors).toBe(0);

      const findingIds = (
        (cli.json?.findings as Array<{ id: string }>) ?? []
      )
        .map((f) => f.id)
        .sort();
      expect(findingIds).toEqual([
        "groupInvitesController.accept",
        "groupSettingsController.update",
        "reportOutboxController.runCron",
        "settlementHandlesController.create",
        "settlementHandlesController.update",
      ]);
    });
  });
});
