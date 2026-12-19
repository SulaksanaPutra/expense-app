import { describe, expect, it } from "vitest";
import {
  DEFAULT_AUTH_REDIRECT,
  resolveRedirectParam,
} from "@/lib/auth/redirects";

describe("auth redirects mutation coverage", () => {
  it("resolves string next and redirect values from plain record objects", () => {
    expect(resolveRedirectParam({ next: "/expenses?cycle=2026-12" })).toBe(
      "/expenses?cycle=2026-12",
    );
    expect(resolveRedirectParam({ redirect: "/settings" })).toBe("/settings");
    expect(
      resolveRedirectParam({ next: "/expenses", redirect: "/settings" }),
    ).toBe("/expenses");
  });

  it("resolves the first string element when record value is an array", () => {
    expect(resolveRedirectParam({ next: ["/split-groups", "/settings"] })).toBe(
      "/split-groups",
    );
    expect(
      resolveRedirectParam({ redirect: ["/settings/profile", "/expenses"] }),
    ).toBe("/settings/profile");
    expect(resolveRedirectParam({ next: [] })).toBe(DEFAULT_AUTH_REDIRECT);
  });

  it("falls back to custom fallback when record or getter has no valid redirect", () => {
    expect(resolveRedirectParam({}, "/custom-home")).toBe("/custom-home");
    expect(resolveRedirectParam(new URLSearchParams(""), "/custom-home")).toBe(
      "/custom-home",
    );
    expect(
      resolveRedirectParam(
        new URLSearchParams("next=/expenses&redirect=/settings"),
      ),
    ).toBe("/expenses");
  });
});
