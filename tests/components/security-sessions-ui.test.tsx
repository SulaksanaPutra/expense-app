// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCollectionResponse } from "../helpers/mock-api-response";

const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { LoginForm } from "@/app/login/components/login-form";
import { SecuritySessionsCard } from "@/app/(app)/settings/components/security-sessions-card";
import { JoinGroupClient } from "@/app/join/[slug]/components/join-group-client";
import type { SecuritySessionsResource as SecuritySessionsData } from "@/dto/security-sessions";

const SECURITY_FIXTURE: SecuritySessionsData = {
  sso: {
    googleConnected: true,
    email: "jordan.davis@fastmail.com",
    providerLabel: "Google Workspace SSO",
    statusLabel: "Active",
    twoFactorEnforced: true,
  },
  passkeys: [],
  sessions: [
    {
      id: "sess-mac-1",
      deviceLabel: "MacBook Pro 16″ · Chrome (macOS)",
      browser: "Chrome",
      os: "macOS",
      deviceType: "desktop",
      location: "San Francisco, CA",
      ipAddress: "73.189.24.12",
      createdAt: "2026-11-28T01:00:00.000Z",
      lastActiveAt: "2026-11-28T09:00:00.000Z",
      isCurrent: true,
    },
  ],
};

describe("Issue #113 / #163 — Security & Active Sessions, Passkey /login, and /join BFF UI", () => {
  beforeEach(() => {
    pushMock.mockReset();
    refreshMock.mockReset();
    vi.restoreAllMocks();

    Object.defineProperty(window, "PublicKeyCredential", {
      value: class PublicKeyCredentialMock {},
      configurable: true,
    });
    Object.defineProperty(navigator, "credentials", {
      value: {
        create: vi.fn(),
        get: vi.fn(),
      },
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders current device honestly, calls /api/auth/passkey/register on + Add Passkey, and signs out all other devices via scope: others", async () => {
    const user = userEvent.setup();
    const toastSpy = vi.fn();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              id: "pk-sb-1",
              friendly_name: "Mac Touch ID Passkey",
              created_at: "2026-11-28T09:30:00.000Z",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              signedOutLocal: false,
              sessions: [SECURITY_FIXTURE.sessions[0]],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(
      <SecuritySessionsCard
        initialData={SECURITY_FIXTURE}
        onToast={toastSpy}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Security & Active Sessions" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Google Workspace SSO")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("This device")).toBeInTheDocument();
    expect(
      screen.getByText("MacBook Pro 16″ · Chrome (macOS)"),
    ).toBeInTheDocument();

    expect(fetchSpy).not.toHaveBeenCalled();

    // Enroll passkey via BFF /api/auth/passkey/register
    await user.click(screen.getByRole("button", { name: /Add Passkey/i }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/auth/passkey/register",
        expect.objectContaining({ method: "POST" }),
      );
    });
    expect(await screen.findByText("Mac Touch ID Passkey")).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalledWith(
      "/api/settings/passkeys",
      expect.objectContaining({ method: "POST" }),
    );

    // Sign Out All Other Devices
    await user.click(
      screen.getByRole("button", { name: "Sign Out All Other Devices" }),
    );

    const confirmDialog = screen.getByRole("dialog", {
      name: "Sign Out All Other Devices?",
    });
    await user.click(
      within(confirmDialog).getByRole("button", {
        name: "Sign Out All Other Devices",
      }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/settings/sessions/revoke-others",
        expect.objectContaining({
          method: "POST",
        }),
      );
    });

    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Other devices signed out",
        description: "Signed out all other active devices.",
      }),
    );
  });

  it("surfaces 409 DOMAIN_CONFLICT with PASSKEY_UNSUPPORTED details cleanly without falling back to fake metadata writes", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error:
            "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.",
          code: "DOMAIN_CONFLICT",
          details: { code: "PASSKEY_UNSUPPORTED" },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<SecuritySessionsCard initialData={SECURITY_FIXTURE} />);

    await user.click(screen.getByRole("button", { name: /Add Passkey/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/auth/passkey/register",
        expect.objectContaining({ method: "POST" }),
      );
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.",
    );
    expect(fetchSpy).not.toHaveBeenCalledWith(
      "/api/settings/passkeys",
      expect.anything(),
    );
    expect(fetchSpy).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("supports Passkey sign-in on /login via BFF and handles passkey auth errors cleanly", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: "No passkey found for this device.",
          code: "PASSKEY_NOT_FOUND",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<LoginForm nextPath="/join/apt-4b?token=abc" />);

    expect(
      screen.getByText(/accept your group invitation/i),
    ).toBeInTheDocument();

    const passkeyBtn = screen.getByRole("button", {
      name: "Sign in with Passkey",
    });
    await user.click(passkeyBtn);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/auth/passkey/sign-in",
        expect.objectContaining({ method: "POST" }),
      );
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "No passkey found for this device.",
    );
  });

  it("renders expired invite state and passkey/SSO/Magic Link BFF onboarding on /join/[slug]", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <JoinGroupClient
        state={{
          status: "invalid",
          code: "EXPIRED",
          message:
            "This 14-day invite link has expired. Ask a group admin for a new link.",
          slug: "apt-4b",
        }}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Invitation link expired" }),
    ).toBeInTheDocument();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { ok: true } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              ok: true,
              groupId: "grp-pct",
              groupStatus: "NEEDS_RATIO_UPDATE",
              splitMode: "PERCENTAGE",
              sharePercentage: 0,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    rerender(
      <JoinGroupClient
        state={{
          status: "valid",
          token: "signed-14d-token",
          isAuthenticated: false,
          userEmail: null,
          invite: {
            groupId: "grp-pct",
            name: "Apartment 4B Shared",
            slug: "apt-4b",
            groupType: "RESIDENTIAL",
            status: "ACTIVE",
            baseCurrency: "USD",
            splitMode: "PERCENTAGE",
            activeMemberCount: 3,
            alreadyMember: false,
            projectedSharePercentage: 0,
          },
        }}
      />,
    );

    expect(
      screen.getByText(/Percentage Split \(PERCENTAGE\)/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Continue with Passkey" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Continue with Google" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Send Magic Link" }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Continue with Passkey" }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/auth/passkey/sign-in",
        expect.objectContaining({ method: "POST" }),
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/group-invites/accept",
        expect.objectContaining({ method: "POST" }),
      );
      expect(pushMock).toHaveBeenCalledWith("/split-groups?group=grp-pct");
    });
  });

  it("renders Email & Magic Link instead of Google Workspace SSO when googleConnected is false", () => {
    render(
      <SecuritySessionsCard
        initialData={{
          ...SECURITY_FIXTURE,
          sso: {
            googleConnected: false,
            email: "magic@example.com",
            providerLabel: "Google Workspace SSO",
            statusLabel: "Available",
            twoFactorEnforced: false,
          },
        }}
      />,
    );

    expect(screen.getByText("Email & Magic Link")).toBeInTheDocument();
    expect(screen.queryByText("Google Workspace SSO")).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /Signed in as magic@example.com · Email & Passkey Auth/i,
      ),
    ).toBeInTheDocument();
  });

  it("omits '2FA Enforced' when googleConnected is true and twoFactorEnforced is false", () => {
    render(
      <SecuritySessionsCard
        initialData={{
          ...SECURITY_FIXTURE,
          sso: {
            googleConnected: true,
            email: "sso@example.com",
            providerLabel: "Google Workspace SSO",
            statusLabel: "Connected",
            twoFactorEnforced: false,
          },
        }}
      />,
    );

    expect(
      screen.getByText("Connected as sso@example.com"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/2FA Enforced/i)).not.toBeInTheDocument();
  });
});

describe("404 RECORD_NOT_FOUND empty-collection contract", () => {
  it("normalizes canonical 404 RECORD_NOT_FOUND empty responses", async () => {
    const res = emptyCollectionResponse();
    expect(res.status).toBe(404);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("RECORD_NOT_FOUND");
  });
});
