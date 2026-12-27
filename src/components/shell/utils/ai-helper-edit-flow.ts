import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import { HELPER_PAGE_REGISTRY } from "@/utils/ai-helper-page-registry";
import { validateHelperActionProposal } from "@/utils/ai-helper-proposal-validator";
import {
  formatHelperMinorUnits,
  isValidHelperIsoDate,
  makeHelperExplanation,
  matchHelperFlowOption,
  parseHelperMinorUnits,
} from "@/utils/ai-helper-shared";
import { formatMinorUnitsDecimal } from "@/utils/money";
import type {
  EditFlowAction,
  EditFlowOption,
  EditFlowPromptMeta,
  EditFlowSession,
  EditFlowStepResult,
  EditInputKind,
} from "@/utils/ai-helper-ui-types";

export type {
  EditFlowAction,
  EditFlowOption,
  EditFlowPromptMeta,
  EditFlowSession,
  EditFlowStepResult,
  EditInputKind,
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXPENSE_FIELD_OPTIONS: readonly EditFlowOption[] = [
  { label: "Merchant / Description", value: "description" },
  { label: "Amount", value: "amountCents" },
  { label: "Category", value: "category" },
  { label: "Date", value: "expenseDate" },
];

const EXPENSE_CATEGORY_OPTIONS: readonly EditFlowOption[] = [
  { label: "Groceries", value: "Groceries" },
  { label: "Housing & Utilities", value: "Housing & Utilities" },
  { label: "Dining & Social", value: "Dining & Social" },
  { label: "Travel & Fuel", value: "Travel & Fuel" },
  { label: "Supplies & Misc", value: "Supplies & Misc" },
  { label: "Entertainment", value: "Entertainment" },
  { label: "General", value: "General" },
];

const GROUP_FIELD_OPTIONS: readonly EditFlowOption[] = [
  { label: "Group Name", value: "name" },
  { label: "Split Mode", value: "splitMode" },
  { label: "Cycle Reset Day", value: "cycleResetDay" },
];

const GROUP_SPLIT_OPTIONS: readonly EditFlowOption[] = [
  { label: "Equal", value: "EQUAL" },
  { label: "Custom", value: "CUSTOM" },
];

const HANDLE_FIELD_OPTIONS: readonly EditFlowOption[] = [
  { label: "Handle Value", value: "handle" },
  { label: "Display Note", value: "displayNote" },
  { label: "Set as Default", value: "isDefault" },
];

const FLOW_TITLE: Readonly<Record<EditFlowAction, string>> = {
  EDIT_EXPENSE: "Edit expense",
  EDIT_GROUP: "Edit split group",
  EDIT_SETTLEMENT_HANDLE: "Edit settlement handle",
};

function parsePositiveMinorUnits(
  raw: string,
  currency: string | null,
): number | null {
  return parseHelperMinorUnits(raw, currency, { allowSigned: false });
}

function toEditableAmountString(
  rawCents: string,
  currency: string | null,
): string | undefined {
  const trimmed = rawCents.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const cents = Number(trimmed);
  if (!Number.isSafeInteger(cents) || cents <= 0) return undefined;
  return formatMinorUnitsDecimal(cents, currency ?? "USD");
}

function scoreMatch(haystack: string, query: string): number {
  const h = haystack.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  if (h === q) return 100;
  if (h.startsWith(q)) return 80;
  if (h.includes(q)) return 60;
  const tokens = q.split(/\s+/).filter(Boolean);
  let hits = 0;
  for (const token of tokens) {
    if (h.includes(token)) hits += 20;
  }
  return hits;
}

export function searchTopExpenses(
  query: string,
  snapshot: HelperPageSnapshotRequest,
): { matches: EditFlowOption[]; hadExactMatches: boolean } {
  const expenses = snapshot.expenses ?? [];
  const scored = expenses
    .map((exp) => {
      const amountStr = formatHelperMinorUnits(
        exp.amountCents,
        snapshot.currency,
      );
      const haystack = `${exp.description} ${amountStr} ${exp.amountCents / 100}`;
      return { exp, score: scoreMatch(haystack, query) };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const chosen =
    scored.length > 0 ? scored.map((s) => s.exp) : expenses.slice(0, 3);
  return {
    hadExactMatches: scored.length > 0,
    matches: chosen.map((exp) => ({
      label: `${exp.description} (${formatHelperMinorUnits(exp.amountCents, snapshot.currency)})`,
      value: exp.id,
    })),
  };
}

export function searchTopGroups(
  query: string,
  snapshot: HelperPageSnapshotRequest,
): { matches: EditFlowOption[]; hadExactMatches: boolean } {
  const groups = snapshot.groups ?? [];
  const scored = groups
    .map((group) => ({
      group,
      score: scoreMatch(`${group.name} ${group.status}`, query),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const chosen =
    scored.length > 0 ? scored.map((s) => s.group) : groups.slice(0, 3);
  return {
    hadExactMatches: scored.length > 0,
    matches: chosen.map((group) => ({ label: group.name, value: group.id })),
  };
}

export function searchTopHandles(
  query: string,
  snapshot: HelperPageSnapshotRequest,
): { matches: EditFlowOption[]; hadExactMatches: boolean } {
  const handles = snapshot.settlementHandles ?? [];
  const scored = handles
    .map((item) => ({
      item,
      score: scoreMatch(`${item.provider} ${item.handle}`, query),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const chosen =
    scored.length > 0 ? scored.map((s) => s.item) : handles.slice(0, 3);
  return {
    hadExactMatches: scored.length > 0,
    matches: chosen.map((item) => ({
      label: `${item.provider} ${item.handle}`,
      value: item.id,
    })),
  };
}

export function detectEditFlowIntent(
  message: string,
  pageId: string,
): EditFlowAction | null {
  const norm = message.trim().toLowerCase();
  if (!norm) return null;
  const politePrefix =
    "(?:(?:please|can\\s+you|could\\s+you|would\\s+you|help\\s+me|i\\s+want\\s+to|i\\s+need\\s+to)\\s+(?:help\\s+me\\s+)?)?";
  const editVerb = "(?:edit|update|modify|change|fix)";
  if (
    pageId === "expenses" &&
    (new RegExp(
      `^${politePrefix}${editVerb}\\s+(?:(?:an?|the|my|existing|this|that)\\s+)?(?:[\\w-]+\\s+){0,4}(?:expense|amount|category|description|merchant|name|date|ride|dinner|lunch|coffee|breakfast|bill)\\b`,
    ).test(norm) ||
      /\bwrong\s+(?:amount|category|description|name|date)\b/i.test(norm))
  ) {
    return "EDIT_EXPENSE";
  }
  if (
    pageId === "split-groups" &&
    new RegExp(
      `^${politePrefix}(?:${editVerb}|rename)\\s+(?:(?:an?|the|my|existing|archived)\\s+)?(?:[\\w-]+\\s+){0,3}(?:split\\s+)?group\\b`,
    ).test(norm)
  ) {
    return "EDIT_GROUP";
  }
  if (
    pageId === "settings" &&
    new RegExp(
      `^${politePrefix}${editVerb}\\s+(?:(?:an?|the|my|existing)\\s+)?(?:settlement\\s+|payout\\s+)?handle\\b`,
    ).test(norm)
  ) {
    return "EDIT_SETTLEMENT_HANDLE";
  }
  return null;
}

function makeStepMeta(
  action: EditFlowAction,
  stepIndex: number,
  totalSteps: number,
  fieldLabel: string,
  inputKind: EditInputKind,
  extra?: Partial<
    Pick<
      EditFlowPromptMeta,
      | "options"
      | "placeholder"
      | "min"
      | "max"
      | "step"
      | "switchLabel"
      | "defaultValue"
    >
  >,
): EditFlowPromptMeta {
  return {
    action,
    flowTitle: FLOW_TITLE[action],
    stepIndex,
    totalSteps,
    fieldLabel,
    inputKind,
    ...extra,
  };
}

function invalidEditStepReply(
  session: EditFlowSession,
  meta: EditFlowPromptMeta,
  expected: string,
): EditFlowStepResult {
  return {
    reply: makeHelperExplanation(
      `Please check ${meta.fieldLabel}. ${expected}. Would you like to exit this guided form? Click Cancel or type "exit" to return to chat.`,
    ),
    nextSession: session,
    promptMeta: meta,
  };
}

function buildExpenseFieldMeta(
  action: EditFlowAction,
  fieldValue: string,
  defaultValue?: string,
): EditFlowPromptMeta {
  if (fieldValue === "amountCents") {
    return makeStepMeta(action, 3, 4, "New amount", "amount", {
      placeholder: "42.50",
      step: "0.01",
      min: 0.01,
      defaultValue,
    });
  }
  if (fieldValue === "category") {
    return makeStepMeta(action, 3, 4, "New category", "select", {
      options: [...EXPENSE_CATEGORY_OPTIONS],
      placeholder: "Select a category",
      defaultValue,
    });
  }
  if (fieldValue === "expenseDate") {
    return makeStepMeta(action, 3, 4, "New date", "date", { defaultValue });
  }
  return makeStepMeta(action, 3, 4, "New description", "text", {
    placeholder: "Enter updated merchant or description",
    defaultValue,
  });
}

function buildGroupFieldMeta(
  action: EditFlowAction,
  fieldValue: string,
  defaultValue?: string,
): EditFlowPromptMeta {
  if (fieldValue === "splitMode") {
    return makeStepMeta(action, 3, 4, "New split mode", "segmented", {
      options: [...GROUP_SPLIT_OPTIONS],
      defaultValue: defaultValue ?? "EQUAL",
    });
  }
  if (fieldValue === "cycleResetDay") {
    return makeStepMeta(action, 3, 4, "New cycle reset day", "number", {
      min: 1,
      max: 28,
      step: "1",
      placeholder: "1 to 28",
      defaultValue,
    });
  }
  return makeStepMeta(action, 3, 4, "New group name", "text", {
    placeholder: "Enter new group name",
    defaultValue,
  });
}

function buildHandleFieldMeta(
  action: EditFlowAction,
  fieldValue: string,
  fieldLabel: string,
  defaultValue?: string,
): EditFlowPromptMeta {
  if (fieldValue === "isDefault") {
    return makeStepMeta(action, 3, 4, "Default handle", "switch", {
      switchLabel: "Use as default handle",
      defaultValue: defaultValue ?? "true",
    });
  }
  return makeStepMeta(action, 3, 4, fieldLabel, "text", {
    placeholder: fieldValue === "handle" ? "@name or account" : "Short note",
    defaultValue,
  });
}

function resolveFieldOption(
  partialValues: Record<string, string>,
  options: readonly EditFlowOption[],
): EditFlowOption | null {
  const explicit = partialValues.field?.trim();
  if (explicit) {
    const matched = matchHelperFlowOption(explicit, options);
    if (matched) return matched;
  }
  for (const option of options) {
    const val = partialValues[option.value];
    if (typeof val === "string" && val.trim().length > 0) {
      return option;
    }
  }
  return null;
}

export function startEditFlow(
  action: EditFlowAction,
  snapshot: HelperPageSnapshotRequest,
): EditFlowStepResult {
  if (action === "EDIT_EXPENSE") {
    if (snapshot.activeGroupStatus === "ARCHIVED") {
      return {
        reply: makeHelperExplanation(
          "This group is archived and read-only, so expenses cannot be edited right now.",
        ),
        nextSession: null,
        promptMeta: null,
      };
    }
    if (!snapshot.activeGroupId || !UUID_RE.test(snapshot.activeGroupId)) {
      return {
        reply: makeHelperExplanation(
          "Select a specific split group first so I know which expense to edit.",
        ),
        nextSession: null,
        promptMeta: null,
      };
    }
    if (snapshot.isCycleLocked) {
      return {
        reply: makeHelperExplanation(
          "This billing cycle is locked, so existing expenses cannot be edited directly. Add an expense adjustment instead.",
        ),
        nextSession: null,
        promptMeta: null,
      };
    }
    if (!snapshot.expenses || snapshot.expenses.length === 0) {
      return {
        reply: makeHelperExplanation(
          "There are no expenses in this view to edit yet.",
        ),
        nextSession: null,
        promptMeta: null,
      };
    }
    const meta = makeStepMeta(action, 0, 4, "Search expense", "text", {
      placeholder: "Name, category, or amount",
    });
    return {
      reply: makeHelperExplanation(
        "Which expense would you like to edit? Type a name, category, or amount to search.",
      ),
      nextSession: {
        action,
        pageId: snapshot.pageId,
        stepIndex: 0,
        values: {},
      },
      promptMeta: meta,
    };
  }

  if (action === "EDIT_GROUP") {
    if (snapshot.currentUserRole === "MEMBER") {
      return {
        reply: makeHelperExplanation(
          "Only a group Admin can edit or rename split group settings.",
        ),
        nextSession: null,
        promptMeta: null,
      };
    }
    if (!snapshot.groups || snapshot.groups.length === 0) {
      return {
        reply: makeHelperExplanation(
          "There are no split groups available to edit yet.",
        ),
        nextSession: null,
        promptMeta: null,
      };
    }
    const meta = makeStepMeta(action, 0, 4, "Search group", "text", {
      placeholder: "Type a group name",
    });
    return {
      reply: makeHelperExplanation(
        "Which split group would you like to edit? Type a group name to search.",
      ),
      nextSession: {
        action,
        pageId: snapshot.pageId,
        stepIndex: 0,
        values: {},
      },
      promptMeta: meta,
    };
  }

  if (!snapshot.settlementHandles || snapshot.settlementHandles.length === 0) {
    return {
      reply: makeHelperExplanation(
        "There are no settlement handles saved yet. Try adding one first.",
      ),
      nextSession: null,
      promptMeta: null,
    };
  }
  const meta = makeStepMeta(action, 0, 4, "Search handle", "text", {
    placeholder: "Provider or handle",
  });
  return {
    reply: makeHelperExplanation(
      "Which settlement handle would you like to edit? Type a provider or handle to search.",
    ),
    nextSession: { action, pageId: snapshot.pageId, stepIndex: 0, values: {} },
    promptMeta: meta,
  };
}

export function hydrateEditFlow(
  action: EditFlowAction,
  partialValues: Record<string, string>,
  snapshot: HelperPageSnapshotRequest,
): EditFlowStepResult {
  const started = startEditFlow(action, snapshot);
  if (!started.nextSession) {
    return started;
  }

  if (action === "EDIT_EXPENSE") {
    const rawId = partialValues.expenseId?.trim() ?? "";
    const expense = (snapshot.expenses ?? []).find((item) => item.id === rawId);
    if (!expense) {
      return started;
    }
    const expenseLabel = `${expense.description} (${formatHelperMinorUnits(expense.amountCents, snapshot.currency)})`;
    const resolvedGroupId =
      (snapshot.activeGroupId && UUID_RE.test(snapshot.activeGroupId)
        ? snapshot.activeGroupId
        : undefined) ??
      (expense.groupId && UUID_RE.test(expense.groupId)
        ? expense.groupId
        : undefined);
    const baseValues: Record<string, string> = {
      expenseId: expense.id,
      expenseLabel,
      ...(resolvedGroupId ? { groupId: resolvedGroupId } : {}),
    };
    const field = resolveFieldOption(partialValues, EXPENSE_FIELD_OPTIONS);
    if (!field) {
      return {
        reply: makeHelperExplanation(
          `Editing ${expenseLabel}. Which field would you like to change?`,
        ),
        nextSession: {
          action,
          pageId: snapshot.pageId,
          stepIndex: 2,
          values: baseValues,
        },
        promptMeta: makeStepMeta(action, 2, 4, "Field to update", "select", {
          options: [...EXPENSE_FIELD_OPTIONS],
          placeholder: "Select a field",
        }),
      };
    }
    const rawExplicitValue = partialValues.value?.trim();
    const rawFieldValue = partialValues[field.value]?.trim();
    const defaultValue =
      field.value === "amountCents"
        ? rawExplicitValue ||
          (rawFieldValue
            ? toEditableAmountString(rawFieldValue, snapshot.currency)
            : undefined)
        : rawExplicitValue || rawFieldValue || undefined;
    const values: Record<string, string> = {
      ...baseValues,
      field: field.value,
      fieldLabel: field.label,
    };
    return {
      reply: makeHelperExplanation(`Enter the new value for ${field.label}.`),
      nextSession: { action, pageId: snapshot.pageId, stepIndex: 3, values },
      promptMeta: buildExpenseFieldMeta(action, field.value, defaultValue),
    };
  }

  if (action === "EDIT_GROUP") {
    const rawId = partialValues.groupId?.trim() ?? "";
    const group = (snapshot.groups ?? []).find((item) => item.id === rawId);
    if (!group) {
      return started;
    }
    const baseValues: Record<string, string> = {
      groupId: group.id,
      groupLabel: group.name,
    };
    const field = resolveFieldOption(partialValues, GROUP_FIELD_OPTIONS);
    if (!field) {
      return {
        reply: makeHelperExplanation(
          `Editing ${group.name}. Which field would you like to update?`,
        ),
        nextSession: {
          action,
          pageId: snapshot.pageId,
          stepIndex: 2,
          values: baseValues,
        },
        promptMeta: makeStepMeta(action, 2, 4, "Field to update", "select", {
          options: [...GROUP_FIELD_OPTIONS],
          placeholder: "Select a field",
        }),
      };
    }
    const defaultValue =
      partialValues.value?.trim() ||
      partialValues[field.value]?.trim() ||
      undefined;
    const values: Record<string, string> = {
      ...baseValues,
      field: field.value,
      fieldLabel: field.label,
    };
    return {
      reply: makeHelperExplanation(`Choose the new value for ${field.label}.`),
      nextSession: { action, pageId: snapshot.pageId, stepIndex: 3, values },
      promptMeta: buildGroupFieldMeta(action, field.value, defaultValue),
    };
  }

  const rawId = partialValues.handleId?.trim() ?? "";
  const handle = (snapshot.settlementHandles ?? []).find(
    (item) => item.id === rawId,
  );
  if (!handle) {
    return started;
  }
  const handleLabel = `${handle.provider} ${handle.handle}`;
  const baseValues: Record<string, string> = {
    handleId: handle.id,
    handleLabel,
  };
  const field = resolveFieldOption(partialValues, HANDLE_FIELD_OPTIONS);
  if (!field) {
    return {
      reply: makeHelperExplanation(
        `Editing ${handleLabel}. Which field would you like to update?`,
      ),
      nextSession: {
        action,
        pageId: snapshot.pageId,
        stepIndex: 2,
        values: baseValues,
      },
      promptMeta: makeStepMeta(action, 2, 4, "Field to update", "select", {
        options: [...HANDLE_FIELD_OPTIONS],
        placeholder: "Select a field",
      }),
    };
  }
  const defaultValue =
    partialValues.value?.trim() ||
    partialValues[field.value]?.trim() ||
    undefined;
  const values: Record<string, string> = {
    ...baseValues,
    field: field.value,
    fieldLabel: field.label,
  };
  return {
    reply: makeHelperExplanation(`Enter the new value for ${field.label}.`),
    nextSession: { action, pageId: snapshot.pageId, stepIndex: 3, values },
    promptMeta: buildHandleFieldMeta(
      action,
      field.value,
      field.label,
      defaultValue,
    ),
  };
}

function finalizeEditProposal(
  actionType: "UPDATE_EXPENSE" | "UPDATE_GROUP" | "UPDATE_SETTLEMENT_HANDLE",
  snapshot: HelperPageSnapshotRequest,
  rawPayload: Record<string, unknown>,
  previewFields: Array<{ label: string; value: string }>,
  message: string,
): EditFlowStepResult {
  const validation = validateHelperActionProposal({
    currentPageId: snapshot.pageId,
    actionType,
    rawPayload,
    previewFields,
    activeGroupId: snapshot.activeGroupId,
    cycleSlug: snapshot.cycleSlug,
  });
  if (!validation.ok) {
    return {
      reply: makeHelperExplanation(
        "I could not build a valid update proposal from those details. Please try again.",
      ),
      nextSession: null,
      promptMeta: null,
    };
  }
  const entry = HELPER_PAGE_REGISTRY[snapshot.pageId];
  return {
    reply: {
      kind: "ACTION_PROPOSAL",
      message,
      capabilities: [],
      followUpChips: [...entry.quickChips],
      actionProposal: {
        actionType: validation.proposal.actionType,
        title: validation.proposal.title,
        targetMethod: validation.proposal.targetMethod,
        targetEndpoint: validation.proposal.targetEndpoint,
        confirmLabel: validation.proposal.confirmLabel,
        payloadJson: validation.proposal.payloadJson,
      },
      actionPreviewFields: validation.proposal.previewFields,
      redirectProposal: null,
    },
    nextSession: null,
    promptMeta: null,
  };
}

export function advanceEditFlow(
  session: EditFlowSession,
  input: string,
  snapshot: HelperPageSnapshotRequest,
): EditFlowStepResult {
  const trimmed = input.trim();
  if (
    /^(cancel(?:\s+edit)?|stop|exit|never\s*mind|forget\s+it|abort)$/i.test(
      trimmed,
    )
  ) {
    return {
      reply: makeHelperExplanation(
        "Cancelled. What would you like to do next?",
      ),
      nextSession: null,
      promptMeta: null,
    };
  }

  if (session.action === "EDIT_EXPENSE") {
    if (session.stepIndex === 0) {
      const { matches, hadExactMatches } = searchTopExpenses(trimmed, snapshot);
      const next: EditFlowSession = {
        ...session,
        stepIndex: 1,
        values: { ...session.values, query: trimmed },
      };
      const msg = hadExactMatches
        ? "Choose the expense you want to update from the top matches."
        : "Nothing matched that search directly. Here are up to 3 recent expenses instead.";
      return {
        reply: makeHelperExplanation(msg),
        nextSession: next,
        promptMeta: makeStepMeta(
          session.action,
          1,
          4,
          "Choose expense",
          "select",
          { options: matches, placeholder: "Select an expense" },
        ),
      };
    }
    if (session.stepIndex === 1) {
      const options = searchTopExpenses(
        session.values.query ?? "",
        snapshot,
      ).matches;
      const meta = makeStepMeta(
        session.action,
        1,
        4,
        "Choose expense",
        "select",
        { options, placeholder: "Select an expense" },
      );
      const trimmedPrefix = trimmed.split(" (")[0]?.trim().toLowerCase() ?? "";
      const picked =
        matchHelperFlowOption(trimmed, options) ??
        (trimmedPrefix.length >= 2
          ? (options.find(
              (opt) =>
                (opt.label.split(" (")[0]?.trim().toLowerCase() ?? "") ===
                trimmedPrefix,
            ) ?? null)
          : null);
      if (!picked) {
        return invalidEditStepReply(
          session,
          meta,
          "Choose one of the listed expenses",
        );
      }
      const next: EditFlowSession = {
        ...session,
        stepIndex: 2,
        values: {
          ...session.values,
          expenseId: picked.value,
          expenseLabel: picked.label,
        },
      };
      return {
        reply: makeHelperExplanation("Which field would you like to change?"),
        nextSession: next,
        promptMeta: makeStepMeta(
          session.action,
          2,
          4,
          "Field to update",
          "select",
          {
            options: [...EXPENSE_FIELD_OPTIONS],
            placeholder: "Select a field",
          },
        ),
      };
    }
    if (session.stepIndex === 2) {
      const meta = makeStepMeta(
        session.action,
        2,
        4,
        "Field to update",
        "select",
        { options: [...EXPENSE_FIELD_OPTIONS], placeholder: "Select a field" },
      );
      const field = matchHelperFlowOption(trimmed, EXPENSE_FIELD_OPTIONS);
      if (!field) {
        return invalidEditStepReply(
          session,
          meta,
          "Choose a field to update: Merchant / Description, Amount, Category, or Date",
        );
      }
      const next: EditFlowSession = {
        ...session,
        stepIndex: 3,
        values: {
          ...session.values,
          field: field.value,
          fieldLabel: field.label,
        },
      };
      return {
        reply: makeHelperExplanation(`Enter the new value for ${field.label}.`),
        nextSession: next,
        promptMeta: buildExpenseFieldMeta(session.action, field.value),
      };
    }
    const fieldKey = session.values.field ?? "description";
    const groupId = session.values.groupId || snapshot.activeGroupId || "";
    const finalizeSnapshot =
      snapshot.activeGroupId && UUID_RE.test(snapshot.activeGroupId)
        ? snapshot
        : UUID_RE.test(groupId)
          ? { ...snapshot, activeGroupId: groupId }
          : snapshot;
    const expenseId = session.values.expenseId ?? "";
    const targetLabel = session.values.expenseLabel ?? expenseId;
    if (fieldKey === "amountCents") {
      const minor = parsePositiveMinorUnits(trimmed, snapshot.currency);
      if (minor === null) {
        return invalidEditStepReply(
          session,
          buildExpenseFieldMeta(session.action, "amountCents"),
          "Enter a positive amount such as 42.50",
        );
      }
      return finalizeEditProposal(
        "UPDATE_EXPENSE",
        finalizeSnapshot,
        { groupId, expenseId, amountCents: minor },
        [
          { label: "Expense", value: targetLabel },
          {
            label: "New Amount",
            value: formatHelperMinorUnits(minor, snapshot.currency),
          },
        ],
        "Review this expense update and confirm to save it.",
      );
    }
    if (fieldKey === "category") {
      const cat = matchHelperFlowOption(trimmed, EXPENSE_CATEGORY_OPTIONS);
      if (!cat) {
        return invalidEditStepReply(
          session,
          buildExpenseFieldMeta(session.action, "category"),
          "Choose one of the listed categories",
        );
      }
      return finalizeEditProposal(
        "UPDATE_EXPENSE",
        finalizeSnapshot,
        { groupId, expenseId, category: cat.value },
        [
          { label: "Expense", value: targetLabel },
          { label: "New Category", value: cat.label },
        ],
        "Review this expense update and confirm to save it.",
      );
    }
    if (fieldKey === "expenseDate") {
      if (!isValidHelperIsoDate(trimmed)) {
        return invalidEditStepReply(
          session,
          buildExpenseFieldMeta(session.action, "expenseDate"),
          "Pick a valid date in YYYY-MM-DD format",
        );
      }
      return finalizeEditProposal(
        "UPDATE_EXPENSE",
        finalizeSnapshot,
        { groupId, expenseId, expenseDate: trimmed },
        [
          { label: "Expense", value: targetLabel },
          { label: "New Date", value: trimmed },
        ],
        "Review this expense update and confirm to save it.",
      );
    }
    if (trimmed.length < 1 || trimmed.length > 120) {
      return invalidEditStepReply(
        session,
        buildExpenseFieldMeta(session.action, "description"),
        "Enter a description between 1 and 120 characters",
      );
    }
    return finalizeEditProposal(
      "UPDATE_EXPENSE",
      finalizeSnapshot,
      { groupId, expenseId, description: trimmed },
      [
        { label: "Expense", value: targetLabel },
        { label: "New Description", value: trimmed },
      ],
      "Review this expense update and confirm to save it.",
    );
  }

  if (session.action === "EDIT_GROUP") {
    if (session.stepIndex === 0) {
      const { matches, hadExactMatches } = searchTopGroups(trimmed, snapshot);
      const next: EditFlowSession = {
        ...session,
        stepIndex: 1,
        values: { ...session.values, query: trimmed },
      };
      const msg = hadExactMatches
        ? "Choose the split group you want to edit."
        : "Nothing matched that search directly. Here are up to 3 groups instead.";
      return {
        reply: makeHelperExplanation(msg),
        nextSession: next,
        promptMeta: makeStepMeta(
          session.action,
          1,
          4,
          "Choose group",
          "select",
          { options: matches, placeholder: "Select a group" },
        ),
      };
    }
    if (session.stepIndex === 1) {
      const options = searchTopGroups(
        session.values.query ?? "",
        snapshot,
      ).matches;
      const meta = makeStepMeta(
        session.action,
        1,
        4,
        "Choose group",
        "select",
        { options, placeholder: "Select a group" },
      );
      const picked = matchHelperFlowOption(trimmed, options);
      if (!picked) {
        return invalidEditStepReply(
          session,
          meta,
          "Choose one of the listed groups",
        );
      }
      const next: EditFlowSession = {
        ...session,
        stepIndex: 2,
        values: {
          ...session.values,
          groupId: picked.value,
          groupLabel: picked.label,
        },
      };
      return {
        reply: makeHelperExplanation("Which field would you like to update?"),
        nextSession: next,
        promptMeta: makeStepMeta(
          session.action,
          2,
          4,
          "Field to update",
          "select",
          { options: [...GROUP_FIELD_OPTIONS], placeholder: "Select a field" },
        ),
      };
    }
    if (session.stepIndex === 2) {
      const meta = makeStepMeta(
        session.action,
        2,
        4,
        "Field to update",
        "select",
        { options: [...GROUP_FIELD_OPTIONS], placeholder: "Select a field" },
      );
      const field = matchHelperFlowOption(trimmed, GROUP_FIELD_OPTIONS);
      if (!field) {
        return invalidEditStepReply(
          session,
          meta,
          "Choose Group Name, Split Mode, or Cycle Reset Day",
        );
      }
      const next: EditFlowSession = {
        ...session,
        stepIndex: 3,
        values: {
          ...session.values,
          field: field.value,
          fieldLabel: field.label,
        },
      };
      return {
        reply: makeHelperExplanation(
          `Choose the new value for ${field.label}.`,
        ),
        nextSession: next,
        promptMeta: buildGroupFieldMeta(session.action, field.value),
      };
    }
    const fieldKey = session.values.field ?? "name";
    const groupId = session.values.groupId ?? "";
    const groupLabel = session.values.groupLabel ?? groupId;
    if (fieldKey === "splitMode") {
      const mode = matchHelperFlowOption(trimmed, GROUP_SPLIT_OPTIONS);
      if (!mode) {
        return invalidEditStepReply(
          session,
          buildGroupFieldMeta(session.action, "splitMode"),
          "Choose Equal or Custom",
        );
      }
      return finalizeEditProposal(
        "UPDATE_GROUP",
        snapshot,
        { groupId, splitMode: mode.value },
        [
          { label: "Group", value: groupLabel },
          { label: "Split Mode", value: mode.label },
        ],
        "Review this group update and confirm to save it.",
      );
    }
    if (fieldKey === "cycleResetDay") {
      const day = /^\d{1,2}$/.test(trimmed) ? Number(trimmed) : NaN;
      if (!Number.isInteger(day) || day < 1 || day > 28) {
        return invalidEditStepReply(
          session,
          buildGroupFieldMeta(session.action, "cycleResetDay"),
          "Enter a whole number between 1 and 28",
        );
      }
      return finalizeEditProposal(
        "UPDATE_GROUP",
        snapshot,
        { groupId, cycleResetDay: day },
        [
          { label: "Group", value: groupLabel },
          { label: "Cycle Reset Day", value: String(day) },
        ],
        "Review this group update and confirm to save it.",
      );
    }
    if (trimmed.length < 1 || trimmed.length > 120) {
      return invalidEditStepReply(
        session,
        buildGroupFieldMeta(session.action, "name"),
        "Enter a group name between 1 and 120 characters",
      );
    }
    return finalizeEditProposal(
      "UPDATE_GROUP",
      snapshot,
      { groupId, name: trimmed },
      [
        { label: "Group", value: groupLabel },
        { label: "New Name", value: trimmed },
      ],
      "Review this group update and confirm to save it.",
    );
  }

  if (session.stepIndex === 0) {
    const { matches, hadExactMatches } = searchTopHandles(trimmed, snapshot);
    const next: EditFlowSession = {
      ...session,
      stepIndex: 1,
      values: { ...session.values, query: trimmed },
    };
    const msg = hadExactMatches
      ? "Choose the settlement handle you want to update."
      : "Nothing matched that search directly. Here are up to 3 saved handles instead.";
    return {
      reply: makeHelperExplanation(msg),
      nextSession: next,
      promptMeta: makeStepMeta(
        session.action,
        1,
        4,
        "Choose handle",
        "select",
        { options: matches, placeholder: "Select a handle" },
      ),
    };
  }
  if (session.stepIndex === 1) {
    const options = searchTopHandles(
      session.values.query ?? "",
      snapshot,
    ).matches;
    const meta = makeStepMeta(session.action, 1, 4, "Choose handle", "select", {
      options,
      placeholder: "Select a handle",
    });
    const picked = matchHelperFlowOption(trimmed, options);
    if (!picked) {
      return invalidEditStepReply(
        session,
        meta,
        "Choose one of the listed handles",
      );
    }
    const next: EditFlowSession = {
      ...session,
      stepIndex: 2,
      values: {
        ...session.values,
        handleId: picked.value,
        handleLabel: picked.label,
      },
    };
    return {
      reply: makeHelperExplanation("Which field would you like to update?"),
      nextSession: next,
      promptMeta: makeStepMeta(
        session.action,
        2,
        4,
        "Field to update",
        "select",
        { options: [...HANDLE_FIELD_OPTIONS], placeholder: "Select a field" },
      ),
    };
  }
  if (session.stepIndex === 2) {
    const meta = makeStepMeta(
      session.action,
      2,
      4,
      "Field to update",
      "select",
      { options: [...HANDLE_FIELD_OPTIONS], placeholder: "Select a field" },
    );
    const field = matchHelperFlowOption(trimmed, HANDLE_FIELD_OPTIONS);
    if (!field) {
      return invalidEditStepReply(
        session,
        meta,
        "Choose Handle Value, Display Note, or Set as Default",
      );
    }
    const next: EditFlowSession = {
      ...session,
      stepIndex: 3,
      values: {
        ...session.values,
        field: field.value,
        fieldLabel: field.label,
      },
    };
    return {
      reply: makeHelperExplanation(`Enter the new value for ${field.label}.`),
      nextSession: next,
      promptMeta: buildHandleFieldMeta(
        session.action,
        field.value,
        field.label,
      ),
    };
  }
  const fieldKey = session.values.field ?? "handle";
  const handleId = session.values.handleId ?? "";
  const handleLabel = session.values.handleLabel ?? handleId;
  if (fieldKey === "isDefault") {
    const isDefault = /^(true|yes|on|enable|enabled)$/i.test(trimmed);
    return finalizeEditProposal(
      "UPDATE_SETTLEMENT_HANDLE",
      snapshot,
      { handleId, isDefault },
      [
        { label: "Handle", value: handleLabel },
        { label: "Default", value: isDefault ? "Yes" : "No" },
      ],
      "Review this handle update and confirm to save it.",
    );
  }
  if (trimmed.length < 1 || trimmed.length > 120) {
    return invalidEditStepReply(
      session,
      makeStepMeta(
        session.action,
        3,
        4,
        session.values.fieldLabel ?? "Value",
        "text",
        { placeholder: "Enter value" },
      ),
      "Enter a value between 1 and 120 characters",
    );
  }
  const payload =
    fieldKey === "displayNote"
      ? { handleId, displayNote: trimmed }
      : { handleId, handle: trimmed };
  return finalizeEditProposal(
    "UPDATE_SETTLEMENT_HANDLE",
    snapshot,
    payload,
    [
      { label: "Handle", value: handleLabel },
      { label: session.values.fieldLabel ?? "Value", value: trimmed },
    ],
    "Review this handle update and confirm to save it.",
  );
}
