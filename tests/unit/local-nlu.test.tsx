import { describe, expect, it } from "vitest";
import {
  createLocalIntentClassifier,
  damerauLevenshtein,
  fuzzyMatchVocabularyToken,
  normalizeNluTokens,
  stemNluToken,
} from "@/utils/local-nlu";
import {
  evaluateInternalReportTurn,
  makeInternalUnrecognizedReply,
} from "@/app/(app)/reports/utils/ai-report-internal";
import { generateInternalHelperTurn } from "@/components/shell/utils/ai-helper-internal";
import {
  AI_REPORT_CLIENT_MESSAGES,
  AI_REPORT_INTERNAL_OUTCOME,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
} from "@/utils/ai-report-ui-types";
import { HELPER_INTERNAL_TURN_STATUS } from "@/utils/ai-helper-ui-types";

describe("local-nlu engine", () => {
  it("stems irregular and regular tokens and computes Damerau-Levenshtein distances", () => {
    expect(stemNluToken("expenses")).toBe("expense");
    expect(stemNluToken("groceries")).toBe("grocery");
    expect(stemNluToken("paid")).toBe("pay");
    expect(stemNluToken("exporting")).toBe("export");
    expect(damerauLevenshtein("mony", "money")).toBe(1);
    expect(damerauLevenshtein("exprot", "export")).toBe(1);
    expect(damerauLevenshtein("dinner", "dinner")).toBe(0);
  });

  it("fuzzy-corrects typos against domain vocabulary without mangling numbers or short words", () => {
    const vocab = new Set(["money", "export", "pdf", "dinner", "expense"]);
    expect(fuzzyMatchVocabularyToken("mony", vocab)).toBe("money");
    expect(fuzzyMatchVocabularyToken("exprot", vocab)).toBe("export");
    expect(fuzzyMatchVocabularyToken("50", vocab)).toBe("50");
    expect(normalizeNluTokens("how much mony i got", vocab)).toContain("money");
  });

  it("classifies paraphrases regardless of word order and suppresses anti-concepts", () => {
    const classifier = createLocalIntentClassifier([
      {
        id: "PDF_EXPORT",
        examples: ["export report as pdf", "download pdf"],
        requiredConcepts: [
          ["export", "download", "save"],
          ["pdf"],
        ],
        antiConcepts: ["csv"],
      },
      {
        id: "WRITE_EXPENSE",
        examples: ["log a dinner expense", "paid for uber record it"],
        requiredConcepts: [
          ["log", "add", "record"],
          ["dinner", "uber", "expense"],
        ],
        antiConcepts: ["filter", "column"],
        moneyAmountBonus: 0.12,
      },
    ]);

    const pdf = classifier.classify("could you exprot this as a pdf please");
    expect(pdf.topIntent).toBe("PDF_EXPORT");
    expect(pdf.confidence).toBeGreaterThanOrEqual(0.75);

    const write = classifier.classify("I just paid $25 for uber, record it please");
    expect(write.topIntent).toBe("WRITE_EXPENSE");
    expect(write.hasMoneyAmount).toBe(true);
    expect(write.confidence).toBeGreaterThanOrEqual(0.75);

    const filterNotWrite = classifier.classify("add a dinner filter");
    expect(filterNotWrite.topIntent).not.toBe("WRITE_EXPENSE");
  });
});

