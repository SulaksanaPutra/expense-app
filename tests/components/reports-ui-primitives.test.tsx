// @vitest-environment jsdom
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Dialog } from "@/components/ui/dialog";
import { Drawer } from "@/components/ui/drawer";
import {
  MultiSelect,
  type MultiSelectOptionProps,
} from "@/components/ui/multi-select";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
  document.documentElement.style.overflow = "";
});

const CATEGORY_OPTIONS: MultiSelectOptionProps[] = [
  { value: "food", label: "Food & Dining" },
  { value: "utilities", label: "Utilities" },
  { value: "travel", label: "Travel" },
  { value: "housing", label: "Housing", disabled: true },
  { value: "entertainment", label: "Entertainment" },
];

function DrawerHarness({
  initialOpen = false,
  closeOnBackdropClick = true,
  closeOnEscape = true,
}: {
  initialOpen?: boolean;
  closeOnBackdropClick?: boolean;
  closeOnEscape?: boolean;
}) {
  const [open, setOpen] = React.useState(initialOpen);

  return (
    <div>
      <button
        type="button"
        data-testid="open-drawer-trigger"
        onClick={() => setOpen(true)}
      >
        Open Quick Chat
      </button>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title="Quick Report Chat"
        description="Ask a question about your expenses"
        data-testid="quick-chat-drawer"
        closeOnBackdropClick={closeOnBackdropClick}
        closeOnEscape={closeOnEscape}
        footer={
          <button type="button" data-testid="drawer-send-btn">
            Send
          </button>
        }
      >
        <input
          type="text"
          aria-label="Prompt input"
          data-testid="drawer-input"
        />
      </Drawer>
    </div>
  );
}

function MultiSelectHarness({
  initialValue = [],
}: {
  initialValue?: string[];
}) {
  const [selected, setSelected] = React.useState<string[]>(initialValue);

  return (
    <MultiSelect
      id="categories-filter"
      data-testid="categories-multiselect"
      placeholder="Categories"
      aria-label="Filter by categories"
      options={CATEGORY_OPTIONS}
      value={selected}
      onChange={setSelected}
    />
  );
}

