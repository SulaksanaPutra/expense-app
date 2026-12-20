// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery as render } from "../helpers/query-wrapper";
import { emptyCollectionResponse } from "../helpers/mock-api-response";

const pushMock = vi.fn();
const replaceMock = vi.fn();
let mockPathname = "/split-groups";
let mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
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

import { ActiveGroupProvider } from "@/components/shell/active-group-context";
import { FloatingAiHelper } from "@/components/shell/floating-ai-helper";
import {
  PageSnapshotProvider,
  usePublishPageSnapshot,
} from "@/components/shell/page-snapshot-context";
import { resetHelperLiveCooldown } from "@/components/shell/utils/ai-helper-client";
import type {
  HelperChatResponse,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import type { ShellUserResource } from "@/dto/shell";

const UUID_GROUP_ID = "11111111-1111-4111-8111-111111111111";

const TEST_GROUPS: ReturnType<typeof composeShellState>["groups"][number][] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b-roommates",
    groupType: "RESIDENTIAL",
    status: "ACTIVE",
    baseCurrency: "USD",
    currentUserRole: "ADMIN",
    activeSplitCount: 3,
  },
  {
    id: "grp-tahoe",
    name: "Tahoe Ski Trip",
    slug: "tahoe-ski-trip",
    groupType: "TRIP",
    status: "ACTIVE",
    baseCurrency: "USD",
    currentUserRole: "MEMBER",
    activeSplitCount: 1,
  },
];

const TEST_USER: ShellUserResource = {
  id: "usr-1",
  fullName: "Jordan Doe",
  email: "jordan@ledgersplit.app",
  displayCurrency: "USD",
};

const originalFetch = globalThis.fetch;
const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(
  Navigator.prototype,
  "onLine",
);

function setNavigatorOnLine(value: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => value,
  });
}

function restoreNavigatorOnLine() {
  if (originalOnLineDescriptor) {
    Object.defineProperty(Navigator.prototype, "onLine", originalOnLineDescriptor);
  }
  delete (navigator as { onLine?: boolean }).onLine;
}

