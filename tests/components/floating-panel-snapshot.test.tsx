// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let mockPathname = "/dashboard";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

import {
  FLOATING_PANEL_ANCHOR_CLASS,
  FloatingPanel,
} from "@/components/ui/floating-panel";
import {
  PageSnapshotProvider,
  usePageSnapshot,
  usePublishPageSnapshot,
} from "@/components/shell/page-snapshot-context";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";

function makeSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: "dashboard",
    pathname: "/dashboard",
    activeGroupId: "grp-apt4b",
    activeGroupName: "Apt 4B Roommates",
    activeGroupStatus: "ACTIVE",
    currentUserRole: "ADMIN",
    cycleSlug: "2026-11",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [
      { label: "Net Position", value: "+$120.00" },
      { label: "Total Spent", value: "$640.00" },
    ],
    activeFilterSummary: null,
    ...overrides,
  };
}

function SnapshotPublisher({
  snapshot,
}: {
  snapshot: HelperPageSnapshotRequest | null;
}) {
  usePublishPageSnapshot(snapshot);
  return <div data-testid="snapshot-publisher">published</div>;
}

function SnapshotInspector() {
  const { snapshot } = usePageSnapshot();
  return (
    <pre data-testid="snapshot-inspector">
      {snapshot ? JSON.stringify(snapshot) : "null"}
    </pre>
  );
}

