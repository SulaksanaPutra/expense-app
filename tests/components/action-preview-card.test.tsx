// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionPreviewCard } from "@/components/shell/action-preview-card";
import type { HelperActionProposalResource } from "@/dto/ai-helper";

function makeProposal(
  overrides: Partial<HelperActionProposalResource> = {},
): HelperActionProposalResource {
  return {
    actionType: "RECORD_SETTLEMENT",
    title: "Record Settlement",
    targetMethod: "POST",
    targetEndpoint: "/api/groups/grp-apt4b/settlements",
    confirmLabel: "Confirm & Run",
    payloadJson: JSON.stringify({
      payerId: "usr-1",
      recipientId: "usr-2",
      amountCents: 4500,
    }),
    previewFields: [
      { label: "Group", value: "Apt 4B Roommates" },
      { label: "Amount", value: "$45.00" },
    ],
    ...overrides,
  };
}

describe("ActionPreviewCard", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders flat single-card layout with title, tabular-nums previewFields, and NO Ready badge when pending", () => {
    const proposal = makeProposal();
    render(<ActionPreviewCard proposal={proposal} onEditDetails={vi.fn()} />);

    const card = screen.getByTestId("action-preview-card");
    expect(card).toHaveClass(
      "rounded-panel",
      "border",
      "border-hairline",
      "bg-canvas",
    );
    expect(card.querySelectorAll("section")).toHaveLength(0);

    expect(screen.getByText("Record Settlement")).toBeInTheDocument();
    expect(
      screen.queryByTestId("action-preview-card-status"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();

    expect(screen.getByText("Group")).toBeInTheDocument();
    expect(screen.getByText("Apt 4B Roommates")).toBeInTheDocument();
    expect(screen.getByText("$45.00")).toHaveClass("tabular-nums");

    expect(
      screen.getByRole("button", { name: "Confirm & Run" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit Details" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("hides inline action buttons and keeps no Ready badge when hideActions is true without onEditDetails", () => {
    const proposal = makeProposal();
    render(<ActionPreviewCard proposal={proposal} hideActions />);

    expect(
      screen.queryByTestId("action-preview-card-status"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Confirm & Run" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Edit Details" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel" }),
    ).not.toBeInTheDocument();
  });

  it("safely ignores Edit Details and Revise in Chat clicks when onEditDetails is omitted", async () => {
    const user = userEvent.setup();
    const proposal = makeProposal();
    const executeRequest = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ error: "Validation failed." }),
    } as Response);

    render(
      <ActionPreviewCard proposal={proposal} executeRequest={executeRequest} />,
    );

    await user.click(screen.getByRole("button", { name: "Edit Details" }));
    expect(executeRequest).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Confirm & Run" }));
    expect(
      await screen.findByTestId("action-preview-card-error"),
    ).toHaveTextContent("Validation failed.");

    await user.click(screen.getByRole("button", { name: "Revise in Chat" }));
    expect(screen.getByTestId("action-preview-card-status")).toHaveTextContent(
      "Failed",
    );
    expect(executeRequest).toHaveBeenCalledTimes(1);
  });

  it("executes READY -> EXECUTING -> COMPLETED once, shows Saved badge, and enforces single-use", async () => {
    const user = userEvent.setup();
    const proposal = makeProposal();
    const onExecuted = vi.fn();

    let resolveFetch: ((response: Response) => void) | undefined;
    const executeRequest = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    render(
      <ActionPreviewCard
        proposal={proposal}
        onEditDetails={vi.fn()}
        onExecuted={onExecuted}
        executeRequest={executeRequest}
      />,
    );

    expect(
      screen.queryByTestId("action-preview-card-status"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Confirm & Run" }));

    expect(screen.getByTestId("action-preview-card")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(screen.getByTestId("action-preview-card-status")).toHaveTextContent(
      "Running...",
    );
    expect(screen.getByTestId("action-preview-card-confirm")).toBeDisabled();

    expect(executeRequest).toHaveBeenCalledTimes(1);
    expect(executeRequest).toHaveBeenCalledWith(proposal.targetEndpoint, {
      method: proposal.targetMethod,
      headers: { "Content-Type": "application/json" },
      body: proposal.payloadJson,
    });

    resolveFetch?.({
      ok: true,
      status: 201,
      text: async () => JSON.stringify({ data: { id: "stl-1" } }),
    } as Response);

    await waitFor(() => {
      expect(
        screen.getByTestId("action-preview-card-status"),
      ).toHaveTextContent("Saved");
    });

    expect(onExecuted).toHaveBeenCalledTimes(1);
    expect(onExecuted).toHaveBeenCalledWith(proposal);
    expect(
      screen.getByTestId("action-preview-card-completed"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Confirm & Run" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Retry" }),
    ).not.toBeInTheDocument();
  });

  it("handles FAILED state with Retry succeeding and Revise in Chat invoking onEditDetails", async () => {
    const user = userEvent.setup();
    const proposal = makeProposal();
    const onEditDetails = vi.fn();
    const onExecuted = vi.fn();
    const executeRequest = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () =>
          JSON.stringify({
            error: "Amount exceeds remaining balance.",
          }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ data: { id: "stl-2" } }),
      } as Response);

    render(
      <ActionPreviewCard
        proposal={proposal}
        onEditDetails={onEditDetails}
        onExecuted={onExecuted}
        executeRequest={executeRequest}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Confirm & Run" }));

    expect(
      await screen.findByTestId("action-preview-card-error"),
    ).toHaveTextContent("Amount exceeds remaining balance.");
    expect(screen.getByTestId("action-preview-card-status")).toHaveTextContent(
      "Failed",
    );

    await user.click(screen.getByRole("button", { name: "Revise in Chat" }));
    expect(onEditDetails).toHaveBeenCalledTimes(1);
    expect(onEditDetails).toHaveBeenCalledWith(proposal);

    await user.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(
        screen.getByTestId("action-preview-card-status"),
      ).toHaveTextContent("Saved");
    });
    expect(executeRequest).toHaveBeenCalledTimes(2);
    expect(onExecuted).toHaveBeenCalledTimes(1);
  });

  it("transitions READY -> CANCELLED without calling executeRequest", async () => {
    const user = userEvent.setup();
    const proposal = makeProposal();
    const executeRequest = vi.fn();

    render(
      <ActionPreviewCard
        proposal={proposal}
        onEditDetails={vi.fn()}
        executeRequest={executeRequest}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByTestId("action-preview-card-status")).toHaveTextContent(
      "Cancelled",
    );
    expect(
      screen.getByTestId("action-preview-card-cancelled"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Confirm & Run" }),
    ).not.toBeInTheDocument();
    expect(executeRequest).not.toHaveBeenCalled();
  });

  it("invokes onEditDetails when Edit Details is clicked without executing", async () => {
    const user = userEvent.setup();
    const proposal = makeProposal();
    const onEditDetails = vi.fn();
    const executeRequest = vi.fn();

    render(
      <ActionPreviewCard
        proposal={proposal}
        onEditDetails={onEditDetails}
        executeRequest={executeRequest}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Edit Details" }));

    expect(onEditDetails).toHaveBeenCalledTimes(1);
    expect(onEditDetails).toHaveBeenCalledWith(proposal);
    expect(executeRequest).not.toHaveBeenCalled();
  });

  it("submits real JSON payload and renders completion notice with no buttons", async () => {
    const user = userEvent.setup();
    const payload = {
      name: "Weekend Cabin",
      category: "TRIP",
      baseCurrency: "USD",
      splitMode: "EQUAL",
      billingCycleAnchorDay: 1,
    };
    const proposal = makeProposal({
      actionType: "CREATE_GROUP",
      title: "Create Split Group",
      targetMethod: "POST",
      targetEndpoint: "/api/groups",
      confirmLabel: "Create Group",
      payloadJson: JSON.stringify(payload),
      previewFields: [
        { label: "Group Name", value: "Weekend Cabin" },
        { label: "Currency", value: "USD" },
      ],
    });
    const onExecuted = vi.fn();
    const executeRequest = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      text: async () => JSON.stringify({ data: { id: "grp-new-1" } }),
    } as Response);

    render(
      <ActionPreviewCard
        proposal={proposal}
        onEditDetails={vi.fn()}
        onExecuted={onExecuted}
        executeRequest={executeRequest}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Create Group" }));

    const notice = await screen.findByTestId("action-preview-card-completed");
    expect(notice).toHaveTextContent("Action completed.");
    expect(screen.getByTestId("action-preview-card-status")).toHaveTextContent(
      "Saved",
    );
    expect(executeRequest).toHaveBeenCalledTimes(1);
    const [endpoint, init] = executeRequest.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(endpoint).toBe("/api/groups");
    expect(JSON.parse(String(init.body))).toEqual(payload);
    expect(onExecuted).toHaveBeenCalledTimes(1);
    expect(onExecuted).toHaveBeenCalledWith(proposal);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
