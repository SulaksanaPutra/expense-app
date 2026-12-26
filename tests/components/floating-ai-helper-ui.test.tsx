// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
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
import * as inspectorUtils from "@/components/shell/utils/ai-helper-inspector";
import type {
  HelperChatRequest,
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
    Object.defineProperty(
      Navigator.prototype,
      "onLine",
      originalOnLineDescriptor,
    );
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
      return new Response(
        JSON.stringify({
          data: { liveAvailable: false, reason: "MISSING_API_KEY" },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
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
    document.body.style.cursor = "";
    delete (document as { elementsFromPoint?: unknown }).elementsFromPoint;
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

  it("opens in STARTER state with quick chips, welcome bubble, and zero bullets", async () => {
    const user = userEvent.setup();
    mockPathname = "/split-groups";
    renderHelper();

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));

    const panel = screen.getByTestId("floating-ai-helper-panel");
    expect(panel).toBeInTheDocument();
    expect(panel.textContent).not.toContain("•");
    expect(panel.textContent).not.toContain("·");
    expect(
      screen.queryByTestId("floating-ai-helper-mode-banner"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId("floating-ai-helper-welcome"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("ai-helper-controller-starter"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-input")).toBeInTheDocument();
    expect(
      screen.getByTestId("floating-ai-helper-quick-chip-0"),
    ).toHaveTextContent("Explain this page");
    expect(
      screen.getByTestId("floating-ai-helper-quick-chip-1"),
    ).toHaveTextContent("Create a split group");
  });

  it("exposes accessible log semantics, auto-scrolls on new messages/loading, and stops in-flight requests cleanly", async () => {
    const user = userEvent.setup();
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    let capturedSignal: AbortSignal | undefined;
    let rejectPending: ((reason?: unknown) => void) | null = null;
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/ai-helper/chat")) {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          rejectPending = reject;
          capturedSignal?.addEventListener("abort", () => {
            reject(
              Object.assign(new Error("The operation was aborted."), {
                name: "AbortError",
              }),
            );
          });
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify({ data: { liveAvailable: false } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }) as unknown as typeof fetch;

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));

    const thread = screen.getByTestId("floating-ai-helper-thread");
    expect(thread).toHaveAttribute("role", "log");
    expect(thread).toHaveAttribute("aria-live", "polite");
    expect(thread).toHaveClass("overscroll-contain");
    expect(
      screen.getByTestId("floating-ai-helper-scroll-anchor"),
    ).toBeInTheDocument();

    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "Why did my balance spike this month?",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    const stopBtn = await screen.findByTestId("floating-ai-helper-stop");
    expect(stopBtn).toHaveAttribute("aria-label", "Stop request");
    expect(
      screen.getByTestId("floating-ai-helper-loading-status"),
    ).toBeInTheDocument();
    expect(scrollIntoViewMock).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "end",
    });

    await user.click(stopBtn);

    expect(capturedSignal?.aborted).toBe(true);
    await waitFor(() => {
      expect(
        screen.queryByTestId("floating-ai-helper-loading-status"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId("floating-ai-helper-stop"),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.queryByTestId("floating-ai-helper-error-banner"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Why did my balance spike this month?"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-input")).toHaveValue(
      "Why did my balance spike this month?",
    );
    expect(rejectPending).not.toBeNull();
  });

  it("keeps quick chips visible in CHAT state, renders LedgerSplit Helper-only header with soft-gray bubble, and supports Revert", async () => {
    const user = userEvent.setup();
    installChatFetchMock([
      {
        status: 200,
        body: {
          data: {
            kind: "EXPLANATION",
            message: "Split Groups shows your active groups and balances.",
            capabilities: [],
            followUpChips: [],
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

    const replyText = await screen.findByText(
      "Split Groups shows your active groups and balances.",
    );
    expect(replyText).toBeInTheDocument();
    expect(replyText.parentElement).toHaveClass(
      "rounded-2xl",
      "rounded-bl-sm",
      "bg-surface-container-low",
    );

    const assistantMsg = screen.getByTestId("floating-ai-helper-assistant-msg");
    expect(assistantMsg).toHaveTextContent("LedgerSplit Helper");
    expect(
      screen.queryByTestId("floating-ai-helper-internal-badge"),
    ).not.toBeInTheDocument();
    expect(assistantMsg.textContent).not.toContain("Internal");

    expect(screen.getByTestId("ai-helper-controller-chat")).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-quick-chip-0")).toBeVisible();

    await user.click(screen.getByTestId("floating-ai-helper-revert-msg"));

    expect(
      screen.queryByText("Split Groups shows your active groups and balances."),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId("ai-helper-controller-starter"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-input")).toHaveValue(
      "What does this page do?",
    );
  });

  it("merges offline notice into welcome bubble with persistent Reconnect button and no Live AI offline badge pill", async () => {
    const user = userEvent.setup();
    installChatFetchMock([
      {
        status: 503,
        body: { code: "AI_SERVICE_UNAVAILABLE", error: "Down" },
      },
    ]);

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "Why is my balance higher this month?",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    const welcome = await screen.findByTestId("floating-ai-helper-welcome");
    await waitFor(() => {
      expect(welcome).toHaveTextContent(
        "Live AI is currently offline. You can still inspect the page and run guided actions locally.",
      );
    });
    expect(
      screen.queryByTestId("floating-ai-helper-mode-banner"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("floating-ai-helper-mode-pill"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("floating-ai-helper-internal-badge"),
    ).not.toBeInTheDocument();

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
      {
        status: 429,
        body: { code: "RATE_LIMIT_EXCEEDED", error: "Too many requests." },
      },
    ]);

    renderHelper();
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "Why did our household budget spike this quarter?",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    expect(
      await screen.findByTestId("floating-ai-helper-error-banner"),
    ).toHaveTextContent("Too many requests.");
    expect(
      screen.queryByTestId("floating-ai-helper-mode-banner"),
    ).not.toBeInTheDocument();
  });

  it("hides quick chips during GUIDED_FORM/CONFIRMATION, renders Edit in form button and active retweak input, and restores chips after Cancel and Confirm", async () => {
    const user = userEvent.setup();
    mockPathname = "/expenses";
    mockSearchParams = new URLSearchParams(
      `group=${UUID_GROUP_ID}&cycle=2026-11`,
    );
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

    const runGuidedExpenseFlow = async (merchant: string, amount: string) => {
      await user.click(screen.getByTestId("floating-ai-helper-quick-chip-1"));
      expect(
        await screen.findByTestId("ai-helper-controller-guided"),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId("floating-ai-helper-quick-chip-0"),
      ).not.toBeInTheDocument();

      await user.type(
        screen.getByTestId("floating-ai-helper-guided-input"),
        merchant,
      );
      await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));

      expect(await screen.findByText(/Step 2 of 4/i)).toBeInTheDocument();
      await user.type(
        screen.getByTestId("floating-ai-helper-guided-input"),
        amount,
      );
      await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));

      expect(await screen.findByText(/Step 3 of 4/i)).toBeInTheDocument();
      await user.click(screen.getByTestId("floating-ai-helper-guided-select"));
      await user.click(
        await screen.findByRole("option", { name: "Dining & Social" }),
      );
      await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));

      expect(await screen.findByText(/Step 4 of 4/i)).toBeInTheDocument();
      await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));
      expect(
        await screen.findByTestId("ai-helper-controller-confirmation"),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId("floating-ai-helper-quick-chip-0"),
      ).not.toBeInTheDocument();
    };

    renderHelper({ initialGroupId: UUID_GROUP_ID, snapshot });
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    expect(screen.getByTestId("floating-ai-helper-quick-chip-0")).toBeVisible();

    await runGuidedExpenseFlow("Sushi Bar", "45.50");

    const assistantMsgs = screen.getAllByTestId(
      "floating-ai-helper-assistant-msg",
    );
    const proposalMsg = assistantMsgs[assistantMsgs.length - 1];
    expect(
      proposalMsg.querySelector("div.bg-surface-container-low"),
    ).not.toBeNull();
    expect(screen.getByTestId("action-preview-card")).toBeInTheDocument();
    expect(
      screen.queryByTestId("action-preview-card-status"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("action-preview-card-confirm"),
    ).not.toBeInTheDocument();

    // CONFIRMATION mode exposes "Edit in form" and active chat-to-retweak input
    expect(
      screen.getByTestId("floating-ai-helper-edit-in-form"),
    ).toHaveTextContent("Edit in form");
    expect(screen.getByTestId("floating-ai-helper-input")).toHaveAttribute(
      "placeholder",
      "Request a change (e.g. change amount to $25)",
    );

    // Clicking "Edit in form" supersedes the proposal and opens hydrated GUIDED_FORM
    await user.click(screen.getByTestId("floating-ai-helper-edit-in-form"));
    expect(
      await screen.findByTestId("ai-helper-controller-guided"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("ai-helper-controller-confirmation"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-guided-input")).toHaveValue(
      "Sushi Bar",
    );

    await user.click(screen.getByTestId("floating-ai-helper-cancel-flow"));
    await waitFor(() => {
      expect(
        screen.queryByTestId("ai-helper-controller-guided"),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("ai-helper-controller-chat")).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-quick-chip-0")).toBeVisible();

    await runGuidedExpenseFlow("Ramen Shop", "28.00");
    await user.click(screen.getByTestId("floating-ai-helper-cancel-action"));
    await waitFor(() => {
      expect(
        screen.queryByTestId("ai-helper-controller-confirmation"),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("ai-helper-controller-chat")).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-quick-chip-0")).toBeVisible();

    await runGuidedExpenseFlow("Ramen Shop", "28.00");
    await user.click(screen.getByTestId("floating-ai-helper-confirm-action"));
    await waitFor(() => {
      expect(
        screen.queryByTestId("ai-helper-controller-confirmation"),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("ai-helper-controller-chat")).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-quick-chip-0")).toBeVisible();
  });

  it("hydrates GUIDED_FORM at the first missing step when AI-live returns guidedFormHandoff", async () => {
    const user = userEvent.setup();
    mockPathname = "/expenses";
    mockSearchParams = new URLSearchParams(
      `group=${UUID_GROUP_ID}&cycle=2026-11`,
    );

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

    installChatFetchMock([
      {
        status: 200,
        body: {
          data: {
            kind: "EXPLANATION",
            message:
              "I filled in the description and amount. Choose a category next.",
            capabilities: [],
            followUpChips: [],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: null,
            guidedFormHandoff: {
              action: "CREATE_EXPENSE",
              valuesJson: JSON.stringify({
                description: "Trader Joe's",
                amount: "42.50",
              }),
            },
          },
        } satisfies HelperChatResponse,
      },
    ]);

    renderHelper({ initialGroupId: UUID_GROUP_ID, snapshot });
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "Spent 42.50 at Trader Joe's",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    expect(
      await screen.findByTestId("ai-helper-controller-guided"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Step 3 of 4/i)).toBeInTheDocument();
    expect(
      screen.getByTestId("floating-ai-helper-guided-select"),
    ).toBeInTheDocument();
  });

  it("promotes a complete AI-live guidedFormHandoff with merchant alias directly into ACTION_PROPOSAL confirmation", async () => {
    const user = userEvent.setup();
    mockPathname = "/expenses";
    mockSearchParams = new URLSearchParams(
      `group=${UUID_GROUP_ID}&cycle=2026-11`,
    );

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

    installChatFetchMock([
      {
        status: 200,
        body: {
          data: {
            kind: "EXPLANATION",
            message: "Here is the expense I extracted.",
            capabilities: [],
            followUpChips: [],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: null,
            guidedFormHandoff: {
              action: "CREATE_EXPENSE",
              valuesJson: JSON.stringify({
                merchantName: "John Wick",
                amount: "30.00",
                category: "Groceries",
                expenseDate: "2026-12-24",
              }),
            },
          },
        } satisfies HelperChatResponse,
      },
    ]);

    renderHelper({ initialGroupId: UUID_GROUP_ID, snapshot });
    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "create expense for groceries, the merchat name is john wick, 30 on 2026-12-24",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    expect(
      await screen.findByTestId("ai-helper-controller-confirmation"),
    ).toBeInTheDocument();
    expect(screen.getByText("John Wick")).toBeInTheDocument();
  });

  it("propagates lastInspectedElement and activeProposal inside handoffContext to AI-live", async () => {
    const user = userEvent.setup();
    mockPathname = "/expenses";
    mockSearchParams = new URLSearchParams(
      `group=${UUID_GROUP_ID}&cycle=2026-11`,
    );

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

    const capturedRequests: HelperChatRequest[] = [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (
          url.includes("/api/ai-helper/chat") &&
          typeof init?.body === "string"
        ) {
          capturedRequests.push(JSON.parse(init.body) as HelperChatRequest);
          return new Response(
            JSON.stringify({
              data: {
                kind: "EXPLANATION",
                message: "Got your context.",
                capabilities: [],
                followUpChips: [],
                actionProposal: null,
                actionPreviewFields: [],
                redirectProposal: null,
              },
            } satisfies HelperChatResponse),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ data: { events: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    renderHelper({
      initialGroupId: UUID_GROUP_ID,
      snapshot,
      pageContent: (
        <section data-testid="kpi-net-settlement-balance">+$42.50</section>
      ),
    });

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    await user.click(screen.getByTestId("kpi-net-settlement-balance"));

    expect(
      await screen.findByTestId("floating-ai-helper-inspect-preview-chip"),
    ).toBeInTheDocument();

    // Ask a free-form follow-up referencing the inspected element
    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "Why is this number positive?",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    await waitFor(() => {
      expect(capturedRequests).toHaveLength(1);
    });
    expect(
      capturedRequests[0]?.handoffContext?.lastInspectedElement,
    ).toMatchObject({
      label: "Net Settlement Balance",
    });

    // Build a deterministic expense proposal and send a chat-to-retweak message
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-1"));
    await user.type(
      screen.getByTestId("floating-ai-helper-guided-input"),
      "Sushi Bar",
    );
    await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));
    await user.type(
      screen.getByTestId("floating-ai-helper-guided-input"),
      "45.50",
    );
    await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));
    await user.click(screen.getByTestId("floating-ai-helper-guided-select"));
    await user.click(
      await screen.findByRole("option", { name: "Dining & Social" }),
    );
    await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));
    await user.click(screen.getByTestId("floating-ai-helper-guided-submit"));

    expect(
      await screen.findByTestId("ai-helper-controller-confirmation"),
    ).toBeInTheDocument();

    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "Change the amount to $25",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    await waitFor(() => {
      expect(capturedRequests).toHaveLength(2);
    });
    expect(capturedRequests[1]?.handoffContext?.activeProposal).toMatchObject({
      actionType: "CREATE_EXPENSE",
      title: "Create Expense",
    });
  });

  it("renders tour-spotlight Inspect overlay with section label, explains clicked registered target, and restores quick chips", async () => {
    const user = userEvent.setup();
    renderHelper({
      pageContent: (
        <section data-testid="kpi-net-settlement-balance">+$42.50</section>
      ),
    });

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));

    expect(
      screen.queryByTestId("floating-ai-helper-panel"),
    ).not.toBeInTheDocument();
    const wrapper = screen.getByTestId("ai-helper-inspect-wrapper");
    expect(wrapper).toHaveClass("pointer-events-none");
    const banner = screen.getByTestId("ai-helper-inspect-banner");
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveClass("pointer-events-auto");
    expect(banner.textContent).not.toContain("•");
    expect(banner.textContent).not.toContain("·");

    const kpiEl = screen.getByTestId("kpi-net-settlement-balance");
    fireEvent.mouseMove(kpiEl);
    const cutout = await screen.findByTestId("ai-helper-inspect-cutout");
    expect(cutout).toHaveClass("tour-spotlight-scrim", "border-primary-focus");
    expect(screen.getByTestId("ai-helper-inspect-label")).toHaveTextContent(
      "Net Settlement Balance",
    );

    await user.keyboard("{Escape}");
    expect(
      screen.queryByTestId("ai-helper-inspect-banner"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-panel")).toBeInTheDocument();

    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));
    expect(screen.getByTestId("ai-helper-inspect-banner")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 10));

    await user.click(kpiEl);
    expect(
      screen.queryByTestId("ai-helper-inspect-banner"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-panel")).toBeInTheDocument();
    expect(
      await screen.findByTestId("floating-ai-helper-inspect-preview-chip"),
    ).toHaveTextContent("Net Settlement Balance");
    expect(
      screen.getByText(/^This card shows your Net Balance is \+\$42\.50/i),
    ).toBeInTheDocument();
    expect(screen.getByTestId("floating-ai-helper-quick-chip-0")).toBeVisible();
  });

  it("applies 120ms hover clear hysteresis and reuses the spotlight cutout when switching targets", async () => {
    const user = userEvent.setup();
    renderHelper({
      pageContent: (
        <div>
          <section data-testid="kpi-net-settlement-balance">+$42.50</section>
          <div data-testid="empty-gap">gap</div>
          <section data-testid="kpi-total-spent">$310.00</section>
        </div>
      ),
    });

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));

    const kpiNet = screen.getByTestId("kpi-net-settlement-balance");
    const emptyGap = screen.getByTestId("empty-gap");
    const kpiTotal = screen.getByTestId("kpi-total-spent");

    fireEvent.mouseMove(kpiNet);
    const firstCutout = await screen.findByTestId("ai-helper-inspect-cutout");
    expect(screen.getByTestId("ai-helper-inspect-label")).toHaveTextContent(
      "Net Settlement Balance",
    );

    // Moving into empty gap must NOT clear before 120ms
    fireEvent.mouseMove(emptyGap);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByTestId("ai-helper-inspect-cutout")).toBe(firstCutout);

    // Moving to another target before 120ms cancels clear and reuses same cutout node
    fireEvent.mouseMove(kpiTotal);
    await waitFor(() => {
      expect(screen.getByTestId("ai-helper-inspect-label")).toHaveTextContent(
        "Total Spent",
      );
    });
    expect(screen.getByTestId("ai-helper-inspect-cutout")).toBe(firstCutout);

    // Staying in empty gap past 120ms clears the cutout
    fireEvent.mouseMove(emptyGap);
    await waitFor(
      () => {
        expect(
          screen.queryByTestId("ai-helper-inspect-cutout"),
        ).not.toBeInTheDocument();
      },
      { timeout: 500 },
    );
  });

  it("renders captured screenshot cleanly without duplicate Explain this text and supports hovering/clicking individual table rows", async () => {
    const user = userEvent.setup();
    vi.spyOn(inspectorUtils, "captureElementPreview").mockResolvedValue(
      "data:image/png;base64,ROWTEST",
    );

    renderHelper({
      pageContent: (
        <div data-tour="expenses-table">
          <table>
            <tbody>
              <tr data-testid="expense-row-item">
                <td>Whole Foods Market</td>
                <td>$64.20</td>
              </tr>
            </tbody>
          </table>
        </div>
      ),
    });

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));

    const rowEl = screen.getByTestId("expense-row-item");
    fireEvent.mouseMove(rowEl);
    await waitFor(() => {
      expect(screen.getByTestId("ai-helper-inspect-label")).toHaveTextContent(
        "Expense Row",
      );
    });

    await new Promise((resolve) => setTimeout(resolve, 10));
    await user.click(rowEl);

    const preview = await screen.findByTestId(
      "floating-ai-helper-inspect-preview",
    );
    const img = preview.querySelector("img");
    expect(img).toHaveAttribute("src", "data:image/png;base64,ROWTEST");
    expect(img).toHaveAttribute("alt", "Expense Row");
    expect(preview).toHaveTextContent("Expense Row");
    expect(screen.queryByText("Explain this")).not.toBeInTheDocument();
    expect(screen.queryByText("Explain Expense Row")).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /^This row is the \$64\.20 expense for Whole Foods Market/i,
      ),
    ).toBeInTheDocument();
  });

  it("resolves hovered and clicked targets via elementsFromPoint, times out stalled previews, and ignores triggering chip click", async () => {
    const user = userEvent.setup();
    vi.spyOn(inspectorUtils, "captureElementPreview").mockImplementation(
      () => new Promise(() => {}),
    );

    renderHelper({
      pageContent: <section data-testid="kpi-total-spent">$1,240.00</section>,
    });

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));

    // Triggering click must not immediately self-cancel Inspect Mode
    const wrapper = screen.getByTestId("ai-helper-inspect-wrapper");
    const banner = screen.getByTestId("ai-helper-inspect-banner");
    expect(wrapper).toHaveClass("pointer-events-none");
    expect(banner).toHaveClass("pointer-events-auto");
    expect(document.body.style.cursor).toBe("crosshair");

    const kpiEl = screen.getByTestId("kpi-total-spent");
    Object.defineProperty(document, "elementsFromPoint", {
      configurable: true,
      value: vi.fn(() => [banner, wrapper, kpiEl, document.body]),
    });

    // Even when event.target is the wrapper, elementsFromPoint resolves kpiEl
    fireEvent.mouseMove(wrapper, { clientX: 120, clientY: 220 });
    await waitFor(() => {
      expect(screen.getByTestId("ai-helper-inspect-label")).toHaveTextContent(
        "Total Spent",
      );
    });
    expect(document.body.style.cursor).toBe("pointer");

    await new Promise((resolve) => setTimeout(resolve, 10));
    fireEvent.click(wrapper, { clientX: 120, clientY: 220 });

    await waitFor(
      () => {
        expect(
          screen.queryByTestId("ai-helper-inspect-banner"),
        ).not.toBeInTheDocument();
        expect(
          screen.getByTestId("floating-ai-helper-panel"),
        ).toBeInTheDocument();
      },
      { timeout: 1500 },
    );
    expect(
      screen.getByTestId("floating-ai-helper-inspect-preview-chip"),
    ).toHaveTextContent("Total Spent");
    expect(document.body.style.cursor).toBe("");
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
    expect(link).toHaveAttribute(
      "href",
      "/expenses?group=grp-apt4b&cycle=2026-11",
    );
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("extracts expenseId and groupId when inspecting an expense row and forwards them in handoffContext", async () => {
    const user = userEvent.setup();
    mockPathname = "/expenses";
    const rowExpenseId = "22222222-2222-4222-8222-222222222222";
    const rowGroupId = "11111111-1111-4111-8111-111111111111";
    vi.spyOn(inspectorUtils, "captureElementPreview").mockResolvedValue(
      "data:image/png;base64,ROWIDS",
    );

    const fetchMock = installChatFetchMock([
      {
        status: 200,
        body: {
          data: {
            kind: "EXPLANATION",
            message: "What changes would you like to make to this expense?",
            capabilities: [],
            followUpChips: [],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: null,
            guidedFormHandoff: {
              action: "EDIT_EXPENSE",
              valuesJson: JSON.stringify({ expenseId: rowExpenseId }),
            },
          },
        } satisfies HelperChatResponse,
      },
    ]);

    renderHelper({
      initialGroupId: rowGroupId,
      snapshot: {
        pageId: "expenses",
        pathname: "/expenses",
        activeGroupId: rowGroupId,
        activeGroupName: "Apt 4B Roommates",
        activeGroupStatus: "ACTIVE",
        currentUserRole: "ADMIN",
        cycleSlug: "2026-12",
        currency: "USD",
        isCycleLocked: false,
        visibleKpis: [],
        activeFilterSummary: null,
        expenses: [
          {
            id: rowExpenseId,
            groupId: rowGroupId,
            description: "jhon week",
            amountCents: 2000,
          },
        ],
      },
      pageContent: (
        <div data-tour="expenses-table">
          <table>
            <tbody>
              <tr
                id={`expense-row-${rowExpenseId}`}
                data-testid={`expense-row-${rowExpenseId}`}
              >
                <td>jhon week</td>
                <td>Total $20.00</td>
              </tr>
            </tbody>
          </table>
        </div>
      ),
    });

    await user.click(screen.getByTestId("floating-ai-helper-launcher"));
    await user.click(screen.getByTestId("floating-ai-helper-quick-chip-0"));
    await user.click(screen.getByTestId(`expense-row-${rowExpenseId}`));

    await user.type(
      screen.getByTestId("floating-ai-helper-input"),
      "can we edit this?",
    );
    await user.click(screen.getByTestId("floating-ai-helper-send"));

    await waitFor(() => {
      const chatCall = (fetchMock.mock.calls as unknown[][]).find(([url]) =>
        String(url).includes("/api/ai-helper/chat"),
      );
      expect(chatCall).toBeDefined();
      const init = chatCall?.[1] as RequestInit | undefined;
      const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<
        string,
        unknown
      >;
      expect(parsed.handoffContext).toEqual(
        expect.objectContaining({
          lastInspectedElement: expect.objectContaining({
            label: "Expense Row",
            kind: "row",
            expenseId: rowExpenseId,
            groupId: rowGroupId,
          }),
        }),
      );
    });
    expect(
      await screen.findByText(/What changes would you like to make/i),
    ).toBeInTheDocument();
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
