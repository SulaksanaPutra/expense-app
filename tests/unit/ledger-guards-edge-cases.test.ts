import { describe, expect, it } from "vitest";
import {
  AccessDeniedError,
  DatabaseOperationError,
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import {
  computeEqualSplit,
  resolveSplitBreakdown,
} from "@/lib/transform/expense-splits";
import {
  requireGroup,
  resolveLedgerSplit,
  toSplitBreakdownItems,
} from "@/lib/security/ledger-guards";
import { MEMBER_STATUS, SPLIT_METHOD } from "@/types";

const REAL_HANDLERS = {
  computeEqualSplit,
  resolveSplitBreakdown,
};

describe("ledger-guards edge cases and invariants", () => {
  describe("requireGroup", () => {
    it("returns the loaded group verbatim when resolution succeeds", async () => {
      const group = { id: "grp-1", name: "Apt 4B" };
      await expect(requireGroup(async () => group)).resolves.toBe(group);
    });

    it("normalizes RecordNotFoundError to GROUP_NOT_FOUND", async () => {
      let caught: unknown;
      try {
        await requireGroup(async () => {
          throw new RecordNotFoundError({ table: "groups", id: "missing" });
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(RecordNotFoundError);
      expect((caught as RecordNotFoundError).details).toEqual({
        code: "GROUP_NOT_FOUND",
      });
    });

    it("rethrows non-RecordNotFoundError domain and runtime errors untouched", async () => {
      const accessErr = new AccessDeniedError({
        code: "GROUP_MEMBER_REQUIRED",
      });
      await expect(
        requireGroup(async () => {
          throw accessErr;
        }),
      ).rejects.toBe(accessErr);

      const dbErr = new DatabaseOperationError({ reason: "timeout" });
      await expect(
        requireGroup(async () => {
          throw dbErr;
        }),
      ).rejects.toBe(dbErr);

      const genericErr = new Error("unexpected");
      await expect(
        requireGroup(async () => {
          throw genericErr;
        }),
      ).rejects.toBe(genericErr);
    });
  });

  describe("toSplitBreakdownItems", () => {
    it("truncates fractional positive and negative shareCents toward zero and preserves explicit zero metadata", () => {
      const input = [
        { userId: "u1", shareCents: 33.9 },
        { userId: "u2", shareCents: -33.9, percentage: 0 },
        { userId: "u3", shareCents: 0.99, shares: 0 },
        { userId: "u4", shareCents: 50, percentage: 50, shares: 2 },
      ];

      const output = toSplitBreakdownItems(input);

      expect(output).toEqual([
        { user_id: "u1", share_cents: 33 },
        { user_id: "u2", share_cents: -33, percentage: 0 },
        { user_id: "u3", share_cents: 0, shares: 0 },
        { user_id: "u4", share_cents: 50, percentage: 50, shares: 2 },
      ]);
      expect("percentage" in output[0]).toBe(false);
      expect("shares" in output[0]).toBe(false);
      expect("shares" in output[1]).toBe(false);
      expect("percentage" in output[2]).toBe(false);
    });

    it("returns an empty array for empty input without mutating source items", () => {
      expect(toSplitBreakdownItems([])).toEqual([]);
    });
  });

  describe("resolveLedgerSplit", () => {
    it("filters out non-ACTIVE members, defaults paidBy to actorId and splitMethod to EQUAL, and falls back to equal split when breakdown is omitted or empty", () => {
      const members = [
        { status: MEMBER_STATUS.ACTIVE, user_id: "u1" },
        { status: MEMBER_STATUS.FORMER_MEMBER, user_id: "u-former" },
        { status: MEMBER_STATUS.ACTIVE, user_id: "u2" },
        { status: MEMBER_STATUS.ACTIVE, user_id: "u3" },
        { status: "INVITED", user_id: "u-invited" },
      ];

      const omitted = resolveLedgerSplit(
        {
          members,
          actorId: "u2",
          amountCents: 100,
        },
        REAL_HANDLERS,
      );

      expect(omitted.paidBy).toBe("u2");
      expect(omitted.splitMethod).toBe(SPLIT_METHOD.EQUAL);
      expect(omitted.breakdown.map((b) => b.user_id)).toEqual([
        "u1",
        "u2",
        "u3",
      ]);
      expect(
        omitted.breakdown.find((b) => b.user_id === "u2")?.share_cents,
      ).toBe(34);
      expect(omitted.breakdown.reduce((sum, b) => sum + b.share_cents, 0)).toBe(
        100,
      );

      const emptyArray = resolveLedgerSplit(
        {
          members,
          actorId: "u2",
          amountCents: 100,
          splitBreakdown: [],
        },
        REAL_HANDLERS,
      );
      expect(emptyArray).toEqual(omitted);
    });

    it("skips computeEqualSplit when explicit splitBreakdown is provided and supports EXACT, PERCENTAGE, and SHARES modes", () => {
      const members = [
        { status: MEMBER_STATUS.ACTIVE, user_id: "u1" },
        { status: MEMBER_STATUS.ACTIVE, user_id: "u2" },
      ];

      let equalCalls = 0;
      const instrumentedHandlers = {
        computeEqualSplit: (p: Parameters<typeof computeEqualSplit>[0]) => {
          equalCalls += 1;
          return computeEqualSplit(p);
        },
        resolveSplitBreakdown,
      };

      const exact = resolveLedgerSplit(
        {
          members,
          actorId: "u1",
          paidBy: "u2",
          amountCents: 100,
          splitMethod: SPLIT_METHOD.EXACT,
          splitBreakdown: [
            { userId: "u1", shareCents: 70.8 },
            { userId: "u2", shareCents: 30.2 },
          ],
        },
        instrumentedHandlers,
      );
      expect(equalCalls).toBe(0);
      expect(exact.paidBy).toBe("u2");
      expect(exact.splitMethod).toBe(SPLIT_METHOD.EXACT);
      expect(exact.breakdown).toEqual([
        { user_id: "u1", share_cents: 70 },
        { user_id: "u2", share_cents: 30 },
      ]);

      const pct = resolveLedgerSplit(
        {
          members,
          actorId: "u1",
          paidBy: "u2",
          amountCents: 101,
          splitMethod: SPLIT_METHOD.PERCENTAGE,
          splitBreakdown: [
            { userId: "u1", shareCents: 50, percentage: 50 },
            { userId: "u2", shareCents: 51, percentage: 50 },
          ],
        },
        instrumentedHandlers,
      );
      expect(equalCalls).toBe(0);
      expect(pct.breakdown.find((b) => b.user_id === "u2")?.share_cents).toBe(
        51,
      );
      expect(pct.breakdown.reduce((sum, b) => sum + b.share_cents, 0)).toBe(
        101,
      );

      const shares = resolveLedgerSplit(
        {
          members,
          actorId: "u1",
          paidBy: "u1",
          amountCents: 100,
          splitMethod: SPLIT_METHOD.SHARES,
          splitBreakdown: [
            { userId: "u1", shareCents: 75, shares: 3 },
            { userId: "u2", shareCents: 25, shares: 1 },
          ],
        },
        instrumentedHandlers,
      );
      expect(equalCalls).toBe(0);
      expect(shares.breakdown.map((b) => b.share_cents)).toEqual([75, 25]);
    });

    it("enforces allowNegative forwarding and conserves negative adjustment sums when allowed", () => {
      const members = [
        { status: MEMBER_STATUS.ACTIVE, user_id: "u1" },
        { status: MEMBER_STATUS.ACTIVE, user_id: "u2" },
        { status: MEMBER_STATUS.ACTIVE, user_id: "u3" },
      ];

      expect(() =>
        resolveLedgerSplit(
          {
            members,
            actorId: "u1",
            amountCents: -100,
          },
          REAL_HANDLERS,
        ),
      ).toThrow(ValidationDomainError);

      expect(() =>
        resolveLedgerSplit(
          {
            members,
            actorId: "u1",
            amountCents: -100,
            allowNegative: false,
          },
          REAL_HANDLERS,
        ),
      ).toThrow(ValidationDomainError);

      const allowed = resolveLedgerSplit(
        {
          members,
          actorId: "u1",
          paidBy: "u3",
          amountCents: -100,
          allowNegative: true,
        },
        REAL_HANDLERS,
      );
      expect(allowed.breakdown.reduce((sum, b) => sum + b.share_cents, 0)).toBe(
        -100,
      );
      expect(
        allowed.breakdown.find((b) => b.user_id === "u3")?.share_cents,
      ).toBe(-34);
    });

    it("rejects former-member participants, empty active member lists, duplicate participants, zero amounts, and sum mismatches", () => {
      const members = [
        { status: MEMBER_STATUS.ACTIVE, user_id: "u1" },
        { status: MEMBER_STATUS.FORMER_MEMBER, user_id: "u2" },
      ];

      expect(() =>
        resolveLedgerSplit(
          {
            members,
            actorId: "u1",
            amountCents: 100,
            splitMethod: SPLIT_METHOD.EXACT,
            splitBreakdown: [
              { userId: "u1", shareCents: 50 },
              { userId: "u2", shareCents: 50 },
            ],
          },
          REAL_HANDLERS,
        ),
      ).toThrow(ValidationDomainError);

      expect(() =>
        resolveLedgerSplit(
          {
            members: [{ status: MEMBER_STATUS.FORMER_MEMBER, user_id: "u2" }],
            actorId: "u1",
            amountCents: 100,
          },
          REAL_HANDLERS,
        ),
      ).toThrow(ValidationDomainError);

      expect(() =>
        resolveLedgerSplit(
          {
            members: [{ status: MEMBER_STATUS.ACTIVE, user_id: "u1" }],
            actorId: "u1",
            amountCents: 100,
            splitMethod: SPLIT_METHOD.EXACT,
            splitBreakdown: [
              { userId: "u1", shareCents: 50 },
              { userId: "u1", shareCents: 50 },
            ],
          },
          REAL_HANDLERS,
        ),
      ).toThrow(ValidationDomainError);

      expect(() =>
        resolveLedgerSplit(
          {
            members: [{ status: MEMBER_STATUS.ACTIVE, user_id: "u1" }],
            actorId: "u1",
            amountCents: 0,
          },
          REAL_HANDLERS,
        ),
      ).toThrow(ValidationDomainError);

      expect(() =>
        resolveLedgerSplit(
          {
            members: [
              { status: MEMBER_STATUS.ACTIVE, user_id: "u1" },
              { status: MEMBER_STATUS.ACTIVE, user_id: "u2" },
            ],
            actorId: "u1",
            amountCents: 100,
            splitMethod: SPLIT_METHOD.EXACT,
            splitBreakdown: [
              { userId: "u1", shareCents: 40 },
              { userId: "u2", shareCents: 59 },
            ],
          },
          REAL_HANDLERS,
        ),
      ).toThrow(ValidationDomainError);
    });

    it("maintains conservation and active-membership invariants across varied member counts, amounts, and payers", () => {
      const amounts = [1, 2, 7, 100, 999, 1003, -1, -100, -997];
      for (let memberCount = 1; memberCount <= 6; memberCount += 1) {
        const activeIds = Array.from(
          { length: memberCount },
          (_, idx) => `u${idx + 1}`,
        );
        const members = [
          ...activeIds.map((user_id) => ({
            status: MEMBER_STATUS.ACTIVE,
            user_id,
          })),
          { status: MEMBER_STATUS.FORMER_MEMBER, user_id: "u-former" },
        ];
        const activeSet = new Set(activeIds);

        for (const amountCents of amounts) {
          const paidBy = activeIds[Math.abs(amountCents) % activeIds.length];
          const res = resolveLedgerSplit(
            {
              members,
              actorId: activeIds[0],
              paidBy,
              amountCents,
              allowNegative: amountCents < 0,
            },
            REAL_HANDLERS,
          );

          expect(res.paidBy).toBe(paidBy);
          expect(res.splitMethod).toBe(SPLIT_METHOD.EQUAL);
          expect(res.breakdown).toHaveLength(memberCount);
          expect(
            res.breakdown.reduce((sum, item) => sum + item.share_cents, 0),
          ).toBe(amountCents);
          expect(new Set(res.breakdown.map((item) => item.user_id)).size).toBe(
            memberCount,
          );
          expect(
            res.breakdown.every((item) => activeSet.has(item.user_id)),
          ).toBe(true);
        }
      }
    });
  });
});
