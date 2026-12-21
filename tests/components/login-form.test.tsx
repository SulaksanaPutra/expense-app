// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LoginForm } from "@/app/login/components/login-form";

function spyOnFetch() {
  return vi.spyOn(globalThis, "fetch");
}

afterEach(() => {
  cleanup();
});

describe("LoginForm", () => {
  const assignMock = vi.fn();

  beforeEach(() => {
    vi.restoreAllMocks();
    assignMock.mockReset();
    Object.defineProperty(window, "location", {
      value: {
        ...window.location,
        assign: assignMock,
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(window, "PublicKeyCredential", {
      value: class PublicKeyCredentialMock {},
      configurable: true,
    });
  });

  it("renders centered login card with email input, Magic Link CTA, and Google OAuth CTA", () => {
    render(<LoginForm />);

    expect(
      screen.getByRole("heading", { name: "Sign in to your ledger" }),
    ).toBeInTheDocument();

    const emailInput = screen.getByLabelText(/Email address/i);
    expect(emailInput).toHaveAttribute("type", "email");
    expect(emailInput).toHaveAttribute("autocomplete", "email");
    expect(emailInput).toBeRequired();
    expect(emailInput).not.toHaveAttribute("aria-invalid");

    expect(
      screen.getByRole("button", { name: "Send Magic Link" }),
    ).toHaveAttribute("type", "submit");
    expect(
      screen.getByRole("button", { name: "Continue with Google" }),
    ).toHaveAttribute("type", "button");
  });

  it("validates email after interaction/submit, focuses invalid field, and clears error on input", async () => {
    const user = userEvent.setup();
    const fetchSpy = spyOnFetch();
    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/Email address/i);
    const submitBtn = screen.getByRole("button", { name: "Send Magic Link" });

    // Submit empty -> validates, shows alert, focuses email input
    await user.click(submitBtn);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter your email address.",
    );
    expect(emailInput).toHaveAttribute("aria-invalid", "true");
    expect(emailInput).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Typing clears existing error immediately
    await user.type(emailInput, "not-an-email");
    expect(emailInput).not.toHaveAttribute("aria-invalid");

    // Blurring invalid edited value shows format error
    await user.tab();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter an email address in the format you@example.com.",
    );
    expect(emailInput).toHaveAttribute("aria-invalid", "true");
  });

  it("submits Magic Link OTP via BFF endpoint with preserved redirectTo and shows confirmation banner", async () => {
    const user = userEvent.setup();
    const fetchSpy = spyOnFetch().mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { sent: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<LoginForm nextPath="/split-groups?group=apt4b" />);

    const emailInput = screen.getByLabelText(/Email address/i);
    await user.type(emailInput, "  alex@example.com ");
    await user.click(screen.getByRole("button", { name: "Send Magic Link" }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/auth/magic-link",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            email: "alex@example.com",
            redirectTo: "/split-groups?group=apt4b",
          }),
        }),
      );
    });

    expect(screen.getByRole("status")).toHaveTextContent("Check your email");
    expect(screen.getByRole("status")).toHaveTextContent("alex@example.com");
  });

  it("displays error alert when Magic Link BFF request fails", async () => {
    const user = userEvent.setup();
    spyOnFetch().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: "Rate limit exceeded", code: "OVER_LIMIT" }),
        { status: 429, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<LoginForm />);

    await user.type(
      screen.getByLabelText(/Email address/i),
      "alex@example.com",
    );
    await user.click(screen.getByRole("button", { name: "Send Magic Link" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Rate limit exceeded",
      );
    });
  });

  it("triggers Google OAuth sign-in via BFF endpoint with safe redirectTo", async () => {
    const user = userEvent.setup();
    const fetchSpy = spyOnFetch().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            url: "https://accounts.google.com/o/oauth2/v2/auth?state=1",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<LoginForm nextPath="/expenses" />);

    await user.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/auth/oauth/google",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ redirectTo: "/expenses" }),
        }),
      );
      expect(assignMock).toHaveBeenCalledWith(
        "https://accounts.google.com/o/oauth2/v2/auth?state=1",
      );
    });
  });

  it("renders initialError from callback failure and handles Google OAuth BFF error", async () => {
    const user = userEvent.setup();
    spyOnFetch().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: "OAuth provider unavailable",
          code: "OAUTH_INIT_FAILED",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<LoginForm initialError="Your sign-in link has expired." />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your sign-in link has expired.",
    );

    await user.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "OAuth provider unavailable",
      );
    });
  });

  it("maps 409 DOMAIN_CONFLICT with PASSKEY_UNSUPPORTED details to friendly sign-in message", async () => {
    const user = userEvent.setup();
    const fetchSpy = spyOnFetch().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: "Operation conflicts with current domain state.",
          code: "DOMAIN_CONFLICT",
          details: { code: "PASSKEY_UNSUPPORTED" },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<LoginForm />);

    await user.click(
      screen.getByRole("button", { name: "Sign in with Passkey" }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/auth/passkey/sign-in",
        expect.objectContaining({ method: "POST" }),
      );
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.",
      );
    });
  });
});
