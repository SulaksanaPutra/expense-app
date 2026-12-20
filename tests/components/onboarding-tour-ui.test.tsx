// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let mockPathname = "/";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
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

import { Dialog } from "@/components/ui/dialog";
import {
  MODAL_GUIDES,
  PAGE_TOURS,
  getRouteTourScope,
} from "@/components/shared/utils/tour-steps";
import {
  ModalGuideReplayButton,
  ModalInlineGuide,
  ModalSpotlightOverlay,
} from "@/components/shared/modal-inline-guide";
import {
  OnboardingProvider,
  useOnboarding,
} from "@/components/shared/onboarding-context";
import { TourSpotlightOverlay } from "@/components/shared/tour-spotlight-overlay";

function mockElementRect(
  el: HTMLElement,
  rect: Partial<DOMRect> & { width: number; height: number },
) {
  const fullRect: DOMRect = {
    x: rect.left ?? 100,
    y: rect.top ?? 100,
    top: rect.top ?? 100,
    left: rect.left ?? 100,
    bottom: (rect.top ?? 100) + rect.height,
    right: (rect.left ?? 100) + rect.width,
    width: rect.width,
    height: rect.height,
    toJSON: () => ({}),
  };
  el.getBoundingClientRect = () => fullRect;
}

function ContextProbe({
  checkScope = "dashboard",
}: {
  checkScope?: keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES;
}) {
  const ctx = useOnboarding();
  return (
    <div>
      <span data-testid="probe-open">{String(ctx.isTourOpen)}</span>
      <span data-testid="probe-scope">{String(ctx.activeScope)}</span>
      <span data-testid="probe-step">{ctx.activeStepIndex}</span>
      <span data-testid="probe-seen">
        {String(ctx.hasSeenScope(checkScope))}
      </span>
      <span data-testid="probe-hydrated">{String(ctx.hydrated)}</span>
      <button type="button" onClick={() => ctx.startTour()}>
        probe-start-default
      </button>
      <button type="button" onClick={() => ctx.startTour("expenses")}>
        probe-start-expenses
      </button>
      <button type="button" onClick={() => ctx.closeTour(false)}>
        probe-close-unseen
      </button>
      <button type="button" onClick={() => ctx.closeTour(true)}>
        probe-close-seen
      </button>
      <button type="button" onClick={() => ctx.nextStep()}>
        probe-next
      </button>
      <button type="button" onClick={() => ctx.prevStep()}>
        probe-prev
      </button>
      <button type="button" onClick={() => ctx.goToStep(2)}>
        probe-goto-2
      </button>
      <button type="button" onClick={() => ctx.markScopeSeen(checkScope)}>
        probe-mark-seen
      </button>
      <button type="button" onClick={() => ctx.resetScope(checkScope)}>
        probe-reset-scope
      </button>
    </div>
  );
}