describe("FloatingPanel", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders nothing when open is false", () => {
    const onClose = vi.fn();
    render(
      <FloatingPanel open={false} onClose={onClose} title="Ledger Assistant">
        <p>Panel content</p>
      </FloatingPanel>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders non-blocking dialog with title, subtitle, badge, icon, footer, and zero raw <dialog>", () => {
    const onClose = vi.fn();
    const onMinimize = vi.fn();
    const { container } = render(
      <FloatingPanel
        open
        onClose={onClose}
        onMinimize={onMinimize}
        title="Ledger Assistant"
        subtitle="Dashboard · Apt 4B"
        headerBadge={<span data-testid="panel-badge">Beta</span>}
        headerIcon={<span data-testid="panel-icon">AI</span>}
        footer={<span data-testid="panel-footer-content">Footer actions</span>}
        id="helper-panel"
        testId="helper-floating-panel"
      >
        <p>Body content</p>
      </FloatingPanel>,
    );

    const dialog = screen.getByRole("dialog", { name: "Ledger Assistant" });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "false");
    expect(dialog).toHaveAttribute("id", "helper-panel");
    expect(dialog).toHaveAttribute("data-testid", "helper-floating-panel");
    expect(container.querySelector("dialog")).toBeNull();

    expect(screen.getByText("Ledger Assistant")).toBeInTheDocument();
    expect(screen.getByText("Dashboard · Apt 4B")).toBeInTheDocument();
    expect(screen.getByTestId("panel-badge")).toHaveTextContent("Beta");
    expect(screen.getByTestId("panel-icon")).toHaveTextContent("AI");
    expect(screen.getByTestId("panel-footer-content")).toHaveTextContent(
      "Footer actions",
    );
    expect(screen.getByText("Body content")).toBeInTheDocument();
    expect(FLOATING_PANEL_ANCHOR_CLASS).toContain("fixed");
  });

  it("triggers onMinimize and onClose from header buttons and Escape key", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onMinimize = vi.fn();

    const { rerender } = render(
      <FloatingPanel
        open
        onClose={onClose}
        onMinimize={onMinimize}
        title="Helper"
      >
        <p>Content</p>
      </FloatingPanel>,
    );

    await user.click(screen.getByRole("button", { name: "Minimize panel" }));
    expect(onMinimize).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Close panel" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onMinimize).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <FloatingPanel open onClose={onClose} title="Helper">
        <p>Content</p>
      </FloatingPanel>,
    );

    expect(
      screen.queryByRole("button", { name: "Minimize panel" }),
    ).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("PageSnapshotContext", () => {
  beforeEach(() => {
    mockPathname = "/dashboard";
  });

  afterEach(() => {
    cleanup();
  });

  it("provides a safe no-op fallback when used outside PageSnapshotProvider", () => {
    render(
      <>
        <SnapshotPublisher snapshot={makeSnapshot()} />
        <SnapshotInspector />
      </>,
    );

    expect(screen.getByTestId("snapshot-inspector")).toHaveTextContent("null");
  });

  it("publishes snapshot, updates when group/cycle/KPIs change, and clears on unmount", () => {
    const initial = makeSnapshot();
    const { rerender } = render(
      <PageSnapshotProvider>
        <SnapshotPublisher snapshot={initial} />
        <SnapshotInspector />
      </PageSnapshotProvider>,
    );

    expect(
      JSON.parse(
        screen.getByTestId("snapshot-inspector").textContent ?? "null",
      ),
    ).toEqual(initial);

    const updated = makeSnapshot({
      activeGroupId: "grp-tahoe",
      activeGroupName: "Tahoe Ski Trip",
      cycleSlug: "2026-12",
      visibleKpis: [
        { label: "Net Position", value: "-$45.00" },
        { label: "Total Spent", value: "$900.00" },
      ],
    });

    rerender(
      <PageSnapshotProvider>
        <SnapshotPublisher snapshot={updated} />
        <SnapshotInspector />
      </PageSnapshotProvider>,
    );

    expect(
      JSON.parse(
        screen.getByTestId("snapshot-inspector").textContent ?? "null",
      ),
    ).toEqual(updated);

    rerender(
      <PageSnapshotProvider>
        <SnapshotInspector />
      </PageSnapshotProvider>,
    );

    expect(screen.getByTestId("snapshot-inspector")).toHaveTextContent("null");
  });

  it("deduplicates identical serialized snapshots and clears only on null transition or unmount", () => {
    const initial = makeSnapshot();
    const duplicate = makeSnapshot();
    const updated = makeSnapshot({ cycleSlug: "2026-12" });

    const seenSnapshots: Array<HelperPageSnapshotRequest | null> = [];
    function SnapshotRecorder() {
      const { snapshot } = usePageSnapshot();
      React.useEffect(() => {
        seenSnapshots.push(snapshot);
      }, [snapshot]);
      return (
        <pre data-testid="snapshot-inspector">
          {snapshot ? JSON.stringify(snapshot) : "null"}
        </pre>
      );
    }

    const { rerender } = render(
      <PageSnapshotProvider>
        <SnapshotPublisher snapshot={initial} />
        <SnapshotRecorder />
      </PageSnapshotProvider>,
    );

    expect(seenSnapshots).toEqual([null, initial]);

    // New object reference with identical serialized content must not republish
    rerender(
      <PageSnapshotProvider>
        <SnapshotPublisher snapshot={duplicate} />
        <SnapshotRecorder />
      </PageSnapshotProvider>,
    );

    expect(seenSnapshots).toEqual([null, initial]);

    // Updating snapshot must publish next snapshot directly without intermediate null clear
    rerender(
      <PageSnapshotProvider>
        <SnapshotPublisher snapshot={updated} />
        <SnapshotRecorder />
      </PageSnapshotProvider>,
    );

    expect(seenSnapshots).toEqual([null, initial, updated]);

    // Transitioning to null clears snapshot once
    rerender(
      <PageSnapshotProvider>
        <SnapshotPublisher snapshot={null} />
        <SnapshotRecorder />
      </PageSnapshotProvider>,
    );

    expect(seenSnapshots).toEqual([null, initial, updated, null]);

    // Staying null does not trigger redundant clears
    rerender(
      <PageSnapshotProvider>
        <SnapshotPublisher snapshot={null} />
        <SnapshotRecorder />
      </PageSnapshotProvider>,
    );

    expect(seenSnapshots).toEqual([null, initial, updated, null]);

    // Re-publishing after null and unmounting clears the snapshot
    rerender(
      <PageSnapshotProvider>
        <SnapshotPublisher snapshot={initial} />
        <SnapshotRecorder />
      </PageSnapshotProvider>,
    );

    expect(seenSnapshots).toEqual([null, initial, updated, null, initial]);

    rerender(
      <PageSnapshotProvider>
        {null}
        <SnapshotRecorder />
      </PageSnapshotProvider>,
    );

    expect(seenSnapshots).toEqual([
      null,
      initial,
      updated,
      null,
      initial,
      null,
    ]);
  });

  it("resets snapshot automatically when pathname transitions", () => {
    const initial = makeSnapshot({
      pageId: "dashboard",
      pathname: "/dashboard",
    });

    const { rerender } = render(
      <PageSnapshotProvider>
        <SnapshotPublisher snapshot={initial} />
        <SnapshotInspector />
      </PageSnapshotProvider>,
    );

    expect(
      JSON.parse(
        screen.getByTestId("snapshot-inspector").textContent ?? "null",
      ),
    ).toEqual(initial);

    mockPathname = "/expenses";

    rerender(
      <PageSnapshotProvider>
        <SnapshotInspector />
      </PageSnapshotProvider>,
    );

    expect(screen.getByTestId("snapshot-inspector")).toHaveTextContent("null");
  });
});
