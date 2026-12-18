// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InfoNote } from "@/components/ui/info-note";
import { InfoTooltip } from "@/components/ui/info-tooltip";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("InfoTooltip", () => {
  it("is hidden by default and links via aria-describedby when open", () => {
    render(<InfoTooltip content="Splits are rounded to the nearest cent." />);

    const trigger = screen.getByRole("button", { name: "More information" });
    expect(trigger).toHaveAttribute("type", "button");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    fireEvent.focus(trigger);

    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent(
      "Splits are rounded to the nearest cent.",
    );
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(trigger).toHaveAttribute("aria-describedby", tooltip.id);
  });

  it("shows on hover and closes after the 90ms grace period on mouse leave", () => {
    vi.useFakeTimers();
    render(
      <InfoTooltip
        label="Split rule details"
        content="Equal split divides the total across active members."
      />,
    );

    const trigger = screen.getByRole("button", { name: "Split rule details" });
    fireEvent.mouseEnter(trigger);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    fireEvent.mouseLeave(trigger);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(90);
    });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("shows on focus and closes on blur", () => {
    render(<InfoTooltip content="Focus help text" />);

    const trigger = screen.getByRole("button", { name: "More information" });
    fireEvent.focus(trigger);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    fireEvent.blur(trigger);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("toggles on click without bubbling to parent click handlers", async () => {
    const user = userEvent.setup();
    const parentClick = vi.fn();

    render(
      <div onClick={parentClick}>
        <InfoTooltip content="Tap to toggle tooltip" />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "More information" });

    await user.click(trigger);
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "Tap to toggle tooltip",
    );
    expect(parentClick).not.toHaveBeenCalled();

    await user.click(trigger);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("closes on Escape key and outside click", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <InfoTooltip content="Escape or outside click closes me" />
        <button type="button">Outside button</button>
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "More information" });

    await user.click(trigger);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    await user.click(trigger);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Outside button" }));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});

describe("InfoNote", () => {
  it("renders role='note' with info tone by default", () => {
    render(
      <InfoNote>
        Settlements lock prior expenses from automatic ratio recalculation.
      </InfoNote>,
    );

    const note = screen.getByRole("note");
    expect(note).toHaveTextContent(
      "Settlements lock prior expenses from automatic ratio recalculation.",
    );
    expect(note).toHaveClass("rounded-panel", "surface-info-tint");
  });

  it("renders role='note' with neutral tone and accessible text", () => {
    render(
      <InfoNote tone="neutral" className="mt-2">
        Archived members remain visible in historical ledger entries.
      </InfoNote>,
    );

    const note = screen.getByRole("note");
    expect(note).toHaveTextContent(
      "Archived members remain visible in historical ledger entries.",
    );
    expect(note).toHaveClass(
      "rounded-panel",
      "border-hairline",
      "bg-surface-pearl",
      "mt-2",
    );
  });
});