describe("local-nlu integration in report and helper engines", () => {
  const baseSpec = {
    schemaVersion: 1 as const,
    dataset: "EXPENSE_REPORTS" as const,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [],
    metrics: [],
    filters: {},
    filterControls: [],
    sort: {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
  };

  it("catches 'export this as pdf' and typo 'how much mony i got' locally via NLU", () => {
    const pdfRes = evaluateInternalReportTurn({
      message: "export this as pdf",
      currentSpec: baseSpec,
      anchorCycleSlug: "2026-12",
      mode: "BUILDER",
    });
    expect(pdfRes.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.UNSUPPORTED);
    expect(pdfRes.assistantMessage).toMatch(/pdf/i);

    const typoMoney = evaluateInternalReportTurn({
      message: "how much mony i got",
      currentSpec: baseSpec,
      anchorCycleSlug: "2026-12",
      mode: "QUICK_CHAT",
    });
    expect(typoMoney.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
    expect(typoMoney.spec).toBeNull();
    expect(typoMoney.quickChips).toEqual([
      "Total spend this month",
      "Spend by category",
      "Spend by payer",
    ]);
  });

  it("uses human-readable sort labels and avoids duplicate 'Expenses Itemized Expenses' title", () => {
    const sorted = evaluateInternalReportTurn({
      message: "sort by highest amount",
      currentSpec: baseSpec,
      anchorCycleSlug: "2026-12",
      mode: "BUILDER",
    });
    expect(sorted.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(sorted.assistantMessage).toContain("Sorted by Amount (DESC)");
    expect(sorted.suggestedName).toBe("Itemized Expenses");

    const dinnerFilter = evaluateInternalReportTurn({
      message: "add a dinner filter",
      currentSpec: baseSpec,
      anchorCycleSlug: "2026-12",
      mode: "BUILDER",
    });
    expect(dinnerFilter.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(dinnerFilter.spec?.filters.categories).toEqual(["Dining & Social"]);
    expect(dinnerFilter.suggestedName).toBe(
      "Dining & Social Itemized Expenses",
    );
  });

  it("uses NLU fallback when cloud AI is unavailable", () => {
    const fallback = makeInternalUnrecognizedReply(baseSpec, [], {
      message: "how much mony i got",
      mode: "QUICK_CHAT",
    });
    expect(fallback.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
    expect(fallback.quickChips?.length).toBeGreaterThan(0);

    const quickOfflineCopy = makeInternalUnrecognizedReply(baseSpec, [], {
      message: "what is the weather today",
      mode: "QUICK_CHAT",
    });
    expect(quickOfflineCopy.assistantMessage).toBe(
      AI_REPORT_CLIENT_MESSAGES.OFFLINE_QUICK_CHAT_UNRECOGNIZED_MESSAGE,
    );
    expect(quickOfflineCopy.quickChips?.length).toBeGreaterThan(0);
  });

  it("catches typo-tolerant danger-zone refusals and report redirects in AI Helper", () => {
    const snapshot = {
      pageId: "dashboard" as const,
      pathname: "/dashboard",
      activeGroupId: "ALL",
      activeGroupName: "All groups",
      activeGroupStatus: "ACTIVE" as const,
      currentUserRole: "ADMIN" as const,
      cycleSlug: "2026-12",
      currency: "USD",
      isCycleLocked: false,
      visibleKpis: [],
      activeFilterSummary: null,
    };

    const danger = generateInternalHelperTurn(
      { message: "wipe all my expnses", pageSnapshot: snapshot, history: [] },
      null,
    );
    expect(danger.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(danger.result.reply.message).toMatch(/cannot be run here/i);

    const redirect = generateInternalHelperTurn(
      { message: "exprot csv report", pageSnapshot: snapshot, history: [] },
      null,
    );
    expect(redirect.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(redirect.result.reply.redirectProposal?.targetPath).toContain(
      "/reports",
    );

    const expensesLog = generateInternalHelperTurn(
      {
        message: "I paid $45 for pizza tonight, log it",
        pageSnapshot: {
          ...snapshot,
          pageId: "expenses" as const,
          pathname: "/expenses",
          activeGroupId: "11111111-1111-4111-8111-111111111111",
          activeGroupName: "Apt 4B",
        },
        history: [],
      },
      null,
    );
    expect(expensesLog.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(expensesLog.result.nextSession?.action).toBe("CREATE_EXPENSE");

    const createGroupPrefill = generateInternalHelperTurn(
      {
        message: "create a new group for Japan Trip",
        pageSnapshot: {
          ...snapshot,
          pageId: "split-groups" as const,
          pathname: "/split-groups",
        },
        history: [],
      },
      null,
    );
    expect(createGroupPrefill.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(createGroupPrefill.result.nextSession?.action).toBe("CREATE_GROUP");
    expect(createGroupPrefill.result.nextSession?.values.name).toBe(
      "Japan Trip",
    );
  });
});
