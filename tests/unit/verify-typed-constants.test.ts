import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditTypedConstants } from "../../verifications/tier1/arch/verify-typed-constants.mjs";

const tempDirs: string[] = [];

function createFixtureProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "typed-constants-guard-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

const VALID_FIXTURE: Record<string, string> = {
  "src/types/common.ts": `
export const HEALTH_STATUS = {
  OK: "ok",
  READY: "ready",
  DEGRADED: "degraded",
} as const;

export type HealthStatus = (typeof HEALTH_STATUS)[keyof typeof HEALTH_STATUS];
`,
  "src/types/reminders.ts": `
export const REMINDER_CHANNEL = {
  PUSH: "PUSH",
  SMS: "SMS",
} as const;

export const REMINDER_DELIVERY_MODE = {
  PUSH: "push",
  SMS: "sms",
} as const;

export type ReminderChannel = (typeof REMINDER_CHANNEL)[keyof typeof REMINDER_CHANNEL];
export type ReminderDeliveryMode = (typeof REMINDER_DELIVERY_MODE)[keyof typeof REMINDER_DELIVERY_MODE];
`,
  "src/types/index.ts": `
export * from "./common";
export * from "./reminders";
`,
  "src/controllers/reminders.controller.ts": `
import { HEALTH_STATUS, REMINDER_CHANNEL, REMINDER_DELIVERY_MODE } from "@/types";

async function send(channel: string) {
  const isStr = typeof channel === "string";
  const deliveryMode =
    isStr && channel === REMINDER_CHANNEL.SMS
      ? REMINDER_DELIVERY_MODE.SMS
      : REMINDER_DELIVERY_MODE.PUSH;
  return { status: HEALTH_STATUS.OK, deliveryMode };
}

export const remindersController = { send };
`,
  "src/services/reminders.service.ts": `
async function list(supabase: any, groupId: string) {
  const rows = await supabase
    .from("reminder_logs")
    .select("*", { count: "exact" })
    .eq("group_id", groupId)
    .order("sent_at", { ascending: false });
  const encoded = Buffer.from(groupId, "utf8").toString("hex");
  const url = new URL("/login", "https://example.com");
  url.searchParams.set("next", "/dashboard");
  console.warn("remindersService.diagnostic", encoded);
  return rows;
}

export const remindersService = { list };
`,
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Tier 1 Typed-Constants & Common-Types Guard (verify-typed-constants.mjs)", () => {
  it("passes when controllers and services use constants from src/types/ and only technical plumbing strings appear", () => {
    const root = createFixtureProject(VALID_FIXTURE);
    const result = auditTypedConstants(root);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("blocks direct string literals like ternary mode values, z.enum values, and status strings in controllers and services", () => {
    const root = createFixtureProject({
      ...VALID_FIXTURE,
      "src/controllers/reminders.controller.ts": `
import { z } from "zod";
import { REMINDER_CHANNEL } from "@/types";

async function send(channel: string, raw: unknown) {
  z.enum(["all", "paid-by-me"]).safeParse(raw);
  return {
    status: "ok",
    deliveryMode: channel === REMINDER_CHANNEL.SMS ? "sms" : "push",
  };
}

export const remindersController = { send };
`,
      "src/services/auth.service.ts": `
async function oauth() {
  return { provider: "google" };
}
export const authService = { oauth };
`,
    });

    const result = auditTypedConstants(root);
    expect(result.ok).toBe(false);
    const directHits = result.violations.filter(
      (v) => v.ruleId === "no-direct-strings-in-controller-or-service",
    );
    expect(directHits.map((v) => v.file)).toContain("src/controllers/reminders.controller.ts");
    expect(directHits.map((v) => v.file)).toContain("src/services/auth.service.ts");
    // "all", "paid-by-me", "ok", "sms", "push", "google"
    expect(directHits.length).toBe(6);
  });

  it("fails when src/types/common.ts is missing or not re-exported by src/types/index.ts", () => {
    const withoutCommon = { ...VALID_FIXTURE };
    delete withoutCommon["src/types/common.ts"];
    const root1 = createFixtureProject(withoutCommon);
    const res1 = auditTypedConstants(root1);
    expect(res1.ok).toBe(false);
    expect(
      res1.violations.some((v) => v.ruleId === "types-common-constants-contract"),
    ).toBe(true);

    const root2 = createFixtureProject({
      ...VALID_FIXTURE,
      "src/types/index.ts": `export * from "./reminders";`,
    });
    const res2 = auditTypedConstants(root2);
    expect(res2.ok).toBe(false);
    expect(
      res2.violations.some(
        (v) =>
          v.ruleId === "types-common-constants-contract" &&
          v.file === "src/types/index.ts",
      ),
    ).toBe(true);
  });

  it("rejects DB interfaces, runtime functions, or non-as-const variables inside src/types/common.ts", () => {
    const root = createFixtureProject({
      ...VALID_FIXTURE,
      "src/types/common.ts": `
export interface BadShape { id: string }
export const MUTABLE_MAP = { OK: "ok" };
export function helper() { return "nope"; }
`,
    });

    const result = auditTypedConstants(root);
    expect(result.ok).toBe(false);
    const commonViolations = result.violations.filter(
      (v) => v.ruleId === "types-common-constants-contract",
    );
    expect(commonViolations.length).toBe(3);
  });
});