describe("Contextual Onboarding & Product Tour Module", () => {
  beforeEach(() => {
    mockPathname = "/";
    window.localStorage.clear();
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1440,
    });
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: 900,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe("PAGE_TOURS, MODAL_GUIDES & getRouteTourScope", () => {
    it("defines 3 contextual steps for each of the 5 page scopes including split-rules", () => {
      expect(Object.keys(PAGE_TOURS).sort()).toEqual([
        "dashboard",
        "expenses",
        "report-viewer",
        "reports",
        "settings",
        "split-groups",
        "split-rules",
      ]);

      expect(PAGE_TOURS.dashboard.map((s) => s.target)).toEqual([
        '[data-tour="dashboard-kpis"]',
        '[data-tour="category-breakdown"]',
        '[data-tour="peer-balances"]',
      ]);
      expect(PAGE_TOURS.expenses.map((s) => s.target)).toEqual([
        '[data-tour="expenses-kpis"]',
        '[data-tour="expenses-filters"]',
        '[data-tour="expenses-table"]',
      ]);
      expect(PAGE_TOURS["split-groups"].map((s) => s.target)).toEqual([
        '[data-tour="split-groups-grid"]',
        '[data-tour="split-groups-spotlight"]',
        '[data-tour="split-groups-rules-tab"]',
      ]);
      expect(PAGE_TOURS["split-rules"].map((s) => s.target)).toEqual([
        '[data-tour="split-rules-method"]',
        '[data-tour="split-rules-cycle"]',
        '[data-tour="split-rules-invite"]',
      ]);
      expect(PAGE_TOURS["split-rules"].map((s) => s.title)).toEqual([
        "Default Split & Allocation",
        "Currency & Cycle Reset",
        "Invite Links & Member Access",
      ]);
      expect(PAGE_TOURS.reports.map((s) => s.target)).toEqual([
        '[data-tour="reports-actions"]',
        '[data-tour="reports-toolbar"]',
        '[data-tour="reports-templates-grid"]',
      ]);
      expect(PAGE_TOURS["report-viewer"].map((s) => s.target)).toEqual([
        '[data-tour="report-viewer-actions"]',
        '[data-tour="report-viewer-filters"]',
        '[data-tour="report-viewer-table"]',
      ]);
      expect(PAGE_TOURS.settings.map((s) => s.target)).toEqual([
        '[data-tour="settings-currency-cap"]',
        '[data-tour="settings-handles"]',
        '[data-tour="settings-notifications"]',
      ]);
    });

    it("defines 3 inline guide steps for add-expense and create-group modals", () => {
      expect(MODAL_GUIDES["add-expense"].map((s) => s.sectionId)).toEqual([
        "basics",
        "split-method",
        "allocation",
      ]);
      expect(MODAL_GUIDES["create-group"].map((s) => s.sectionId)).toEqual([
        "basics",
        "rules",
        "members",
      ]);
    });

    it("maps route pathnames accurately via getRouteTourScope", () => {
      expect(getRouteTourScope("/")).toBe("dashboard");
      expect(getRouteTourScope("/dashboard")).toBe("dashboard");
      expect(getRouteTourScope("/expenses")).toBe("expenses");
      expect(getRouteTourScope("/split-groups")).toBe("split-groups");
      expect(getRouteTourScope("/reports")).toBe("reports");
      expect(getRouteTourScope("/reports/tpl-1")).toBe("report-viewer");
      expect(getRouteTourScope("/settings")).toBe("settings");
      expect(getRouteTourScope("/login")).toBeNull();
      expect(getRouteTourScope("/join/abc-123")).toBeNull();
    });
  });

  describe("OnboardingContext & v2 localStorage persistence", () => {
    it("hydrates from user-scoped v2 localStorage key", () => {
      window.localStorage.setItem(
        "ledgersplit:onboarding:v2:user-42",
        JSON.stringify({
          seenScopes: { dashboard: true, "add-expense": true },
        }),
      );

      render(
        <OnboardingProvider userId="user-42">
          <ContextProbe checkScope="dashboard" />
        </OnboardingProvider>,
      );

      expect(screen.getByTestId("probe-hydrated")).toHaveTextContent("true");
      expect(screen.getByTestId("probe-seen")).toHaveTextContent("true");
      expect(screen.getByTestId("probe-open")).toHaveTextContent("false");
    });

    it("persists seenScopes under guest key and supports markScopeSeen / resetScope", async () => {
      const user = userEvent.setup();
      render(
        <OnboardingProvider>
          <ContextProbe checkScope="expenses" />
        </OnboardingProvider>,
      );

      await user.click(screen.getByText("probe-start-expenses"));
      expect(screen.getByTestId("probe-open")).toHaveTextContent("true");
      expect(screen.getByTestId("probe-scope")).toHaveTextContent("expenses");
      expect(screen.getByTestId("probe-step")).toHaveTextContent("0");

      await user.click(screen.getByText("probe-next"));
      expect(screen.getByTestId("probe-step")).toHaveTextContent("1");

      await user.click(screen.getByText("probe-prev"));
      expect(screen.getByTestId("probe-step")).toHaveTextContent("0");

      await user.click(screen.getByText("probe-goto-2"));
      expect(screen.getByTestId("probe-step")).toHaveTextContent("2");

      await user.click(screen.getByText("probe-close-seen"));
      expect(screen.getByTestId("probe-open")).toHaveTextContent("false");
      expect(screen.getByTestId("probe-seen")).toHaveTextContent("true");

      const stored = JSON.parse(
        window.localStorage.getItem("ledgersplit:onboarding:v2:guest") || "{}",
      );
      expect(stored).toEqual({ seenScopes: { expenses: true } });

      await user.click(screen.getByText("probe-reset-scope"));
      expect(screen.getByTestId("probe-seen")).toHaveTextContent("false");
    });

    it("provides safe no-op fallback when useOnboarding is called outside OnboardingProvider", () => {
      render(<ContextProbe checkScope="dashboard" />);
      expect(screen.getByTestId("probe-hydrated")).toHaveTextContent("false");
      expect(screen.getByTestId("probe-open")).toHaveTextContent("false");
      expect(screen.getByTestId("probe-seen")).toHaveTextContent("false");
    });
  });

  describe("TourSpotlightOverlay (per-page auto-trigger, replay, & calm close)", () => {
    function renderTourHarness({
      pathname = "/",
      mountedTargets = [
        "dashboard-kpis",
        "category-breakdown",
        "peer-balances",
      ],
      zeroSizeTargets = [] as string[],
      targetRects = {} as Record<
        string,
        Partial<DOMRect> & { width: number; height: number }
      >,
      checkScope = "dashboard" as keyof typeof PAGE_TOURS,
      includeMobileNav = false,
      viewportHeight = 812,
      onAddExpense = vi.fn(),
      onMarkSettled = vi.fn(),
    }: {
      pathname?: string;
      mountedTargets?: string[];
      zeroSizeTargets?: string[];
      targetRects?: Record<
        string,
        Partial<DOMRect> & { width: number; height: number }
      >;
      checkScope?: keyof typeof PAGE_TOURS;
      includeMobileNav?: boolean;
      viewportHeight?: number;
      onAddExpense?: () => void;
      onMarkSettled?: () => void;
    } = {}) {
      mockPathname = pathname;
      return render(
        <OnboardingProvider userId="usr-1">
          <ContextProbe checkScope={checkScope} />
          <div>
            <button type="button" onClick={onAddExpense}>
              + Add Expense
            </button>
            <button type="button" onClick={onMarkSettled}>
              Mark Settled
            </button>
            {mountedTargets.map((attr, idx) => (
              <div
                key={attr}
                data-tour={attr}
                ref={(el) => {
                  if (!el) return;
                  if (zeroSizeTargets.includes(attr)) {
                    mockElementRect(el, {
                      top: 0,
                      left: 0,
                      width: 0,
                      height: 0,
                    });
                  } else if (targetRects[attr]) {
                    mockElementRect(el, targetRects[attr]);
                  } else {
                    mockElementRect(el, {
                      top: 120 + idx * 60,
                      left: 240,
                      width: 220,
                      height: 48,
                    });
                  }
                }}
              >
                {attr}
              </div>
            ))}
          </div>
          {includeMobileNav && (
            <nav
              aria-label="Mobile primary navigation"
              ref={(el) => {
                if (el) {
                  mockElementRect(el, {
                    top: viewportHeight - 64,
                    left: 0,
                    width: 375,
                    height: 64,
                  });
                }
              }}
            >
              <button
                id="mobile-bottom-nav-add-expense-button"
                type="button"
                aria-label="Add Expense"
                ref={(el) => {
                  if (el) {
                    mockElementRect(el, {
                      top: viewportHeight - 84,
                      left: 165,
                      width: 44,
                      height: 44,
                    });
                  }
                }}
              >
                +
              </button>
            </nav>
          )}
          <TourSpotlightOverlay />
        </OnboardingProvider>,
      );
    }

    it("auto-triggers after 350ms on first visit when a visible target exists", () => {
      vi.useFakeTimers();
      renderTourHarness({ pathname: "/dashboard" });

      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(350);
      });
      act(() => {
        vi.advanceTimersByTime(250);
      });

      expect(screen.getByTestId("tour-spotlight-overlay")).toBeInTheDocument();
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "Your Live Balance Snapshot",
      );
      expect(screen.getByTestId("tour-spotlight-cutout")).toBeInTheDocument();
    });

    it("does NOT auto-trigger when targets are 0x0 (jsdom default) or already seen", () => {
      vi.useFakeTimers();
      renderTourHarness({
        pathname: "/dashboard",
        mountedTargets: ["dashboard-kpis"],
        zeroSizeTargets: ["dashboard-kpis"],
      });

      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();

      cleanup();

      window.localStorage.setItem(
        "ledgersplit:onboarding:v2:usr-1",
        JSON.stringify({ seenScopes: { dashboard: true } }),
      );
      renderTourHarness({ pathname: "/dashboard" });

      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();
    });

    it("supports manual replay via startTour() even after scope is marked seen", async () => {
      window.localStorage.setItem(
        "ledgersplit:onboarding:v2:usr-1",
        JSON.stringify({ seenScopes: { dashboard: true } }),
      );
      const user = userEvent.setup();
      renderTourHarness({ pathname: "/dashboard", checkScope: "dashboard" });

      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();

      await user.click(screen.getByText("probe-start-default"));
      expect(screen.getByTestId("tour-spotlight-overlay")).toBeInTheDocument();
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "Your Live Balance Snapshot",
      );
    });

    it("steps forward & backward skipping unmounted/zero-size targets, and supports keyboard navigation", async () => {
      window.localStorage.setItem(
        "ledgersplit:onboarding:v2:usr-1",
        JSON.stringify({ seenScopes: { dashboard: true } }),
      );
      const user = userEvent.setup();
      renderTourHarness({
        pathname: "/dashboard",
        mountedTargets: [
          "dashboard-kpis",
          "category-breakdown",
          "peer-balances",
        ],
        zeroSizeTargets: ["category-breakdown"],
      });

      await user.click(screen.getByText("probe-start-default"));
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "Your Live Balance Snapshot",
      );

      // Skips zero-size category-breakdown -> peer-balances
      await user.click(screen.getByRole("button", { name: /^Next$/i }));
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "Simplified Peer Balances",
      );

      fireEvent.keyDown(window, { key: "ArrowLeft" });
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "Your Live Balance Snapshot",
      );

      fireEvent.keyDown(window, { key: "ArrowRight" });
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "Simplified Peer Balances",
      );

      fireEvent.keyDown(window, { key: "Escape" });
      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("probe-seen")).toHaveTextContent("true");
    });

    it("clamps desktop (1280x800) popover within horizontal viewport bounds when target is near the right edge", async () => {
      window.localStorage.setItem(
        "ledgersplit:onboarding:v2:usr-1",
        JSON.stringify({ seenScopes: { dashboard: true } }),
      );
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 1280,
      });
      Object.defineProperty(window, "innerHeight", {
        writable: true,
        configurable: true,
        value: 800,
      });

      const user = userEvent.setup();
      renderTourHarness({
        pathname: "/dashboard",
        mountedTargets: [
          "dashboard-kpis",
          "category-breakdown",
          "peer-balances",
        ],
        targetRects: {
          "dashboard-kpis": { top: 140, left: 1080, width: 180, height: 90 },
        },
      });

      await user.click(screen.getByText("probe-start-default"));
      const card = screen.getByTestId("tour-tooltip-card");
      await waitFor(() => {
        expect(card).toHaveAttribute("data-placement", "anchored");
      });

      const left = Number.parseFloat(card.style.left);
      const maxWidth = Number.parseFloat(card.style.maxWidth);
      expect(left).toBeGreaterThanOrEqual(16);
      expect(left + 368).toBeLessThanOrEqual(1280 - 16);
      expect(maxWidth).toBe(1280 - 32);
      expect(
        screen.getByRole("button", { name: "Close product tour" }),
      ).toBeVisible();
      expect(screen.getByRole("button", { name: /^Skip$/i })).toBeVisible();
      expect(screen.getByRole("button", { name: /^Next$/i })).toBeVisible();
    });

    it("docks tooltip above mobile bottom nav and Add Expense FAB on 375x812 and 390x844 viewports", async () => {
      for (const vp of [
        { width: 375, height: 812 },
        { width: 390, height: 844 },
      ]) {
        window.localStorage.setItem(
          "ledgersplit:onboarding:v2:usr-1",
          JSON.stringify({ seenScopes: { expenses: true } }),
        );
        Object.defineProperty(window, "innerWidth", {
          writable: true,
          configurable: true,
          value: vp.width,
        });
        Object.defineProperty(window, "innerHeight", {
          writable: true,
          configurable: true,
          value: vp.height,
        });

        const user = userEvent.setup();
        renderTourHarness({
          pathname: "/expenses",
          mountedTargets: [
            "expenses-kpis",
            "expenses-filters",
            "expenses-table",
          ],
          checkScope: "expenses",
          includeMobileNav: true,
          viewportHeight: vp.height,
        });

        await user.click(screen.getByText("probe-start-expenses"));
        const card = screen.getByTestId("tour-tooltip-card");
        await waitFor(() => {
          expect(card).toHaveAttribute("data-placement", "mobile-dock");
        });
        expect(card.className).toContain("inset-x-3");
        expect(card.className).not.toContain("bottom-4");

        const bottomOffset = Number.parseFloat(card.style.bottom);
        // FAB top is vh - 84 (minus 4px ring = vh - 88); card bottom <= vh - 104 leaves >= 16px gap
        expect(bottomOffset).toBeGreaterThanOrEqual(104);
        const cardBottomY = vp.height - bottomOffset;
        const fabTopWithRingY = vp.height - 88;
        expect(cardBottomY).toBeLessThanOrEqual(fabTopWithRingY - 16);

        cleanup();
      }
    });

    it("displays Next on step 1/3 and 2/3, and Done only on the final step on both desktop and mobile", async () => {
      for (const vp of [
        { width: 1280, height: 800 },
        { width: 375, height: 812 },
      ]) {
        window.localStorage.setItem(
          "ledgersplit:onboarding:v2:usr-1",
          JSON.stringify({ seenScopes: { dashboard: true } }),
        );
        Object.defineProperty(window, "innerWidth", {
          writable: true,
          configurable: true,
          value: vp.width,
        });
        Object.defineProperty(window, "innerHeight", {
          writable: true,
          configurable: true,
          value: vp.height,
        });

        const user = userEvent.setup();
        renderTourHarness({
          pathname: "/dashboard",
          mountedTargets: [
            "dashboard-kpis",
            "category-breakdown",
            "peer-balances",
          ],
        });

        await user.click(screen.getByText("probe-start-default"));
        const dialog = screen.getByRole("dialog");
        expect(dialog).toHaveTextContent("1 / 3");
        expect(
          screen.getByRole("button", { name: /^Next$/i }),
        ).toBeInTheDocument();
        expect(
          screen.queryByRole("button", { name: /^Done$/i }),
        ).not.toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: /^Next$/i }));
        expect(dialog).toHaveTextContent("2 / 3");
        expect(
          screen.getByRole("button", { name: /^Next$/i }),
        ).toBeInTheDocument();
        expect(
          screen.queryByRole("button", { name: /^Done$/i }),
        ).not.toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: /^Next$/i }));
        expect(dialog).toHaveTextContent("3 / 3");
        expect(
          screen.getByRole("button", { name: /^Done$/i }),
        ).toBeInTheDocument();
        expect(
          screen.queryByRole("button", { name: /^Next$/i }),
        ).not.toBeInTheDocument();

        cleanup();
      }
    });

    it("keeps step counter and eyebrow aligned with available steps when fewer targets are visible on mobile", async () => {
      window.localStorage.setItem(
        "ledgersplit:onboarding:v2:usr-1",
        JSON.stringify({ seenScopes: { dashboard: true } }),
      );
      Object.defineProperty(window, "innerWidth", {
        writable: true,
        configurable: true,
        value: 375,
      });
      Object.defineProperty(window, "innerHeight", {
        writable: true,
        configurable: true,
        value: 812,
      });

      const user = userEvent.setup();
      renderTourHarness({
        pathname: "/dashboard",
        mountedTargets: ["dashboard-kpis"],
      });

      await user.click(screen.getByText("probe-start-default"));
      const dialog = screen.getByRole("dialog");
      expect(dialog).toHaveTextContent("DASHBOARD · 1 OF 1");
      expect(dialog).not.toHaveTextContent("1 OF 3");
      expect(dialog).toHaveTextContent("1 / 1");
      expect(dialog).not.toHaveTextContent("1 / 3");
      expect(
        screen.getByRole("button", { name: /^Done$/i }),
      ).toBeInTheDocument();

      cleanup();

      renderTourHarness({
        pathname: "/dashboard",
        mountedTargets: ["dashboard-kpis", "peer-balances"],
      });

      await user.click(screen.getByText("probe-start-default"));
      const twoStepDialog = screen.getByRole("dialog");
      expect(twoStepDialog).toHaveTextContent("DASHBOARD · 1 OF 2");
      expect(twoStepDialog).not.toHaveTextContent("1 OF 3");
      expect(twoStepDialog).toHaveTextContent("1 / 2");

      await user.click(screen.getByRole("button", { name: /^Next$/i }));
      expect(twoStepDialog).toHaveTextContent("DASHBOARD · 2 OF 2");
      expect(twoStepDialog).not.toHaveTextContent("3 OF 3");
      expect(twoStepDialog).toHaveTextContent("2 / 2");
      expect(
        screen.getByRole("button", { name: /^Done$/i }),
      ).toBeInTheDocument();
    });

    it("dismisses cleanly via Close (×), Skip, and Escape and restores clicks to Add Expense and Mark Settled", async () => {
      const user = userEvent.setup();
      const onAddExpense = vi.fn();
      const onMarkSettled = vi.fn();

      // 1. Dismiss via Close (×)
      renderTourHarness({
        pathname: "/dashboard",
        onAddExpense,
        onMarkSettled,
      });
      await user.click(screen.getByText("probe-start-default"));
      expect(screen.getByTestId("tour-spotlight-overlay")).toBeInTheDocument();

      await user.click(
        screen.getByRole("button", { name: "Close product tour" }),
      );
      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "+ Add Expense" }));
      await user.click(screen.getByRole("button", { name: "Mark Settled" }));
      expect(onAddExpense).toHaveBeenCalledTimes(1);
      expect(onMarkSettled).toHaveBeenCalledTimes(1);

      // 2. Dismiss via Skip
      await user.click(screen.getByText("probe-start-default"));
      expect(screen.getByTestId("tour-spotlight-overlay")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /^Skip$/i }));
      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();

      // 3. Dismiss via Escape
      await user.click(screen.getByText("probe-start-default"));
      expect(screen.getByTestId("tour-spotlight-overlay")).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "+ Add Expense" }));
      expect(onAddExpense).toHaveBeenCalledTimes(2);
    });

    it("closes calmly on Done with zero confetti and marks scope seen", async () => {
      window.localStorage.setItem(
        "ledgersplit:onboarding:v2:usr-1",
        JSON.stringify({ seenScopes: { settings: true } }),
      );
      const user = userEvent.setup();
      renderTourHarness({
        pathname: "/settings",
        mountedTargets: ["settings-currency-cap"],
        checkScope: "settings",
      });

      await user.click(screen.getByText("probe-start-default"));
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "Display Currency & Share Cap",
      );

      await user.click(screen.getByRole("button", { name: /^Done$/i }));
      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId("tour-confetti-celebration"),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("probe-seen")).toHaveTextContent("true");
    });

    it("does not re-trigger after Skip even when localStorage.setItem throws", () => {
      vi.useFakeTimers();
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });

      renderTourHarness({ pathname: "/dashboard" });

      act(() => {
        vi.advanceTimersByTime(350);
      });

      expect(screen.getByTestId("tour-spotlight-overlay")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /^Skip$/i }));
      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("probe-seen")).toHaveTextContent("true");

      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();
    });

    it("blocks tour auto-trigger and ignores Escape keydown when an open <dialog open> is present", () => {
      vi.useFakeTimers();
      const { rerender } = render(
        <OnboardingProvider userId="usr-dialog-guard">
          <ContextProbe checkScope="dashboard" />
          <div
            data-tour="dashboard-kpis"
            ref={(el) => {
              if (el)
                mockElementRect(el, {
                  top: 120,
                  left: 240,
                  width: 220,
                  height: 48,
                });
            }}
          >
            dashboard-kpis
          </div>
          <dialog open>Open modal</dialog>
          <TourSpotlightOverlay />
        </OnboardingProvider>,
      );
      mockPathname = "/dashboard";
      rerender(
        <OnboardingProvider userId="usr-dialog-guard">
          <ContextProbe checkScope="dashboard" />
          <div
            data-tour="dashboard-kpis"
            ref={(el) => {
              if (el)
                mockElementRect(el, {
                  top: 120,
                  left: 240,
                  width: 220,
                  height: 48,
                });
            }}
          >
            dashboard-kpis
          </div>
          <dialog open>Open modal</dialog>
          <TourSpotlightOverlay />
        </OnboardingProvider>,
      );

      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(
        screen.queryByTestId("tour-spotlight-overlay"),
      ).not.toBeInTheDocument();

      // Manually open tour, then verify Escape is ignored while <dialog open> is present
      fireEvent.click(screen.getByText("probe-start-default"));
      expect(screen.getByTestId("tour-spotlight-overlay")).toBeInTheDocument();

      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.getByTestId("tour-spotlight-overlay")).toBeInTheDocument();
    });

    it("passes behavior: 'auto' to scrollIntoView when prefers-reduced-motion: reduce matches", async () => {
      window.localStorage.setItem(
        "ledgersplit:onboarding:v2:usr-1",
        JSON.stringify({ seenScopes: { dashboard: true } }),
      );
      const matchMediaSpy = vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: matchMediaSpy,
      });

      const scrollIntoViewSpy = vi.fn();
      mockPathname = "/dashboard";
      const user = userEvent.setup();
      render(
        <OnboardingProvider userId="usr-1">
          <ContextProbe checkScope="dashboard" />
          <div
            data-tour="dashboard-kpis"
            ref={(el) => {
              if (!el) return;
              mockElementRect(el, {
                top: 2000,
                left: 240,
                width: 220,
                height: 48,
              });
              el.scrollIntoView = scrollIntoViewSpy;
            }}
          >
            dashboard-kpis
          </div>
          <TourSpotlightOverlay />
        </OnboardingProvider>,
      );

      await user.click(screen.getByText("probe-start-default"));
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({
        behavior: "auto",
        block: "center",
      });
    });
  });

  describe("ModalInlineGuide (Floating Top-Layer Spotlight Overlay)", () => {
    function ModalGuideHarness({
      scope = "add-expense" as keyof typeof MODAL_GUIDES,
      initialOpen = true,
      visibleTargets = true,
      onModalClose = vi.fn(),
    }: {
      scope?: keyof typeof MODAL_GUIDES;
      initialOpen?: boolean;
      visibleTargets?: boolean;
      onModalClose?: () => void;
    }) {
      const [open, setOpen] = React.useState(initialOpen);
      const [activeSection, setActiveSection] = React.useState<string | null>(
        null,
      );
      const [replayEpoch, setReplayEpoch] = React.useState(0);
      const sections = MODAL_GUIDES[scope].map((s) => s.sectionId);

      return (
        <div>
          <span data-testid="modal-active-section">
            {String(activeSection)}
          </span>
          <button type="button" onClick={() => setOpen((v) => !v)}>
            toggle-modal
          </button>
          <Dialog
            open={open}
            onClose={() => {
              onModalClose();
              setOpen(false);
            }}
            title="Test Modal"
            headerActions={
              <ModalGuideReplayButton
                onClick={() => setReplayEpoch((e) => e + 1)}
              />
            }
            overlay={
              <ModalInlineGuide
                scope={scope}
                open={open}
                activeSection={activeSection}
                onActiveSectionChange={setActiveSection}
                replayEpoch={replayEpoch}
              />
            }
          >
            <div>
              {sections.map((sectionId, idx) => (
                <div
                  key={sectionId}
                  data-modal-tour={sectionId}
                  ref={(el) => {
                    if (!el) return;
                    if (visibleTargets) {
                      mockElementRect(el, {
                        top: 120 + idx * 80,
                        left: 200,
                        width: 320,
                        height: 64,
                      });
                    } else {
                      mockElementRect(el, {
                        top: 0,
                        left: 0,
                        width: 0,
                        height: 0,
                      });
                    }
                  }}
                >
                  {sectionId}
                </div>
              ))}
            </div>
          </Dialog>
        </div>
      );
    }

    it("exports ModalSpotlightOverlay alias", () => {
      expect(ModalSpotlightOverlay).toBe(ModalInlineGuide);
    });

    it("stays silent in 0x0 jsdom on initial open, but opens centered when replayed via replayEpoch", async () => {
      vi.useFakeTimers();
      render(
        <OnboardingProvider userId="usr-modal-0x0">
          <ModalGuideHarness
            scope="add-expense"
            initialOpen={true}
            visibleTargets={false}
          />
        </OnboardingProvider>,
      );

      act(() => {
        vi.advanceTimersByTime(1000);
      });

      expect(
        screen.queryByRole("region", { name: "Quick guide" }),
      ).not.toBeInTheDocument();

      vi.useRealTimers();
      const user = userEvent.setup();
      await user.click(
        screen.getByRole("button", { name: /Show quick guide/i }),
      );

      const region = screen.getByRole("region", { name: "Quick guide" });
      expect(region).toBeInTheDocument();
      expect(region).toHaveAttribute("data-placement", "centered");
      expect(region).toHaveTextContent("Merchant, Amount & Group");
      expect(
        screen.queryByTestId("tour-confetti-celebration"),
      ).not.toBeInTheDocument();
    });

    it("auto-opens on first modal open when targets are visible, uses role='region', draws spotlight, and marks seen on Got it", async () => {
      const user = userEvent.setup();
      render(
        <OnboardingProvider userId="usr-modal-1">
          <ModalGuideHarness
            scope="add-expense"
            initialOpen={true}
            visibleTargets={true}
          />
        </OnboardingProvider>,
      );

      const region = screen.getByRole("region", { name: "Quick guide" });
      expect(region).toBeInTheDocument();
      await waitFor(() => {
        expect(region).toHaveAttribute("data-placement", "anchored");
      });
      expect(
        screen.getByTestId("modal-guide-spotlight-add-expense"),
      ).toBeInTheDocument();
      // Modal itself is the only role="dialog" (guide uses role="region")
      expect(screen.getAllByRole("dialog")).toHaveLength(1);
      expect(region).toHaveTextContent("Merchant, Amount & Group");
      expect(screen.getByTestId("modal-active-section")).toHaveTextContent(
        "basics",
      );

      await user.click(screen.getByRole("button", { name: /^Next$/i }));
      expect(region).toHaveTextContent("Choose How to Split");
      expect(screen.getByTestId("modal-active-section")).toHaveTextContent(
        "split-method",
      );

      await user.click(screen.getByRole("button", { name: /^Back$/i }));
      expect(screen.getByTestId("modal-active-section")).toHaveTextContent(
        "basics",
      );

      await user.click(screen.getByRole("button", { name: /^Next$/i }));
      await user.click(screen.getByRole("button", { name: /^Next$/i }));
      expect(region).toHaveTextContent("Review Shares & Receipt");
      expect(screen.getByTestId("modal-active-section")).toHaveTextContent(
        "allocation",
      );

      await user.click(screen.getByRole("button", { name: /Got it/i }));
      expect(
        screen.queryByRole("region", { name: "Quick guide" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId("tour-confetti-celebration"),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("modal-active-section")).toHaveTextContent(
        "null",
      );

      // Re-opening modal does NOT auto-open again
      await user.click(screen.getByText("toggle-modal"));
      await user.click(screen.getByText("toggle-modal"));
      expect(
        screen.queryByRole("region", { name: "Quick guide" }),
      ).not.toBeInTheDocument();

      // Clicking ? replay button in modal header re-opens the floating guide
      await user.click(
        screen.getByRole("button", { name: /Show quick guide/i }),
      );
      expect(
        screen.getByRole("region", { name: "Quick guide" }),
      ).toHaveTextContent("Merchant, Amount & Group");
      await waitFor(() => {
        expect(screen.getByTestId("modal-active-section")).toHaveTextContent(
          "basics",
        );
      });
    });

    it("dismisses guide on Escape without closing the underlying modal and marks scope seen", () => {
      const onModalClose = vi.fn();
      render(
        <OnboardingProvider userId="usr-modal-esc">
          <ModalGuideHarness
            scope="create-group"
            initialOpen={true}
            visibleTargets={true}
            onModalClose={onModalClose}
          />
        </OnboardingProvider>,
      );

      expect(
        screen.getByRole("region", { name: "Quick guide" }),
      ).toHaveTextContent("Name & Category");

      fireEvent.keyDown(window, { key: "Escape" });

      expect(
        screen.queryByRole("region", { name: "Quick guide" }),
      ).not.toBeInTheDocument();
      expect(onModalClose).not.toHaveBeenCalled();
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      const stored = JSON.parse(
        window.localStorage.getItem(
          "ledgersplit:onboarding:v2:usr-modal-esc",
        ) || "{}",
      );
      expect(stored).toEqual({ seenScopes: { "create-group": true } });
    });

    it("marks scope seen when dismissed via X button", async () => {
      const user = userEvent.setup();
      render(
        <OnboardingProvider userId="usr-modal-2">
          <ModalGuideHarness
            scope="create-group"
            initialOpen={true}
            visibleTargets={true}
          />
        </OnboardingProvider>,
      );

      expect(
        screen.getByRole("region", { name: "Quick guide" }),
      ).toHaveTextContent("Name & Category");
      await user.click(
        screen.getByRole("button", { name: /Dismiss quick guide/i }),
      );
      expect(
        screen.queryByRole("region", { name: "Quick guide" }),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("modal-active-section")).toHaveTextContent(
        "null",
      );

      const stored = JSON.parse(
        window.localStorage.getItem("ledgersplit:onboarding:v2:usr-modal-2") ||
          "{}",
      );
      expect(stored).toEqual({ seenScopes: { "create-group": true } });
    });
  });
});
