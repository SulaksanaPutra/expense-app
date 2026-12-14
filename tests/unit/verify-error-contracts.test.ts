import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditErrorContracts } from "../../verifications/tier1/arch/verify-error-contracts.mjs";

const tempDirs: string[] = [];

function createFixtureProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "error-contracts-guard-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

const VALID_BASE_FIXTURE: Record<string, string> = {
  "src/lib/errors.ts": `
export const DOMAIN_ERROR_CODES = {
  UNAUTHENTICATED: "UNAUTHENTICATED",
  DOMAIN_CONFLICT: "DOMAIN_CONFLICT",
  VALIDATION_ERROR: "VALIDATION_ERROR",
} as const;

const APP_ERROR_DIAGNOSTICS: Record<string, string> = {
  UNAUTHENTICATED: "Session user id missing during internal app invocation.",
  DOMAIN_CONFLICT: "Domain state transition rejected.",
  VALIDATION_ERROR: "Input schema failed validation.",
};

export class DomainError extends Error {
  readonly code: string;
  readonly details?: Record<string, unknown>;
  constructor(code: string, details?: Record<string, unknown>) {
    super(APP_ERROR_DIAGNOSTICS[code] ?? code);
    this.code = code;
    this.details = details;
  }
}

export class UnauthenticatedError extends DomainError {
  constructor(details?: Record<string, unknown>) {
    super(DOMAIN_ERROR_CODES.UNAUTHENTICATED, details);
  }
}

export class DomainConflictError extends DomainError {
  constructor(details?: Record<string, unknown>) {
    super(DOMAIN_ERROR_CODES.DOMAIN_CONFLICT, details);
  }
}

export class ValidationDomainError extends DomainError {
  constructor(details?: Record<string, unknown>) {
    super(DOMAIN_ERROR_CODES.VALIDATION_ERROR, details);
  }
}
`,
  "src/lib/errors/http.ts": `
import { DOMAIN_ERROR_CODES, DomainError } from "@/lib/errors";

export const DOMAIN_ERROR_HTTP_MAP = {
  [DOMAIN_ERROR_CODES.UNAUTHENTICATED]: {
    status: 401,
    code: DOMAIN_ERROR_CODES.UNAUTHENTICATED,
    message: "Authentication required.",
  },
  [DOMAIN_ERROR_CODES.DOMAIN_CONFLICT]: {
    status: 409,
    code: DOMAIN_ERROR_CODES.DOMAIN_CONFLICT,
    message: "Operation conflicts with current domain state.",
  },
  [DOMAIN_ERROR_CODES.VALIDATION_ERROR]: {
    status: 400,
    code: DOMAIN_ERROR_CODES.VALIDATION_ERROR,
    message: "Validation failed.",
  },
};

export function mapDomainErrorToHttp(err: unknown) {
  if (err instanceof DomainError && Object.hasOwn(DOMAIN_ERROR_HTTP_MAP, err.code)) {
    const entry = DOMAIN_ERROR_HTTP_MAP[err.code as keyof typeof DOMAIN_ERROR_HTTP_MAP];
    return { status: entry.status, code: entry.code, message: entry.message };
  }
  return { status: 500, code: "INTERNAL_ERROR", message: "An unexpected error occurred." };
}
`,
  "src/app/api/[[...route]]/route.ts": `
import { Hono } from "hono";
import { mapDomainErrorToHttp } from "@/lib/errors/http";

export const app = new Hono().basePath("/api");
app.onError((err, c) => {
  const mapped = mapDomainErrorToHttp(err);
  return c.json({ error: mapped.message, code: mapped.code }, mapped.status);
});
`,
  "src/services/auth.service.ts": `
import { DomainConflictError, UnauthenticatedError } from "@/lib/errors";

async function run(ok: boolean) {
  if (!ok) {
    throw new UnauthenticatedError();
  }
  throw new DomainConflictError({ code: "OAUTH_FAILED" });
}

export const authService = { run };
`,
  "src/controllers/auth.controller.ts": `
import { z } from "zod";
import { DomainConflictError } from "@/lib/errors";

async function run(rawInput: unknown) {
  const schema = z.object({ email: z.string().min(1) });
  schema.safeParse(rawInput);
  throw new DomainConflictError({ code: "NOT_IMPLEMENTED" });
}

export const authController = { run };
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

describe("Tier 1 Error-Contract Guard (verify-error-contracts.mjs)", () => {
  it("passes when app error text lives only in src/lib/errors.ts and client errors are mapped strictly in middleware", () => {
    const root = createFixtureProject(VALID_BASE_FIXTURE);
    const result = auditErrorContracts(root);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("blocks inline error text in services (constructors, error maps/constants, searchParams, local prose aliases)", () => {
    const root = createFixtureProject({
      ...VALID_BASE_FIXTURE,
      "src/services/auth.service.ts": `
import { DomainConflictError } from "@/lib/errors";

const SAFE_OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Sign-in was cancelled. Please try again.",
};
const GENERIC_AUTH_ERROR_MESSAGE = "Authentication failed. Please try again.";
const hiddenCopy = "Unable to complete login right now.";

