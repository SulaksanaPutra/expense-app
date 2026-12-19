import { describe, expect, it } from "vitest";
import { isPasskeyDisabledError } from "@/utils/auth-errors";

describe("isPasskeyDisabledError (mutation)", () => {
  it("returns false for nullish, primitive non-strings, and empty/unrelated strings", () => {
    expect(isPasskeyDisabledError(null)).toBe(false);
    expect(isPasskeyDisabledError(undefined)).toBe(false);
    expect(isPasskeyDisabledError(404)).toBe(false);
    expect(isPasskeyDisabledError(501)).toBe(false);
    expect(isPasskeyDisabledError(true)).toBe(false);
    expect(isPasskeyDisabledError(false)).toBe(false);
    expect(isPasskeyDisabledError("")).toBe(false);
    expect(isPasskeyDisabledError("Internal server error 500")).toBe(false);
  });

  it("detects passkey disabled patterns in string errors case-insensitively", () => {
    expect(isPasskeyDisabledError("HTTP 404")).toBe(true);
    expect(isPasskeyDisabledError("HTTP 501")).toBe(true);
    expect(isPasskeyDisabledError("Endpoint NOT FOUND")).toBe(true);
    expect(isPasskeyDisabledError("Feature Not Enabled")).toBe(true);
    expect(isPasskeyDisabledError("Passkeys are DISABLED")).toBe(true);
    expect(isPasskeyDisabledError("WebAuthn UNSUPPORTED")).toBe(true);
  });

  it("detects status 404 and 501 on error objects and ignores other statuses", () => {
    expect(isPasskeyDisabledError({ status: 404 })).toBe(true);
    expect(isPasskeyDisabledError({ status: 501 })).toBe(true);
    expect(isPasskeyDisabledError({ status: 500 })).toBe(false);
    expect(isPasskeyDisabledError({ status: 400, message: "Bad request" })).toBe(
      false,
    );
  });

  it("inspects string code and message fields, ignores non-strings, and joins with space", () => {
    expect(isPasskeyDisabledError({ code: "PASSKEY_DISABLED" })).toBe(true);
    expect(isPasskeyDisabledError({ message: "Passkey is unsupported" })).toBe(
      true,
    );
    expect(isPasskeyDisabledError({ code: "not", message: "found" })).toBe(
      true,
    );
    expect(isPasskeyDisabledError({ code: "not", message: "enabled" })).toBe(
      true,
    );
    expect(isPasskeyDisabledError({ code: 404, message: 501 })).toBe(false);
    expect(isPasskeyDisabledError({ code: null, message: undefined })).toBe(
      false,
    );
  });
});
