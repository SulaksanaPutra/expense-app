// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let mockSearchParams = new URLSearchParams();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: mockRefresh,
  }),
  usePathname: () => "/helper",
  useSearchParams: () => mockSearchParams,
}));

const mockSendHelperChatMessage = vi.fn();

vi.mock("@/components/shell/utils/ai-helper-client", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/components/shell/utils/ai-helper-client")
    >();
  return {
    ...actual,
    sendHelperChatMessage: (...args: unknown[]) =>
      mockSendHelperChatMessage(...args),
  };
});

import { ActiveGroupProvider } from "@/components/shell/active-group-context";
import { PageSnapshotProvider } from "@/components/shell/page-snapshot-context";
import { HelperPageClient } from "@/app/(app)/helper/components/helper-page-client";

const TEST_GROUPS = [
  {
    id: "grp-1",
    status: "ACTIVE" as const,
    name: "Apartment 4B",
    slug: "apartment-4b",
    groupType: "RESIDENTIAL" as const,
    baseCurrency: "USD",
    activeSplitCount: 2,
    members: [
      { id: "u-1", fullName: "Jordan Doe", email: "jordan@example.com" },
    ],
  },
];

function renderHelperPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ActiveGroupProvider
      groups={TEST_GROUPS}
      user={{
        id: "u-1",
        fullName: "Jordan Doe",
        email: "jordan@example.com",
      }}
      initialGroupId="grp-1"
      initialCycle="2026-12"
    >
      <PageSnapshotProvider>
        <HelperPageClient />
      </PageSnapshotProvider>
      </ActiveGroupProvider>
    </QueryClientProvider>,
  );
}

describe("HelperPageClient", () => {
  beforeEach(() => {
    mockSearchParams = new URLSearchParams();
    mockRefresh.mockReset();
    mockSendHelperChatMessage.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders all 4 context options and defaults to Dashboard when no context param is provided", () => {
    renderHelperPage();

    expect(
      screen.getByRole("heading", { name: "Ask Helper" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("helper-context-option-dashboard")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("helper-context-option-expenses")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(
      screen.getByTestId("helper-context-option-split-groups"),
    ).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("helper-context-option-settings")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByTestId("helper-page-welcome")).toHaveTextContent(
      "Context set to Dashboard",
    );
    expect(
      screen.queryByRole("button", { name: "Explain this page" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Confirm a settlement" }),
    ).toBeInTheDocument();
  });

  it("pre-selects context from ?context=expenses and switches context cleanly", async () => {
    const user = userEvent.setup();
    mockSearchParams = new URLSearchParams("context=expenses");
    renderHelperPage();

    expect(screen.getByTestId("helper-context-option-expenses")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("helper-page-welcome")).toHaveTextContent(
      "Context set to Expenses",
    );
    expect(
      screen.getByRole("button", { name: "Add an expense" }),
    ).toBeInTheDocument();

    await user.click(screen.getByTestId("helper-context-option-split-groups"));

    expect(
      screen.getByTestId("helper-context-option-split-groups"),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("helper-page-welcome")).toHaveTextContent(
      "Context set to Split Groups",
    );
    expect(
      screen.getByRole("button", { name: "Create a split group" }),
    ).toBeInTheDocument();
  });

  it("sends messages using the explicitly selected context pageSnapshot", async () => {
    const user = userEvent.setup();
    mockSearchParams = new URLSearchParams("context=settings");
    mockSendHelperChatMessage.mockResolvedValue({
      ok: true,
      responseSource: "GEMINI",
      fallbackReason: null,
      data: {
        kind: "EXPLANATION",
        message: "You can add a Venmo or PayPal handle from Settings.",
      },
      nextGuidedSession: null,
      guidedPromptMeta: null,
    });

    renderHelperPage();

    const input = screen.getByRole("textbox");
    await user.type(input, "How do I add a payout handle?");
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(mockSendHelperChatMessage).toHaveBeenCalledTimes(1);
    });

    const callArg = mockSendHelperChatMessage.mock.calls[0]?.[0] as {
      request: {
        message: string;
        pageSnapshot: { pageId: string; pathname: string };
      };
    };
    expect(callArg.request.message).toBe("How do I add a payout handle?");
    expect(callArg.request.pageSnapshot.pageId).toBe("settings");
    expect(callArg.request.pageSnapshot.pathname).toBe("/settings");
    expect(
      await screen.findByText(
        "You can add a Venmo or PayPal handle from Settings.",
      ),
    ).toBeInTheDocument();
  });
});