async function handle(origin: string) {
  const url = new URL("/login", origin);
  url.searchParams.set("error", "Authentication service is temporarily unavailable.");
  url.searchParams.set("error", hiddenCopy);
  throw new DomainConflictError("Cannot sign in right now.");
}

async function other() {
  throw new DomainConflictError({ reason: "User account is locked." });
}

export const authService = { handle, other };
`,
    });

    const result = auditErrorContracts(root);
    expect(result.ok).toBe(false);
    const ruleIds = new Set(result.violations.map((v) => v.ruleId));
    expect(ruleIds.has("no-error-text-in-service-or-controller")).toBe(true);
    expect(result.violations.length).toBeGreaterThanOrEqual(6);
  });

  it("blocks inline error text in controllers (invalid helpers, error objects, Zod prose messages, new Error)", () => {
    const root = createFixtureProject({
      ...VALID_BASE_FIXTURE,
      "src/controllers/invites.controller.ts": `
import { z } from "zod";

function invalid(code: string, message: string) {
  return { status: "invalid", code, message };
}

async function preview(raw: unknown) {
  const schema = z.object({
    fileName: z.string().min(1, "Invalid upload payload."),
  });
  schema.safeParse(raw);
  if (!raw) {
    return invalid("GROUP_NOT_FOUND", "This group could not be found.");
  }
  throw new Error("Unexpected invite failure.");
}

export const invitesController = { preview };
`,
    });

    const result = auditErrorContracts(root);
    expect(result.ok).toBe(false);
    expect(
      result.violations.filter(
        (v) => v.ruleId === "no-error-text-in-service-or-controller",
      ).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it("blocks custom Error classes outside src/lib/errors.ts and forbids controllers/services importing http mapper", () => {
    const root = createFixtureProject({
      ...VALID_BASE_FIXTURE,
      "src/controllers/bad.controller.ts": `
import { mapDomainErrorToHttp } from "@/lib/errors/http";

class LocalBadError extends Error {}

async function run() {
  void mapDomainErrorToHttp;
  throw new LocalBadError();
}

export const badController = { run };
`,
    });

    const result = auditErrorContracts(root);
    expect(result.ok).toBe(false);
    const defViolations = result.violations.filter(
      (v) => v.ruleId === "error-definition-only-in-error-lib",
    );
    expect(defViolations.length).toBeGreaterThanOrEqual(2);
  });

  it("ensures src/lib/errors.ts defines APP errors only (no HTTP statuses, headers, or framework imports)", () => {
    const root = createFixtureProject({
      ...VALID_BASE_FIXTURE,
      "src/lib/errors.ts": `
import { NextResponse } from "next/server";

export const DOMAIN_ERROR_CODES = {
  UNAUTHENTICATED: "UNAUTHENTICATED",
  DOMAIN_CONFLICT: "DOMAIN_CONFLICT",
  VALIDATION_ERROR: "VALIDATION_ERROR",
} as const;

export class DomainError extends Error {
  readonly status = 401;
  readonly header = "Retry-After";
  toHttp() {
    return NextResponse.json({ error: "No" }, { status: 401 });
  }
}
`,
    });

    const result = auditErrorContracts(root);
    expect(result.ok).toBe(false);
    const libViolations = result.violations.filter(
      (v) => v.ruleId === "error-lib-app-error-only",
    );
    expect(libViolations.length).toBeGreaterThanOrEqual(3);
  });

  it("blocks middleware from forwarding APP err.message directly to clients and catches unmapped domain error codes", () => {
    const root = createFixtureProject({
      ...VALID_BASE_FIXTURE,
      "src/lib/errors/http.ts": `
import { DOMAIN_ERROR_CODES, DomainError } from "@/lib/errors";

export const DOMAIN_ERROR_HTTP_MAP = {
  [DOMAIN_ERROR_CODES.UNAUTHENTICATED]: {
    status: 401,
    code: DOMAIN_ERROR_CODES.UNAUTHENTICATED,
    message: "Authentication required.",
  },
};

export function mapDomainErrorToHttp(err: unknown) {
  if (err instanceof DomainError) {
    const rawMsg = err.message;
    return { status: 400, code: err.code, message: rawMsg };
  }
  return { status: 500, code: "INTERNAL_ERROR", message: "An unexpected error occurred." };
}
`,
    });

    const result = auditErrorContracts(root);
    expect(result.ok).toBe(false);
    const mwViolations = result.violations.filter(
      (v) => v.ruleId === "middleware-owns-client-error-mapping",
    );
    // 1 passthrough violation + 2 unmapped DOMAIN_ERROR_CODES (DOMAIN_CONFLICT, VALIDATION_ERROR)
    expect(mwViolations.length).toBe(3);
  });
});