function installChatFetchMock(
  responses: Array<{ status: number; body: unknown }>,
) {
  let chatIndex = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (!url.includes("/api/ai-helper/chat")) {
      return new Response(JSON.stringify({ data: { events: [] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    const next = responses[Math.min(chatIndex, responses.length - 1)];
    chatIndex += 1;
    return new Response(JSON.stringify(next.body), {
      status: next.status,
      headers: { "Content-Type": "application/json" },
    });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

function SnapshotSeed({
  snapshot,
}: {
  snapshot: HelperPageSnapshotRequest | null;
}) {
  usePublishPageSnapshot(snapshot);
  return null;
}

function renderHelper(options?: {
  initialGroupId?: string;
  initialCycle?: string;
  snapshot?: HelperPageSnapshotRequest | null;
}) {
  return render(
    <ActiveGroupProvider
      groups={TEST_GROUPS}
      user={TEST_USER}
      initialGroupId={options?.initialGroupId ?? "grp-apt4b"}
      initialCycle={options?.initialCycle ?? "2026-11"}
    >
      <PageSnapshotProvider>
        {options?.snapshot ? (
          <SnapshotSeed snapshot={options.snapshot} />
        ) : null}
        <FloatingAiHelper />
      </PageSnapshotProvider>
    </ActiveGroupProvider>,
  );
}

describe("FloatingAiHelper", () => {
  beforeEach(() => {
    mockPathname = "/split-groups";
    mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
    pushMock.mockReset();
    replaceMock.mockReset();
    resetHelperLiveCooldown();
    setNavigatorOnLine(true);
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    resetHelperLiveCooldown();
    restoreNavigatorOnLine();
    vi.restoreAllMocks();
  });

  it.each(["/dashboard", "/expenses", "/split-groups", "/settings"])(
    "renders launcher pill on operational route %s",
    (route) => {
      mockPathname = route;
      renderHelper();
      expect(
        screen.getByTestId("floating-ai-helper-launcher"),
      ).toHaveTextContent("Ask Helper");
    },
  );

  it.each(["/reports", "/reports/rep-1", "/", "/login", "/join/abc"])(
    "does not render on non-operational route %s",
    (route) => {
      mockPathname = route;
      renderHelper();
      expect(
        screen.queryByTestId("floating-ai-helper-launcher"),
      ).not.toBeInTheDocument();
    },
  );

  it("opens panel with header metadata and 2 strictly same-page quick chips on Split Groups", async () => {
    const user = userEvent.setup();
    mockPathname = "/split-groups";
    renderHelper();

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));

    expect(
      screen.getByRole("dialog", { name: "LedgerSplit Helper" }),
    ).toBeInTheDocument();
    expect(screen.getByText("LedgerSplit Helper")).toBeInTheDocument();
    expect(screen.queryByText("On: Split Groups")).not.toBeInTheDocument();
    expect(screen.getByText("Page guide & quick actions")).toBeInTheDocument();
    expect(
      screen.getByTestId("floating-ai-helper-quick-chip-0"),
    ).toHaveTextContent("Explain this page");
    expect(
      screen.getByTestId("floating-ai-helper-quick-chip-1"),
    ).toHaveTextContent("Create a split group");
  });

  it("submits prompt to /api/ai-helper/chat and renders verdict, capabilities, and follow-up chips", async () => {
    const user = userEvent.setup();
    const fetchMock = installChatFetchMock([
      {
        status: 200,
        body: {
          data: {
            kind: "EXPLANATION",
            message:
              "Split Groups shows your active groups, member balances, and simplified transfers.",
            capabilities: [
              "Create or edit a split group",
              "Adjust split ratios and invite members",
            ],
            followUpChips: [
              "Create a split group",
              "Explain simplified transfers",
            ],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: null,
          },
        } satisfies HelperChatResponse,
      },
    ]);

    const snapshot: HelperPageSnapshotRequest = {
      pageId: "split-groups",
      pathname: "/split-groups",
      activeGroupId: "grp-apt4b",
      activeGroupName: "Apt 4B Roommates",
      activeGroupStatus: "ACTIVE",
      currentUserRole: "ADMIN",
      cycleSlug: "2026-11",
      currency: "USD",
      isCycleLocked: false,
      visibleKpis: [{ label: "Active Groups", value: "2" }],
      activeFilterSummary: "View: Active · Tab: Members & Balances",
    };

    renderHelper({ snapshot });
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "What does this page do?",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    await waitFor(() => {
      const chatCalls = fetchMock.mock.calls.filter(([u]) =>
        String(u).includes("/api/ai-helper/chat"),
      );
      expect(chatCalls).toHaveLength(1);
    });

    const chatCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes("/api/ai-helper/chat"),
    );
    const [url, init] = chatCalls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/ai-helper/chat");
    expect(init.method).toBe("POST");
    const parsedBody = JSON.parse(String(init.body));
    expect(parsedBody.message).toBe("What does this page do?");
    expect(parsedBody.pageSnapshot.pageId).toBe("split-groups");
    expect(parsedBody.pageSnapshot.visibleKpis).toEqual([
      { label: "Active Groups", value: "2" },
    ]);

    expect(
      await screen.findByText(
        "Split Groups shows your active groups, member balances, and simplified transfers.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("WHAT YOU CAN DO HERE")).toBeInTheDocument();
    expect(
      screen.getByText("Create or edit a split group"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Explain simplified transfers" }),
    ).toBeInTheDocument();
  });

  it("renders explicit RedirectProposal link preserving query params without auto-navigating", async () => {
    const user = userEvent.setup();
    installChatFetchMock([
      {
        status: 200,
        body: {
          data: {
            kind: "REDIRECT_PROPOSAL",
            message: "Logging an expense happens on the Expenses page.",
            capabilities: [],
            followUpChips: [],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: {
              targetPageId: "expenses",
              targetPath: "/expenses?group=grp-apt4b&cycle=2026-11",
              label: "Go to Expenses",
              reason: "Open Expenses to add or edit group transactions.",
            },
          },
        } satisfies HelperChatResponse,
      },
    ]);

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "Add an expense for groceries",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    const link = await screen.findByTestId("floating-ai-helper-redirect-link");
    expect(link).toHaveTextContent("Go to Expenses");
    expect(link).toHaveAttribute(
      "href",
      "/expenses?group=grp-apt4b&cycle=2026-11",
    );
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("renders accessible AlertBanner on 429 without falling back, and falls back to internal helper on 503", async () => {
    const user = userEvent.setup();
    installChatFetchMock([
      {
        status: 429,
        body: {
          code: "RATE_LIMIT_EXCEEDED",
          error: "Too many helper requests right now.",
        },
      },
      {
        status: 503,
        body: {
          code: "AI_SERVICE_UNAVAILABLE",
          error: "AI helper is temporarily offline.",
        },
      },
    ]);

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));

    expect(
      await screen.findByTestId("floating-ai-helper-error-banner"),
    ).toHaveTextContent("Too many helper requests right now.");
    expect(
      screen.queryByTestId("floating-ai-helper-mode-banner"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-1"));

    expect(
      await screen.findByTestId("floating-ai-helper-mode-banner"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("floating-ai-helper-mode-pill"),
    ).toHaveTextContent("Internal helper");
    expect(
      screen.getByTestId("floating-ai-helper-internal-badge"),
    ).toHaveTextContent("Internal");
    expect(
      screen.getByTestId("floating-ai-helper-retry-live"),
    ).toHaveTextContent("Retry live AI");
    expect(
      screen.queryByTestId("floating-ai-helper-error-banner"),
    ).not.toBeInTheDocument();
  });

  it("short-circuits fetch when navigator.onLine is false and shows Offline mode + Internal badge", async () => {
    const user = userEvent.setup();
    setNavigatorOnLine(false);
    const fetchMock = installChatFetchMock([]);

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));

    expect(
      await screen.findByTestId("floating-ai-helper-mode-pill"),
    ).toHaveTextContent("Offline mode");
    expect(
      screen.getByTestId("floating-ai-helper-internal-badge"),
    ).toHaveTextContent("Internal");
    expect(
      screen.getByTestId("floating-ai-helper-assistant-msg"),
    ).toHaveTextContent(/Split Groups/i);

    const chatCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes("/api/ai-helper/chat"),
    );
    expect(chatCalls).toHaveLength(0);
  });

  it("falls back on fetch rejection and restores live mode after clicking Retry live AI", async () => {
    const user = userEvent.setup();
    let callCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.includes("/api/ai-helper/chat")) {
        return new Response(JSON.stringify({ data: { events: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      callCount += 1;
      if (callCount === 1) {
        throw new TypeError("Failed to fetch");
      }
      return new Response(
        JSON.stringify({
          data: {
            kind: "EXPLANATION",
            message: "Live AI connection restored.",
            capabilities: [],
            followUpChips: [],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: null,
          },
        } satisfies HelperChatResponse),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));

    expect(
      await screen.findByTestId("floating-ai-helper-mode-pill"),
    ).toHaveTextContent("Offline mode");
    const retryBtn = screen.getByTestId("floating-ai-helper-retry-live");
    await user.click(retryBtn);

    expect(
      await screen.findByText("Live AI connection restored."),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("floating-ai-helper-mode-banner"),
    ).not.toBeInTheDocument();
    expect(callCount).toBe(2);
  });

  it("renders error AlertBanner on 401 and does NOT fall back to internal helper", async () => {
    const user = userEvent.setup();
    installChatFetchMock([
      {
        status: 401,
        body: {
          error: "Please sign in again.",
        },
      },
    ]);

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));

    expect(
      await screen.findByTestId("floating-ai-helper-error-banner"),
    ).toHaveTextContent("Please sign in again.");
    expect(
      screen.queryByTestId("floating-ai-helper-mode-banner"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("floating-ai-helper-internal-badge"),
    ).not.toBeInTheDocument();
  });

  it("completes multi-turn guided CREATE_EXPENSE flow offline with validation re-ask and option buttons", async () => {
    const user = userEvent.setup();
    mockPathname = "/expenses";
    mockSearchParams = new URLSearchParams(`group=${UUID_GROUP_ID}&cycle=2026-11`);
    setNavigatorOnLine(false);
    installChatFetchMock([]);

    const snapshot: HelperPageSnapshotRequest = {
      pageId: "expenses",
      pathname: "/expenses",
      activeGroupId: UUID_GROUP_ID,
      activeGroupName: "Apt 4B Roommates",
      activeGroupStatus: "ACTIVE",
      currentUserRole: "ADMIN",
      cycleSlug: "2026-11",
      currency: "USD",
      isCycleLocked: false,
      visibleKpis: [],
      activeFilterSummary: null,
    };

    renderHelper({ initialGroupId: UUID_GROUP_ID, snapshot });
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "Add a shared expense",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    expect(await screen.findByText(/Step 1 of 3/i)).toBeInTheDocument();
    expect(
      screen.getByTestId("floating-ai-helper-cancel-flow"),
    ).toBeInTheDocument();

    await user.type(screen.getByTestId("floating-ai-helper-input"), "Sushi Bar");
    await user.click(screen.getByTestId("floating-ai-helper-send"));
    expect(await screen.findByText(/Step 2 of 3/i)).toBeInTheDocument();

    await user.type(screen.getByTestId("floating-ai-helper-input"), "nope");
    await user.click(screen.getByTestId("floating-ai-helper-send"));
    expect(
      await screen.findByText(/couldn't understand that input for Amount \*/i),
    ).toBeInTheDocument();

    await user.type(screen.getByTestId("floating-ai-helper-input"), "45.50");
    await user.click(screen.getByTestId("floating-ai-helper-send"));
    expect(await screen.findByText(/Step 3 of 3/i)).toBeInTheDocument();

    const options = await screen.findAllByTestId(
      "floating-ai-helper-guided-option",
    );
    const diningOption = options.find((el) =>
      el.textContent?.includes("Dining & Social"),
    );
    expect(diningOption).toBeDefined();
    await user.click(diningOption!);

    const card = await screen.findByTestId("action-preview-card");
    expect(card).toHaveTextContent("Sushi Bar");
    expect(card).toHaveTextContent("Dining & Social");
    expect(card).toHaveTextContent("45.50");
  });

  it("exits guided flow cleanly when clicking Cancel button", async () => {
    const user = userEvent.setup();
    mockPathname = "/expenses";
    mockSearchParams = new URLSearchParams(`group=${UUID_GROUP_ID}&cycle=2026-11`);
    setNavigatorOnLine(false);
    installChatFetchMock([]);

    const snapshot: HelperPageSnapshotRequest = {
      pageId: "expenses",
      pathname: "/expenses",
      activeGroupId: UUID_GROUP_ID,
      activeGroupName: "Apt 4B Roommates",
      activeGroupStatus: "ACTIVE",
      currentUserRole: "ADMIN",
      cycleSlug: "2026-11",
      currency: "USD",
      isCycleLocked: false,
      visibleKpis: [],
      activeFilterSummary: null,
    };

    renderHelper({ initialGroupId: UUID_GROUP_ID, snapshot });
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-1"));

    const cancelBtn = await screen.findByTestId(
      "floating-ai-helper-cancel-flow",
    );
    await user.click(cancelBtn);

    expect(
      await screen.findByText(/Cancelled\. What would you like to do next\?/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("floating-ai-helper-cancel-flow"),
    ).not.toBeInTheDocument();
  });

  it("resets ephemeral thread immediately when pathname, group, or cycle changes with zero storage writes", async () => {
    const user = userEvent.setup();
    const localSetSpy = vi.spyOn(Storage.prototype, "setItem");

    installChatFetchMock([
      {
        status: 200,
        body: {
          data: {
            kind: "EXPLANATION",
            message: "Initial ephemeral reply.",
            capabilities: [],
            followUpChips: [],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: null,
          },
        } satisfies HelperChatResponse,
      },
    ]);

    const { rerender } = render(
      <ActiveGroupProvider
        groups={TEST_GROUPS}
        user={TEST_USER}
        initialGroupId="grp-apt4b"
        initialCycle="2026-11"
      >
        <PageSnapshotProvider>
          <FloatingAiHelper />
        </PageSnapshotProvider>
      </ActiveGroupProvider>,
    );

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));
    expect(
      await screen.findByText("Initial ephemeral reply."),
    ).toBeInTheDocument();

    mockSearchParams = new URLSearchParams("group=grp-tahoe&cycle=2026-11");
    rerender(
      <ActiveGroupProvider
        groups={TEST_GROUPS}
        user={TEST_USER}
        initialGroupId="grp-tahoe"
        initialCycle="2026-11"
      >
        <PageSnapshotProvider>
          <FloatingAiHelper />
        </PageSnapshotProvider>
      </ActiveGroupProvider>,
    );

    expect(
      screen.queryByText("Initial ephemeral reply."),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId("floating-ai-helper-welcome"),
    ).toBeInTheDocument();

    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));
    expect(
      await screen.findByText("Initial ephemeral reply."),
    ).toBeInTheDocument();

    mockPathname = "/expenses";
    mockSearchParams = new URLSearchParams("group=grp-tahoe&cycle=2026-12");
    rerender(
      <ActiveGroupProvider
        groups={TEST_GROUPS}
        user={TEST_USER}
        initialGroupId="grp-tahoe"
        initialCycle="2026-12"
      >
        <PageSnapshotProvider>
          <FloatingAiHelper />
        </PageSnapshotProvider>
      </ActiveGroupProvider>,
    );

    expect(
      screen.queryByText("Initial ephemeral reply."),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("On: Expenses")).not.toBeInTheDocument();
    expect(
      screen.getByText(/prepare quick actions on Expenses/i),
    ).toBeInTheDocument();
    expect(localSetSpy).not.toHaveBeenCalled();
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
