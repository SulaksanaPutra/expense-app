// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeHelperActionProposal } from "@/components/shell/action-preview-card";
import {
  HELPER_MUTATED_EVENT,
  subscribeHelperMutatedEvent,
  type HelperMutatedEventDetail,
} from "@/components/shell/utils/ai-helper-events";
import type { HelperActionProposalResource } from "@/dto/ai-helper";

const SAMPLE_PROPOSAL: HelperActionProposalResource = {
  actionType: "UPDATE_GROUP",
  title: "Rename Split Group",
  targetMethod: "PATCH",
  targetEndpoint: "/api/groups/grp-apt4b",
  confirmLabel: "Rename Group",
  payloadJson: JSON.stringify({ name: "Apt 4B — Updated" }),
  previewFields: [{ label: "New name", value: "Apt 4B — Updated" }],
};

describe("AI Helper mutation refresh event bus", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("dispatches ledgersplit:helper-mutated when proposal execution succeeds", async () => {
    const received: HelperMutatedEventDetail[] = [];
    const unsubscribe = subscribeHelperMutatedEvent((detail) => {
      received.push(detail);
    });

    try {
      const outcome = await executeHelperActionProposal(
        SAMPLE_PROPOSAL,
        async () => new Response(JSON.stringify({ data: {} }), { status: 200 }),
      );

      expect(outcome).toEqual({ ok: true });
      expect(received).toEqual([
        {
          actionType: "UPDATE_GROUP",
          targetEndpoint: "/api/groups/grp-apt4b",
          targetMethod: "PATCH",
        },
      ]);
    } finally {
      unsubscribe();
    }
  });

  it("does not dispatch ledgersplit:helper-mutated when proposal execution fails", async () => {
    const listener = vi.fn();
    window.addEventListener(HELPER_MUTATED_EVENT, listener);

    try {
      const outcome = await executeHelperActionProposal(
        SAMPLE_PROPOSAL,
        async () =>
          new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
      );

      expect(outcome).toEqual({ ok: false, error: "Forbidden" });
      expect(listener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(HELPER_MUTATED_EVENT, listener);
    }
  });

  it("does not dispatch ledgersplit:helper-mutated on network errors", async () => {
    const listener = vi.fn();
    window.addEventListener(HELPER_MUTATED_EVENT, listener);

    try {
      const outcome = await executeHelperActionProposal(
        SAMPLE_PROPOSAL,
        async () => {
          throw new Error("Network down");
        },
      );

      expect(outcome).toEqual({ ok: false, error: "Network down" });
      expect(listener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(HELPER_MUTATED_EVENT, listener);
    }
  });

  it("stops invoking subscriber after unsubscribe", async () => {
    const handler = vi.fn();
    const unsubscribe = subscribeHelperMutatedEvent(handler);
    unsubscribe();

    await executeHelperActionProposal(
      SAMPLE_PROPOSAL,
      async () => new Response(JSON.stringify({ data: {} }), { status: 200 }),
    );

    expect(handler).not.toHaveBeenCalled();
  });
});
