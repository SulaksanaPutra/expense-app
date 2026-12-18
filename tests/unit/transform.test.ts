import { describe, expect, it } from "vitest";
import {
  BillingCycleResource,
  CloseBillingCycleResource,
} from "@/dto/billing-cycles";
import { ExpenseResource } from "@/dto/expenses";
import { EmailInviteResource } from "@/dto/group-invites";
import { GroupMemberResource } from "@/dto/group-members";
import { GroupResource } from "@/dto/groups";
import { SettlementResource } from "@/dto/settlements";
import { InternalServerError, isAppError } from "@/lib/errors";
import { mapDomainErrorToHttp } from "@/lib/errors/http";
import { assertPresentKey, createTransformer } from "@/lib/transform";
import type { BillingCycle } from "@/types";

describe("Strict Fail-Fast Transformer (src/lib/transform.ts)", () => {
  it("projects only target keys and drops extra source keys cleanly", () => {
    const cycle: BillingCycle & { extraSecretField: string } = {
      id: "bc-1",
      group_id: "grp-1",
      period_start: "2026-12-01",
      period_end: "2026-12-31",
      status: "CLOSED",
      closed_by: "usr-1",
      closed_at: "2026-12-31T00:00:00.000Z",
      created_at: "2026-12-01T00:00:00.000Z",
      extraSecretField: "must-be-dropped",
    };

    const resource = BillingCycleResource.from(cycle);
    expect(resource).toEqual({
      id: "bc-1",
      groupId: "grp-1",
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      status: "CLOSED",
      closedBy: "usr-1",
      closedAt: "2026-12-31T00:00:00.000Z",
    });
    expect("extraSecretField" in resource).toBe(false);
    expect("created_at" in resource).toBe(false);

    const closedResource = CloseBillingCycleResource.from({
      billingCycle: cycle,
      lockedExpenseCount: 4,
    });
    expect(closedResource.lockedExpenseCount).toBe(4);
    expect(closedResource.billingCycle.id).toBe("bc-1");
  });

  it("supports explicit custom field transforms", () => {
    interface Source {
      first_name: string;
      last_name: string;
      internal_notes: string;
    }
    interface Target {
      fullName: string;
    }

    const UserSummary = createTransformer<Source, Target>("UserSummary", {
      fullName: (s) => `${s.first_name} ${s.last_name}`,
    });

    const out = UserSummary.from({
      first_name: "Ada",
      last_name: "Lovelace",
      internal_notes: "secret",
    });
    expect(out).toEqual({ fullName: "Ada Lovelace" });
    expect("internal_notes" in out).toBe(false);
  });

  it("throws InternalServerError with TRANSFORM_MISSING_KEY when a key is missing or undefined", () => {
    const partialSettlement = {
      id: "stl-1",
      group_id: "grp-1",
      payer_id: "usr-1",
      payer: {
        id: "usr-1",
        fullName: "Alice",
        email: "alice@example.com",
        avatarUrl: null,
      },
      recipient_id: "usr-2",
      recipient: {
        id: "usr-2",
        fullName: "Bob",
        email: "bob@example.com",
        avatarUrl: null,
      },
      amount_cents: 500,
      currency: "USD",
      payment_rail: "VENMO",
      settlement_handle_id: null,
      settled_at: "2026-12-08T00:00:00.000Z",
    } as unknown as Parameters<typeof SettlementResource.from>[0];

    try {
      SettlementResource.from(partialSettlement);
      expect.unreachable("Expected SettlementResource.from to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(InternalServerError);
      expect(isAppError(err)).toBe(true);
      if (isAppError(err)) {
        expect(mapDomainErrorToHttp(err).status).toBe(500);
        expect(err.code).toBe("TRANSFORM_MISSING_KEY");
        expect(err.details).toEqual({
          target: "SettlementResource",
          missingKey: "status",
        });
      }
    }

    const undefinedValueSource = { a: undefined as unknown as string };
    expect(() =>
      assertPresentKey("TestTarget", undefinedValueSource, "a"),
    ).toThrowError(InternalServerError);
  });

  it("fails fast in fromMany if any element is missing a required key", () => {
    const validCycle: BillingCycle = {
      id: "bc-1",
      group_id: "grp-1",
      period_start: "2026-11-01",
      period_end: "2026-11-30",
      status: "OPEN",
      closed_by: null,
      closed_at: null,
      created_at: "2026-11-01T00:00:00.000Z",
    };

    const invalidCycle = {
      ...validCycle,
      period_end: undefined as unknown as string,
    };

    expect(BillingCycleResource.fromMany([validCycle])).toHaveLength(1);
    expect(() =>
      BillingCycleResource.fromMany([validCycle, invalidCycle]),
    ).toThrowError(/TRANSFORM_MISSING_KEY|missing required key "period_end"/);
  });

  it("exports companion transformers on Expense, Group, GroupMember, and EmailInvite resources", () => {
    expect(typeof ExpenseResource.from).toBe("function");
    expect(typeof GroupResource.from).toBe("function");
    expect(typeof GroupMemberResource.from).toBe("function");
    expect(typeof EmailInviteResource.from).toBe("function");
  });

  it("preserves explicit falsy values (null, 0, empty string, false) without throwing", () => {
    interface Src {
      note: string | null;
      count: number;
      label: string;
      active: boolean;
    }
    const T = createTransformer<Src, Src>("FalsyTarget", {
      note: "note",
      count: "count",
      label: "label",
      active: "active",
    });

    expect(T.from({ note: null, count: 0, label: "", active: false })).toEqual({
      note: null,
      count: 0,
      label: "",
      active: false,
    });
    expect(T.fromMany([])).toEqual([]);
  });

  it("throws InternalServerError with TRANSFORM_MISSING_KEY when a function mapper returns undefined", () => {
    interface Src {
      raw?: string;
    }
    interface Dst {
      computed: string;
    }
    const T = createTransformer<Src, Dst>("ComputedTarget", {
      computed: (s) => s.raw as string,
    });

    let caught: unknown;
    try {
      T.from({});
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(InternalServerError);
    expect(isAppError(caught)).toBe(true);
    expect((caught as InternalServerError).code).toBe("TRANSFORM_MISSING_KEY");
    expect((caught as InternalServerError).details).toEqual({
      target: "ComputedTarget",
      missingKey: "computed",
    });
  });
});
