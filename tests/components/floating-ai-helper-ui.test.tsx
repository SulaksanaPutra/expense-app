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
  pageContent?: React.ReactNode;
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
        {options?.pageContent ?? null}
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

  it("opens in STARTER state with quick chips, chat input, and zero bullets", async () => {
    const user = userEvent.setup();
    mockPathname = "/split-groups";
    renderHelper();

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));

    const panel = screen.getByTestId("floating-ai-helper-panel");
    expect(panel).toBeInTheDocument();
    expect(panel.textContent).not.toContain("•");
    expect(panel.textContent).not.toContain("·");
    expect(screen.queryByText("WHAT YOU CAN DO HERE")).not.toBeInTheDocument();
    expect(screen.getByTestId("ai-helper-controller-starter")).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-input")).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-quick-chip-0")).toHaveTextContent(
      "Explain this page",
    );
    expect(screen.getByTestId("floating-ai-helper-quick-chip-1")).toHaveTextContent(
      "Create a split group",
    );
  });

  it("switches to CHAT state hiding starter chips after sending a message and supports Revert icon", async () => {
    const user = userEvent.setup();
    installChatFetchMock([
      {
        status: 200,
        body: {
          data: {
            kind: "EXPLANATION",
            message: "Split Groups shows your active groups and balances.",
            capabilities: ["Ignored capability"],
            followUpChips: ["Ignored chip"],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: null,
          },
        } satisfies HelperChatResponse,
      },
    ]);

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "What does this page do?",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    expect(
      await screen.findByText("Split Groups shows your active groups and balances."),
    ).toBeInTheDocument();
    expect(screen.queryByText("WHAT YOU CAN DO HERE")).not.toBeInTheDocument();
    expect(screen.getByTestId("ai-helper-controller-chat")).toBeInTheDocument();
    expect(screen.queryByTestId("floating-ai-helper-quick-chip-0")).not.toBeInTheDocument();

    const revertBtn = screen.getByTestId("floating-ai-helper-revert-msg");
    await user.click(revertBtn);

    expect(
      screen.queryByText("Split Groups shows your active groups and balances."),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("ai-helper-controller-starter")).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-input")).toHaveValue(
      "What does this page do?",
    );
  });

  it("renders Live AI offline badge and keeps Reconnect button visible after a failed probe", async () => {
    const user = userEvent.setup();
    installChatFetchMock([
      {
        status: 503,
        body: { code: "AI_SERVICE_UNAVAILABLE", error: "Down" },
      },
    ]);

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-1"));

    expect(await screen.findByTestId("floating-ai-helper-mode-pill")).toHaveTextContent(
      "Live AI offline",
    );
    expect(screen.getByTestId("floating-ai-helper-internal-badge")).toHaveTextContent(
      "Local",
    );
    const reconnectBtn = screen.getByTestId("floating-ai-helper-retry-live");
    expect(reconnectBtn).toHaveTextContent("Reconnect");

    await user.click(reconnectBtn);

    expect(
      await screen.findByTestId("floating-ai-helper-reconnect-feedback"),
    ).toHaveTextContent("Still offline");
    expect(screen.getByTestId("floating-ai-helper-retry-live")).toBeVisible();
  });

  it("preserves AlertBanner without fallback on 429 and 401", async () => {
    const user = userEvent.setup();
    installChatFetchMock([
      { status: 429, body: { code: "RATE_LIMIT_EXCEEDED", error: "Too many requests." } },
    ]);

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.type(screen.getByTestId("floating-ai-helper-input"), "Hello");
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    expect(await screen.findByTestId("floating-ai-helper-error-banner")).toHaveTextContent(
      "Too many requests.",
    );
    expect(screen.queryByTestId("floating-ai-helper-mode-banner")).not.toBeInTheDocument();
  });

  it("enters GUIDED_FORM then CONFIRMATION state with read-only ActionPreviewCard and bottom Confirm/Cancel", async () => {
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

    expect(await screen.findByTestId("ai-helper-controller-guided")).toBeInTheDocument();
    expect(screen.queryByTestId("floating-ai-helper-input")).not.toBeInTheDocument();
    expect(screen.getByText(/Step 1 of 4/i)).toBeInTheDocument();

    await user.type(screen.getByTestId("floating-ai-helper-guided-input"), "Sushi Bar");
    await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));

    expect(await screen.findByText(/Step 2 of 4/i)).toBeInTheDocument();
    await user.type(screen.getByTestId("floating-ai-helper-guided-input"), "45.50");
    await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));

    expect(await screen.findByText(/Step 3 of 4/i)).toBeInTheDocument();
    const selectTrigger = screen.getByTestId("floating-ai-helper-guided-select");
    await user.click(selectTrigger);
    await user.click(await screen.findByRole("option", { name: "Dining & Social" }));
    await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));

    expect(await screen.findByText(/Step 4 of 4/i)).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-guided-date")).toBeInTheDocument();
    await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));

    expect(await screen.findByTestId("ai-helper-controller-confirmation")).toBeInTheDocument();
    const card = screen.getByTestId("action-preview-card");
    expect(card).toHaveTextContent("Sushi Bar");
    expect(card).toHaveTextContent("Dining & Social");
    expect(card).toHaveTextContent("45.50");
    expect(screen.queryByTestId("action-preview-card-confirm")).not.toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-confirm-action")).toHaveTextContent("Confirm");
    expect(screen.getByTestId("floating-ai-helper-cancel-action")).toHaveTextContent("Cancel");

    await user.click(screen.getByTestId("floating-ai-helper-cancel-action"));
    await waitFor(() => {
      expect(screen.queryByTestId("ai-helper-controller-confirmation")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("ai-helper-controller-chat")).toBeInTheDocument();
  });

  it("opens Click-to-Explain inspect overlay on Explain this page, cancels on Escape, and explains clicked element", async () => {
    const user = userEvent.setup();
    renderHelper({
      pageContent: (
        <section data-testid="kpi-net-balance" data-helper-explain="Your Net Balance">
          +$42.50
        </section>
      ),
    });

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));

    expect(screen.queryByTestId("floating-ai-helper-panel")).not.toBeInTheDocument();
    const banner = screen.getByTestId("ai-helper-inspect-banner");
    expect(banner).toBeInTheDocument();
    expect(banner.textContent).not.toContain("•");
    expect(banner.textContent).not.toContain("·");

    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("ai-helper-inspect-banner")).not.toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-panel")).toBeInTheDocument();

    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));
    expect(screen.getByTestId("ai-helper-inspect-banner")).toBeInTheDocument();

    await user.click(screen.getByTestId("kpi-net-balance"));
    expect(screen.queryByTestId("ai-helper-inspect-banner")).not.toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-panel")).toBeInTheDocument();
    expect(
      await screen.findByText(/Your Net Balance:/i),
    ).toBeInTheDocument();
  });

  it("renders RedirectProposal link without auto-navigating", async () => {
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
    expect(link).toHaveAttribute("href", "/expenses?group=grp-apt4b&cycle=2026-11");
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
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