describe("Drawer primitive", () => {
  it("renders accessible dialog semantics, sticky slots, responsive width, and reduced-motion classes", () => {
    render(<DrawerHarness initialOpen />);

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    const labelledBy = dialog.getAttribute("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    const heading = document.getElementById(labelledBy!);
    expect(heading?.textContent).toBe("Quick Report Chat");

    const describedBy = dialog.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    const description = document.getElementById(describedBy!);
    expect(description?.textContent).toBe("Ask a question about your expenses");

    expect(dialog.className).toContain("w-full");
    expect(dialog.className).toContain("lg:max-w-140");
    expect(dialog.className).toContain("motion-reduce:transition-none");
    expect(screen.getByTestId("drawer-send-btn")).toBeTruthy();
  });

  it("locks document.body.style.overflow while open and restores on close", () => {
    document.body.style.overflow = "auto";
    render(<DrawerHarness />);

    expect(document.body.style.overflow).toBe("auto");

    fireEvent.click(screen.getByTestId("open-drawer-trigger"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.click(screen.getByRole("button", { name: "Close drawer" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("auto");
  });

  it("closes via Escape key, backdrop click, and close button", () => {
    render(<DrawerHarness />);

    // Close via Escape
    fireEvent.click(screen.getByTestId("open-drawer-trigger"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    // Close via backdrop click
    fireEvent.click(screen.getByTestId("open-drawer-trigger"));
    const backdrop = screen.getByTestId("quick-chat-drawer-backdrop");
    fireEvent.pointerDown(backdrop);
    fireEvent.click(backdrop);
    expect(screen.queryByRole("dialog")).toBeNull();

    // Close via close button
    fireEvent.click(screen.getByTestId("open-drawer-trigger"));
    fireEvent.click(screen.getByRole("button", { name: "Close drawer" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("respects closeOnEscape={false} and closeOnBackdropClick={false}", () => {
    render(
      <DrawerHarness
        initialOpen
        closeOnBackdropClick={false}
        closeOnEscape={false}
      />,
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();

    const backdrop = screen.getByTestId("quick-chat-drawer-backdrop");
    fireEvent.pointerDown(backdrop);
    fireEvent.click(backdrop);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("traps focus inside the drawer and restores focus to the trigger on close", () => {
    render(<DrawerHarness />);

    const trigger = screen.getByTestId("open-drawer-trigger");
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);

    const closeBtn = screen.getByRole("button", { name: "Close drawer" });
    const sendBtn = screen.getByTestId("drawer-send-btn");

    // Focus moves into the drawer (first focusable is close button)
    expect(document.activeElement).toBe(closeBtn);

    // Shift+Tab from first wraps to last
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(sendBtn);

    // Tab from last wraps to first
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(closeBtn);

    // Closing restores focus to trigger
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("MultiSelect primitive", () => {
  it("renders pill trigger, hides count badge when empty, and shows summary + count badge when items selected", () => {
    render(<MultiSelectHarness />);

    const trigger = screen.getByTestId("categories-multiselect");
    expect(trigger.textContent).toContain("Categories");
    expect(screen.queryByTestId("categories-multiselect-count")).toBeNull();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("option", { name: "Food & Dining" }));

    expect(trigger.textContent).toContain("Food & Dining");
    expect(screen.getByTestId("categories-multiselect-count").textContent).toBe(
      "1",
    );

    // Stays open while toggling a second option
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: "Utilities" }));

    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getByTestId("categories-multiselect-count").textContent).toBe(
      "2",
    );
    expect(trigger.textContent).toContain("Food & Dining, Utilities");

    // Toggling an already selected option deselects it without closing
    fireEvent.click(screen.getByRole("option", { name: "Food & Dining" }));
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getByTestId("categories-multiselect-count").textContent).toBe(
      "1",
    );
    expect(trigger.textContent).toContain("Utilities");
  });

  it("supports full keyboard navigation (ArrowDown, ArrowUp, Home, End, Space, Enter, Escape)", () => {
    render(<MultiSelectHarness />);

    const trigger = screen.getByTestId("categories-multiselect");
    trigger.focus();

    // Open with ArrowDown -> active option is index 0 (food)
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const listbox = screen.getByRole("listbox");
    expect(listbox.getAttribute("aria-multiselectable")).toBe("true");
    expect(trigger.getAttribute("aria-activedescendant")).toBe(
      "categories-filter-opt-0",
    );

    // Space toggles active option (food) without closing
    fireEvent.keyDown(trigger, { key: " " });
    expect(
      screen
        .getByRole("option", { name: "Food & Dining" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByRole("listbox")).toBeTruthy();

    // ArrowDown moves to utilities (index 1)
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(trigger.getAttribute("aria-activedescendant")).toBe(
      "categories-filter-opt-1",
    );

    // Enter toggles utilities without closing
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(
      screen
        .getByRole("option", { name: "Utilities" })
        .getAttribute("aria-selected"),
    ).toBe("true");

    // End jumps to last enabled option (entertainment, index 4)
    fireEvent.keyDown(trigger, { key: "End" });
    expect(trigger.getAttribute("aria-activedescendant")).toBe(
      "categories-filter-opt-4",
    );

    // ArrowUp skips disabled housing (index 3) and lands on travel (index 2)
    fireEvent.keyDown(trigger, { key: "ArrowUp" });
    expect(trigger.getAttribute("aria-activedescendant")).toBe(
      "categories-filter-opt-2",
    );

    // Home jumps back to first enabled option (food, index 0)
    fireEvent.keyDown(trigger, { key: "Home" });
    expect(trigger.getAttribute("aria-activedescendant")).toBe(
      "categories-filter-opt-0",
    );

    // Escape closes menu and restores focus to trigger
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("shows Clear button when items are selected and clears all selections", () => {
    render(<MultiSelectHarness initialValue={["food", "travel"]} />);

    const trigger = screen.getByTestId("categories-multiselect");
    expect(screen.getByTestId("categories-multiselect-count").textContent).toBe(
      "2",
    );

    fireEvent.click(trigger);
    const clearBtn = screen.getByRole("button", { name: "Clear" });
    fireEvent.click(clearBtn);

    expect(screen.queryByTestId("categories-multiselect-count")).toBeNull();
    expect(trigger.textContent).toContain("Categories");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("portals the menu to document.body standalone and into the dialog element when mounted inside Dialog", () => {
    // 1. Standalone: portaled to document.body outside wrapper
    const { container, unmount } = render(<MultiSelectHarness />);
    fireEvent.click(screen.getByTestId("categories-multiselect"));

    const standaloneMenu = screen.getByTestId("categories-multiselect-menu");
    expect(container.contains(standaloneMenu)).toBe(false);
    expect(standaloneMenu.parentElement).toBe(document.body);
    unmount();

    // 2. Inside Dialog: portaled directly into <dialog> outside the inner overflow-hidden panel
    const onClose = vi.fn();
    render(
      <Dialog
        open
        onClose={onClose}
        title="AI Report Builder"
        size="xl"
        data-testid="builder-dialog"
      >
        <MultiSelectHarness />
      </Dialog>,
    );

    const dialogEl = screen.getByTestId("builder-dialog");
    const trigger = screen.getByTestId("categories-multiselect");
    fireEvent.click(trigger);

    const dialogMenu = screen.getByTestId("categories-multiselect-menu");
    expect(dialogMenu.parentElement).toBe(dialogEl);
    expect(dialogMenu.style.position).toBe("fixed");
  });

  it("closes only MultiSelect on Escape when mounted inside Dialog without dismissing Dialog", () => {
    const onDialogClose = vi.fn();
    render(
      <Dialog
        open
        onClose={onDialogClose}
        title="AI Report Builder"
        size="xl"
        data-testid="builder-dialog"
      >
        <MultiSelectHarness />
      </Dialog>,
    );

    const trigger = screen.getByTestId("categories-multiselect");
    fireEvent.click(trigger);
    expect(screen.getByRole("listbox")).toBeTruthy();

    fireEvent.keyDown(trigger, { key: "Escape" });

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onDialogClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes only MultiSelect on Escape when mounted inside Drawer without dismissing Drawer", () => {
    const onDrawerClose = vi.fn();
    render(
      <Drawer
        open
        onClose={onDrawerClose}
        title="Quick Report Chat"
        data-testid="quick-chat-drawer"
      >
        <MultiSelectHarness />
      </Drawer>,
    );

    const trigger = screen.getByTestId("categories-multiselect");
    fireEvent.click(trigger);
    expect(screen.getByRole("listbox")).toBeTruthy();

    fireEvent.keyDown(trigger, { key: "Escape" });

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onDrawerClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("Dialog size variants", () => {
  it("supports wide split-pane size variants (xl and wide) without regressing sm, md, and lg", () => {
    const onClose = vi.fn();
    const cases: Array<{
      size: "sm" | "md" | "lg" | "xl" | "wide";
      expectedClass: string;
    }> = [
      { size: "sm", expectedClass: "max-w-md" },
      { size: "md", expectedClass: "max-w-lg" },
      { size: "lg", expectedClass: "max-w-2xl" },
      { size: "xl", expectedClass: "max-w-300" },
      { size: "wide", expectedClass: "max-w-300" },
    ];

    for (const { size, expectedClass } of cases) {
      const { unmount } = render(
        <Dialog
          open
          onClose={onClose}
          title={`Dialog ${size}`}
          size={size}
          data-testid={`dialog-${size}`}
        >
          <p>Dialog body content</p>
        </Dialog>,
      );

      const dialogEl = screen.getByTestId(`dialog-${size}`);
      expect(dialogEl.className).toContain(expectedClass);
      expect(dialogEl.className).toContain("dialog-shell-width");
      expect(screen.getByText(`Dialog ${size}`)).toBeTruthy();
      unmount();
    }
  });
});
