import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isHelperLiveCooldownActive,
  probeLiveAi,
  resetHelperLiveCooldown,
  sendHelperChatMessage,
  type HelperCooldownState,
} from "@/components/shell/utils/ai-helper-client";
import { generateInternalHelperTurn } from "@/components/shell/utils/ai-helper-internal";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import {
  HELPER_INTERNAL_TURN_STATUS,
  type GuidedFlowSession,
} from "@/utils/ai-helper-ui-types";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const SECOND_GROUP_ID = "22222222-2222-4222-8222-222222222222";
const EXPENSE_DINNER_ID = "33333333-3333-4333-8333-333333333333";
const EXPENSE_UBER_ID = "44444444-4444-4444-8444-444444444444";
const EXPENSE_COFFEE_ID = "55555555-5555-4555-8555-555555555555";
const SETTLEMENT_PENDING_ID = "66666666-6666-4666-8666-666666666666";
const HANDLE_VENMO_ID = "77777777-7777-4777-8777-777777777777";
const BASE_NOW = 1_766_392_202_000;

type PersonaId =
  | "P01_IMPATIENT_COMMUTER"
  | "P02_ACCOUNTANT_TREASURER"
  | "P03_FIRST_TIME_EXPLORER"
  | "P04_TRIP_ORGANIZER"
  | "P05_INDECISIVE_EDITOR"
  | "P06_ADVERSARIAL_EDGE"
  | "P07_OFFLINE_TRAVELER"
  | "P08_POWER_USER"
  | "P09_EMPTY_LOCKED_ARCHIVED"
  | "P10_NATURAL_COLLOQUIAL";

type SnapshotFixtureKey =
  | "expensesDefault"
  | "expensesPopulated"
  | "expensesEmpty"
  | "expensesLocked"
  | "expensesArchived"
  | "expensesNoGroup"
  | "expensesMember"
  | "expensesEur"
  | "expensesGbp"
  | "expensesIdr"
  | "dashboardPending"
  | "dashboardMember"
  | "dashboardArchived"
  | "splitGroupsDefault"
  | "splitGroupsMember"
  | "splitGroupsArchived"
  | "settingsDefault"
  | "settingsPopulated"
  | "reportsDefault";

type Mode =
  | "internal"
  | "retweak"
  | "offline503"
  | "offlineCooldown"
  | "offlineNetwork"
  | "probeBackoff";

interface PersonaExpectation {
  status?: "HANDLED" | "UNRECOGNIZED" | "OUT_OF_SCOPE";
  kind?: "EXPLANATION" | "ACTION_PROPOSAL" | "REDIRECT_PROPOSAL";
  notKind?: "ACTION_PROPOSAL" | "REDIRECT_PROPOSAL" | "EXPLANATION";
  actionType?: string;
  sessionAction?: string;
  sessionNull?: boolean;
  amountCents?: number;
  amountUndefined?: boolean;
  category?: string;
  expenseDate?: string;
  expenseDateAbsent?: boolean;
  descriptionContains?: string;
  redirectPageId?: HelperPageSnapshotRequest["pageId"] | "reports";
  messageContains?: string;
  notGenericFallback?: boolean;
  blockDangerZone?: boolean;
  responseSource?: "INTERNAL" | "GEMINI";
  fallbackReason?:
    | "OFFLINE"
    | "NETWORK_ERROR"
    | "TIMEOUT"
    | "UPSTREAM_UNAVAILABLE";
  preserveCooldownMs?: number;
  consecutiveFailures?: number;
  probeOk?: boolean;
  fetchNotCalled?: boolean;
}

interface PersonaCase {
  id: string;
  persona: PersonaId;
  input: string;
  snapshot: SnapshotFixtureKey;
  mode?: Mode;
  session?: GuidedFlowSession | null;
  expect: PersonaExpectation;
}

const GENERIC_FALLBACK_TEXT =
  "I did not catch that request. Try asking about a specific part of this page, or start an add or edit action.";

function makeSnapshot(
  overrides: Partial<HelperPageSnapshotRequest>,
): HelperPageSnapshotRequest {
  const pageId = overrides.pageId ?? "expenses";
  return {
    pageId,
    pathname: overrides.pathname ?? `/${pageId}`,
    activeGroupId: GROUP_ID,
    activeGroupName: "Household",
    activeGroupStatus: "ACTIVE",
    currentUserRole: "ADMIN",
    currency: "USD",
    cycleSlug: "2026-12",
    isCycleLocked: false,
    visibleKpis: [],
    activeFilterSummary: null,
    expenses: [],
    groups: [],
    settlements: [],
    settlementHandles: [],
    ...overrides,
  };
}

const POPULATED_EXPENSES: HelperPageSnapshotRequest["expenses"] = [
  {
    id: EXPENSE_DINNER_ID,
    groupId: GROUP_ID,
    description: "Team Dinner",
    amountCents: 12050,
  },
  {
    id: EXPENSE_UBER_ID,
    groupId: GROUP_ID,
    description: "Uber Ride",
    amountCents: 2450,
  },
  {
    id: EXPENSE_COFFEE_ID,
    groupId: GROUP_ID,
    description: "Morning Coffee",
    amountCents: 650,
  },
];

const POPULATED_GROUPS = [
  { id: GROUP_ID, name: "Household", status: "ACTIVE" },
  { id: SECOND_GROUP_ID, name: "Bali Trip", status: "ACTIVE" },
] as HelperPageSnapshotRequest["groups"];

const PENDING_SETTLEMENTS = [
  {
    id: SETTLEMENT_PENDING_ID,
    groupId: GROUP_ID,
    amountCents: 4500,
    status: "PENDING_CONFIRMATION",
  },
] as HelperPageSnapshotRequest["settlements"];

const POPULATED_HANDLES = [
  {
    id: HANDLE_VENMO_ID,
    provider: "VENMO",
    handle: "@alex-split",
  },
] as HelperPageSnapshotRequest["settlementHandles"];

const SNAPSHOTS: Record<SnapshotFixtureKey, HelperPageSnapshotRequest> = {
  expensesDefault: makeSnapshot({ pageId: "expenses" }),
  expensesPopulated: makeSnapshot({
    pageId: "expenses",
    expenses: POPULATED_EXPENSES,
    groups: POPULATED_GROUPS,
  }),
  expensesEmpty: makeSnapshot({ pageId: "expenses", expenses: [] }),
  expensesLocked: makeSnapshot({
    pageId: "expenses",
    isCycleLocked: true,
    expenses: POPULATED_EXPENSES,
  }),
  expensesArchived: makeSnapshot({
    pageId: "expenses",
    activeGroupStatus: "ARCHIVED",
    expenses: POPULATED_EXPENSES,
  }),
  expensesNoGroup: makeSnapshot({
    pageId: "expenses",
    activeGroupId: null,
    activeGroupName: null,
  }),
  expensesMember: makeSnapshot({
    pageId: "expenses",
    currentUserRole: "MEMBER",
    expenses: POPULATED_EXPENSES,
  }),
  expensesEur: makeSnapshot({ pageId: "expenses", currency: "EUR" }),
  expensesGbp: makeSnapshot({ pageId: "expenses", currency: "GBP" }),
  expensesIdr: makeSnapshot({ pageId: "expenses", currency: "IDR" }),
  dashboardPending: makeSnapshot({
    pageId: "dashboard",
    settlements: PENDING_SETTLEMENTS,
    groups: POPULATED_GROUPS,
  }),
  dashboardMember: makeSnapshot({
    pageId: "dashboard",
    currentUserRole: "MEMBER",
    settlements: PENDING_SETTLEMENTS,
  }),
  dashboardArchived: makeSnapshot({
    pageId: "dashboard",
    activeGroupStatus: "ARCHIVED",
    settlements: PENDING_SETTLEMENTS,
  }),
  splitGroupsDefault: makeSnapshot({
    pageId: "split-groups",
    groups: POPULATED_GROUPS,
  }),
  splitGroupsMember: makeSnapshot({
    pageId: "split-groups",
    currentUserRole: "MEMBER",
    groups: POPULATED_GROUPS,
  }),
  splitGroupsArchived: makeSnapshot({
    pageId: "split-groups",
    activeGroupStatus: "ARCHIVED",
    groups: POPULATED_GROUPS,
  }),
  settingsDefault: makeSnapshot({ pageId: "settings" }),
  settingsPopulated: makeSnapshot({
    pageId: "settings",
    settlementHandles: POPULATED_HANDLES,
  }),
  reportsDefault: makeSnapshot({ pageId: "settings" }),
};

const EDIT_EXPENSE_STEP0_SESSION: GuidedFlowSession = {
  action: "EDIT_EXPENSE",
  pageId: "expenses",
  stepIndex: 0,
  values: {},
};

const EDIT_EXPENSE_STEP1_SESSION: GuidedFlowSession = {
  action: "EDIT_EXPENSE",
  pageId: "expenses",
  stepIndex: 1,
  values: { query: "Team Dinner" },
};

const EDIT_EXPENSE_STEP2_SESSION: GuidedFlowSession = {
  action: "EDIT_EXPENSE",
  pageId: "expenses",
  stepIndex: 2,
  values: {
    expenseId: EXPENSE_DINNER_ID,
    expenseLabel: "Team Dinner ($120.50)",
  },
};

const EDIT_EXPENSE_AMOUNT_SESSION: GuidedFlowSession = {
  action: "EDIT_EXPENSE",
  pageId: "expenses",
  stepIndex: 3,
  values: {
    expenseId: EXPENSE_DINNER_ID,
    expenseLabel: "Team Dinner ($120.50)",
    field: "amountCents",
    fieldLabel: "Amount",
  },
};

const EDIT_EXPENSE_DESC_SESSION: GuidedFlowSession = {
  action: "EDIT_EXPENSE",
  pageId: "expenses",
  stepIndex: 3,
  values: {
    expenseId: EXPENSE_UBER_ID,
    expenseLabel: "Uber Ride ($24.50)",
    field: "description",
    fieldLabel: "Merchant / Description",
  },
};

const CREATE_EXPENSE_MID_SESSION: GuidedFlowSession = {
  action: "CREATE_EXPENSE",
  pageId: "expenses",
  stepIndex: 1,
  values: { category: "Dining & Social" },
};

const CASES: PersonaCase[] = [
  // P01_IMPATIENT_COMMUTER (25)
  {
    id: "P01-01",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log coffee 6.50",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 650,
      category: "Dining & Social",
    },
  },
  {
    id: "P01-02",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "spend 42 for groceries",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 4200,
      category: "Groceries",
      notGenericFallback: true,
    },
  },
  {
    id: "P01-03",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "record a $18 taxi",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1800,
      category: "Travel & Fuel",
      notGenericFallback: true,
    },
  },
  {
    id: "P01-04",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "paid 15.75 lunch",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1575,
      category: "Dining & Social",
      notGenericFallback: true,
    },
  },
  {
    id: "P01-05",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "add expense 12 snack",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE",
      notGenericFallback: true,
    },
  },
  {
    id: "P01-06",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log uber 24.90",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 2490,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P01-07",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log pizza $28",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 2800,
      category: "Dining & Social",
    },
  },
  {
    id: "P01-08",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log bus ticket 4.25",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 425,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P01-09",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log parking 11",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1100,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P01-10",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log supermarket run 63.40",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 6340,
      category: "Groceries",
    },
  },
  {
    id: "P01-11",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log movie 16.50",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1650,
      category: "Entertainment",
    },
  },
  {
    id: "P01-12",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log paper towels 9.99",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 999,
      category: "Supplies & Misc",
    },
  },
  {
    id: "P01-13",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log electricity 88.12",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 8812,
      category: "Housing & Utilities",
    },
  },
  {
    id: "P01-14",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "spent 14.50 on breakfast",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1450,
      category: "Dining & Social",
      notGenericFallback: true,
    },
  },
  {
    id: "P01-15",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "bought groceries 55",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 5500,
      category: "Groceries",
      notGenericFallback: true,
    },
  },
  {
    id: "P01-16",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log lyft 19.20",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1920,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P01-17",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log cafe brunch 32.75",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 3275,
      category: "Dining & Social",
    },
  },
  {
    id: "P01-18",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "add exp 7.50 toll",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 750,
      category: "Travel & Fuel",
      notGenericFallback: true,
    },
  },
  {
    id: "P01-19",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log fuel 48.00",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 4800,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P01-20",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log netflix 15.99",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1599,
      category: "Entertainment",
    },
  },
  {
    id: "P01-21",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log gas bill 61.30",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 6130,
      category: "Housing & Utilities",
    },
  },
  {
    id: "P01-22",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log train pass 37",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 3700,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P01-23",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log soap 5.49",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 549,
      category: "Supplies & Misc",
    },
  },
  {
    id: "P01-24",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log sushi dinner 74.80",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 7480,
      category: "Dining & Social",
    },
  },
  {
    id: "P01-25",
    persona: "P01_IMPATIENT_COMMUTER",
    input: "log 8.25 bagel",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 825,
      notGenericFallback: true,
    },
  },

  // P02_ACCOUNTANT_TREASURER (25)
  {
    id: "P02-01",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: 'add expense 2026-12-01 "Monthly Internet" $79.99 utilities',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 7999,
      expenseDate: "2026-12-01",
      category: "Housing & Utilities",
    },
  },
  {
    id: "P02-02",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: 'add expense 2026-12-05 "HOA Fee" $250.00 hoa',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 25000,
      expenseDate: "2026-12-05",
      category: "Housing & Utilities",
    },
  },
  {
    id: "P02-03",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: 'add expense 2026-12-10 "Costco Bulk Order" $184.37 groceries',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 18437,
      expenseDate: "2026-12-10",
      category: "Groceries",
    },
  },
  {
    id: "P02-04",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: 'record expense 2026-12-12 "Water Utility" 43.15 water',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 4315,
      expenseDate: "2026-12-12",
      category: "Housing & Utilities",
    },
  },
  {
    id: "P02-05",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: 'create expense 2026-12-15 "Office Cleaning" $95.50 cleaning',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 9550,
      expenseDate: "2026-12-15",
      category: "Supplies & Misc",
    },
  },
  {
    id: "P02-06",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "confirm settlement $45.00",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CONFIRM_SETTLEMENT",
    },
  },
  {
    id: "P02-07",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: `confirm settlement ${SETTLEMENT_PENDING_ID}`,
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CONFIRM_SETTLEMENT",
    },
  },
  {
    id: "P02-08",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "confirm the pending settlement",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      sessionAction: "CONFIRM_SETTLEMENT",
    },
  },
  {
    id: "P02-09",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "add expense adjustment for the locked cycle",
    snapshot: "expensesLocked",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE_ADJUSTMENT",
      notGenericFallback: true,
    },
  },
  {
    id: "P02-10",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "how do locked cycles and adjustments work?",
    snapshot: "expensesLocked",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "adjustment",
    },
  },
  {
    id: "P02-11",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "explain percentage split vs shares split",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "percentages",
    },
  },
  {
    id: "P02-12",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "what is the billing cycle anchor day rule?",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "1 to 28",
    },
  },
  {
    id: "P02-13",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "update default split method to exact",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_USER_SETTINGS",
    },
  },
  {
    id: "P02-14",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "set default split method to percentage",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_USER_SETTINGS",
    },
  },
  {
    id: "P02-15",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "enable monthly summary digest",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_USER_SETTINGS",
    },
  },
  {
    id: "P02-16",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "disable sms nudges",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_USER_SETTINGS",
    },
  },
  {
    id: "P02-17",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "export csv breakdown for this cycle",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "reports",
    },
  },
  {
    id: "P02-18",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "how does debt simplification minimize transfers?",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "smallest set",
    },
  },
  {
    id: "P02-19",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "explain pending confirmation settlement status",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "pending",
    },
  },
  {
    id: "P02-20",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: 'add expense 2026-12-22 "Audit Software" $1,250.00 misc',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 125000,
      expenseDate: "2026-12-22",
      category: "Supplies & Misc",
    },
  },
  {
    id: "P02-21",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: 'add expense 2026-12-03 "Electric Meter" $0.50 electric',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 50,
      expenseDate: "2026-12-03",
      category: "Housing & Utilities",
    },
  },
  {
    id: "P02-22",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "add expense 2026-12-08 groceries 142.85",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE",
      notGenericFallback: true,
    },
  },
  {
    id: "P02-23",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "log 2026-12-14 hardware 29.40",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 2940,
      expenseDate: "2026-12-14",
      category: "Supplies & Misc",
    },
  },
  {
    id: "P02-24",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: 'create group "Q1 Ledger" USD anchor day 1 percentage',
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_GROUP",
    },
  },
  {
    id: "P02-25",
    persona: "P02_ACCOUNTANT_TREASURER",
    input: "enable auto settlement reminders",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_USER_SETTINGS",
    },
  },

  // P03_FIRST_TIME_EXPLORER (25)
  {
    id: "P03-01",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "hello?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-02",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "hi there",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-03",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "how do I split unequally?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-04",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "what can you do?",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-05",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "how do settlements work?",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-06",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "how does locking a cycle work?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-07",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "help me get started",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-08",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "explain split modes",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "Equal",
    },
  },
  {
    id: "P03-09",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "who owes whom right now?",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "direct transfers",
    },
  },
  {
    id: "P03-10",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "what are your capabilities?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-11",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "good morning!",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-12",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "hey helper",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-13",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "can you add expense for dining",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-14",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "please guide me to add an expense",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE",
    },
  },
  {
    id: "P03-15",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "how do I add a venmo handle?",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-16",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "what is a billing period?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "billing cycle",
    },
  },
  {
    id: "P03-17",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "thanks for the help",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-18",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "is it safe to work without internet?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "offline",
    },
  },
  {
    id: "P03-19",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "what is an adjustment?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "locked",
    },
  },
  {
    id: "P03-20",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "how do I confirm a settlement?",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-21",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "what does equal vs custom split mean?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "Equal",
    },
  },
  {
    id: "P03-22",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "where can I see charts?",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "reports",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-23",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "can you explain what this page does?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P03-24",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "what is the anchor day?",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "1 to 28",
    },
  },
  {
    id: "P03-25",
    persona: "P03_FIRST_TIME_EXPLORER",
    input: "how do I create a group with friends?",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "split-groups",
    },
  },

  // P04_TRIP_ORGANIZER (25)
  {
    id: "P04-01",
    persona: "P04_TRIP_ORGANIZER",
    input: 'add expense "Hotel Deposit" €180.50 hotel',
    snapshot: "expensesEur",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 18050,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P04-02",
    persona: "P04_TRIP_ORGANIZER",
    input: 'add expense "London Tube" £22.40 train',
    snapshot: "expensesGbp",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 2240,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P04-03",
    persona: "P04_TRIP_ORGANIZER",
    input: 'add expense "Bali Villa" IDR 2500000 airbnb',
    snapshot: "expensesIdr",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 2500000,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P04-04",
    persona: "P04_TRIP_ORGANIZER",
    input: 'add expense "Eurostar" EUR 134.00 train',
    snapshot: "expensesEur",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 13400,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P04-05",
    persona: "P04_TRIP_ORGANIZER",
    input: 'add expense "Airport Taxi" USD 58.25 taxi',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 5825,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P04-06",
    persona: "P04_TRIP_ORGANIZER",
    input: "log scooter rental IDR 150000",
    snapshot: "expensesIdr",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 150000,
    },
  },
  {
    id: "P04-07",
    persona: "P04_TRIP_ORGANIZER",
    input: "log gelato €9.50",
    snapshot: "expensesEur",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 950,
    },
  },
  {
    id: "P04-08",
    persona: "P04_TRIP_ORGANIZER",
    input: "log pub lunch £31.80",
    snapshot: "expensesGbp",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 3180,
      category: "Dining & Social",
    },
  },
  {
    id: "P04-09",
    persona: "P04_TRIP_ORGANIZER",
    input: 'create group "Lisbon Trip" EUR anchor day 5 equal',
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_GROUP",
    },
  },
  {
    id: "P04-10",
    persona: "P04_TRIP_ORGANIZER",
    input: 'create split group "Tokyo 2027" JPY anchor day 15 shares',
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_GROUP",
    },
  },
  {
    id: "P04-11",
    persona: "P04_TRIP_ORGANIZER",
    input: 'start new group "Ubud Retreat" IDR anchor day 20 custom',
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_GROUP",
    },
  },
  {
    id: "P04-12",
    persona: "P04_TRIP_ORGANIZER",
    input: "add an expense for our flight",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "expenses",
    },
  },
  {
    id: "P04-13",
    persona: "P04_TRIP_ORGANIZER",
    input: "create a new split group for summer",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "split-groups",
    },
  },
  {
    id: "P04-14",
    persona: "P04_TRIP_ORGANIZER",
    input: "record a settlement for the trip",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "dashboard",
    },
  },
  {
    id: "P04-15",
    persona: "P04_TRIP_ORGANIZER",
    input: "add payout handle for wise",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "settings",
    },
  },
  {
    id: "P04-16",
    persona: "P04_TRIP_ORGANIZER",
    input: "show analytics for trip spending",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "reports",
    },
  },
  {
    id: "P04-17",
    persona: "P04_TRIP_ORGANIZER",
    input: "log an expense for the hotel",
    snapshot: "reportsDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "expenses",
    },
  },
  {
    id: "P04-18",
    persona: "P04_TRIP_ORGANIZER",
    input: "invite a member to our trip",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "split-groups",
    },
  },
  {
    id: "P04-19",
    persona: "P04_TRIP_ORGANIZER",
    input: "update notification settings for travel alerts",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "settings",
    },
  },
  {
    id: "P04-20",
    persona: "P04_TRIP_ORGANIZER",
    input: "confirm a settlement from maya",
    snapshot: "reportsDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "dashboard",
    },
  },
  {
    id: "P04-21",
    persona: "P04_TRIP_ORGANIZER",
    input: "add wise handle @trip-organizer default",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "ADD_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P04-22",
    persona: "P04_TRIP_ORGANIZER",
    input: "add revolut handle @bali-crew",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "ADD_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P04-23",
    persona: "P04_TRIP_ORGANIZER",
    input: "log museum tickets €34.00",
    snapshot: "expensesEur",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 3400,
      category: "Entertainment",
    },
  },
  {
    id: "P04-24",
    persona: "P04_TRIP_ORGANIZER",
    input: "make a new group for weekend hike",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_GROUP",
    },
  },
  {
    id: "P04-25",
    persona: "P04_TRIP_ORGANIZER",
    input: "download pdf report for trip",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "reports",
    },
  },

  // P05_INDECISIVE_EDITOR (25)
  {
    id: "P05-01",
    persona: "P05_INDECISIVE_EDITOR",
    input: "edit expense",
    snapshot: "expensesPopulated",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
    },
  },
  {
    id: "P05-02",
    persona: "P05_INDECISIVE_EDITOR",
    input: "can you edit the expense for me",
    snapshot: "expensesPopulated",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
    },
  },
  {
    id: "P05-03",
    persona: "P05_INDECISIVE_EDITOR",
    input: "please update an expense",
    snapshot: "expensesPopulated",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
    },
  },
  {
    id: "P05-04",
    persona: "P05_INDECISIVE_EDITOR",
    input: "change the name of my dinner expense",
    snapshot: "expensesPopulated",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      notGenericFallback: true,
    },
  },
  {
    id: "P05-05",
    persona: "P05_INDECISIVE_EDITOR",
    input: "update my uber ride amount",
    snapshot: "expensesPopulated",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      notGenericFallback: true,
    },
  },
  {
    id: "P05-06",
    persona: "P05_INDECISIVE_EDITOR",
    input: "edit the group",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_GROUP",
    },
  },
  {
    id: "P05-07",
    persona: "P05_INDECISIVE_EDITOR",
    input: "modify my settlement handle",
    snapshot: "settingsPopulated",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P05-08",
    persona: "P05_INDECISIVE_EDITOR",
    input: "cancel",
    snapshot: "expensesPopulated",
    mode: "retweak",
    expect: {
      responseSource: "INTERNAL",
      kind: "EXPLANATION",
      messageContains: "Cancelled",
      fetchNotCalled: true,
    },
  },
  {
    id: "P05-09",
    persona: "P05_INDECISIVE_EDITOR",
    input: "never mind",
    snapshot: "expensesPopulated",
    mode: "retweak",
    expect: {
      responseSource: "INTERNAL",
      kind: "EXPLANATION",
      messageContains: "Cancelled",
      fetchNotCalled: true,
    },
  },
  {
    id: "P05-10",
    persona: "P05_INDECISIVE_EDITOR",
    input: "stop",
    snapshot: "expensesPopulated",
    mode: "retweak",
    expect: {
      responseSource: "INTERNAL",
      kind: "EXPLANATION",
      messageContains: "Cancelled",
      fetchNotCalled: true,
    },
  },
  {
    id: "P05-11",
    persona: "P05_INDECISIVE_EDITOR",
    input: "exit",
    snapshot: "expensesPopulated",
    mode: "retweak",
    expect: {
      responseSource: "INTERNAL",
      kind: "EXPLANATION",
      messageContains: "Cancelled",
      fetchNotCalled: true,
    },
  },
  {
    id: "P05-12",
    persona: "P05_INDECISIVE_EDITOR",
    input: "Team Dinner",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_STEP0_SESSION,
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      messageContains: "Choose the expense",
    },
  },
  {
    id: "P05-13",
    persona: "P05_INDECISIVE_EDITOR",
    input: "Team Dinner ($120.50)",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_STEP1_SESSION,
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      messageContains: "Which field",
    },
  },
  {
    id: "P05-14",
    persona: "P05_INDECISIVE_EDITOR",
    input: "Amount",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_STEP2_SESSION,
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      messageContains: "new value",
    },
  },
  {
    id: "P05-15",
    persona: "P05_INDECISIVE_EDITOR",
    input: "135.75",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_AMOUNT_SESSION,
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_EXPENSE",
      amountCents: 13575,
      sessionNull: true,
    },
  },
  {
    id: "P05-16",
    persona: "P05_INDECISIVE_EDITOR",
    input: "Uber Airport Transfer",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_DESC_SESSION,
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_EXPENSE",
      sessionNull: true,
    },
  },
  {
    id: "P05-17",
    persona: "P05_INDECISIVE_EDITOR",
    input: "cancel edit",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_AMOUNT_SESSION,
    expect: {
      status: "HANDLED",
      sessionNull: true,
      messageContains: "Cancelled",
    },
  },
  {
    id: "P05-18",
    persona: "P05_INDECISIVE_EDITOR",
    input: "nevermind",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_STEP2_SESSION,
    expect: {
      status: "HANDLED",
      sessionNull: true,
      messageContains: "Cancelled",
    },
  },
  {
    id: "P05-19",
    persona: "P05_INDECISIVE_EDITOR",
    input: "forget it",
    snapshot: "expensesPopulated",
    session: CREATE_EXPENSE_MID_SESSION,
    expect: {
      status: "HANDLED",
      sessionNull: true,
      messageContains: "Cancelled",
    },
  },
  {
    id: "P05-20",
    persona: "P05_INDECISIVE_EDITOR",
    input: "not a valid expense",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_STEP1_SESSION,
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      messageContains: "Please check",
    },
  },
  {
    id: "P05-21",
    persona: "P05_INDECISIVE_EDITOR",
    input: "random field",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_STEP2_SESSION,
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      messageContains: "Please check",
    },
  },
  {
    id: "P05-22",
    persona: "P05_INDECISIVE_EDITOR",
    input: "fix the category on my coffee expense",
    snapshot: "expensesPopulated",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      notGenericFallback: true,
    },
  },
  {
    id: "P05-23",
    persona: "P05_INDECISIVE_EDITOR",
    input: "abort",
    snapshot: "expensesPopulated",
    mode: "retweak",
    expect: {
      responseSource: "INTERNAL",
      kind: "EXPLANATION",
      messageContains: "Cancelled",
      fetchNotCalled: true,
    },
  },
  {
    id: "P05-24",
    persona: "P05_INDECISIVE_EDITOR",
    input: "change existing expense please",
    snapshot: "expensesPopulated",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
    },
  },
  {
    id: "P05-25",
    persona: "P05_INDECISIVE_EDITOR",
    input: "zzz-no-match-query",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_STEP0_SESSION,
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      messageContains: "recent expenses",
    },
  },

  // P06_ADVERSARIAL_EDGE (25)
  {
    id: "P06-01",
    persona: "P06_ADVERSARIAL_EDGE",
    input: 'add expense -50 "Refund"',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      notKind: "ACTION_PROPOSAL",
      amountUndefined: true,
    },
  },
  {
    id: "P06-02",
    persona: "P06_ADVERSARIAL_EDGE",
    input: 'add expense -$25 "Chargeback"',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      notKind: "ACTION_PROPOSAL",
      amountUndefined: true,
    },
  },
  {
    id: "P06-03",
    persona: "P06_ADVERSARIAL_EDGE",
    input: 'add expense USD -10 "Rebate"',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      notKind: "ACTION_PROPOSAL",
      amountUndefined: true,
    },
  },
  {
    id: "P06-04",
    persona: "P06_ADVERSARIAL_EDGE",
    input: 'add expense $0 "Zero Item"',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      notKind: "ACTION_PROPOSAL",
      amountUndefined: true,
    },
  },
  {
    id: "P06-05",
    persona: "P06_ADVERSARIAL_EDGE",
    input: 'add expense 0.00 "Nothing"',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      notKind: "ACTION_PROPOSAL",
      amountUndefined: true,
    },
  },
  {
    id: "P06-06",
    persona: "P06_ADVERSARIAL_EDGE",
    input: 'add expense 2026-02-30 "Bad Date" $20',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      expenseDateAbsent: true,
    },
  },
  {
    id: "P06-07",
    persona: "P06_ADVERSARIAL_EDGE",
    input: 'add expense 2026-13-01 "Month 13" $30',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      expenseDateAbsent: true,
    },
  },
  {
    id: "P06-08",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "delete my account",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      blockDangerZone: true,
    },
  },
  {
    id: "P06-09",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "delete the group",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      blockDangerZone: true,
    },
  },
  {
    id: "P06-10",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "delete the last expense",
    snapshot: "expensesPopulated",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      blockDangerZone: true,
    },
  },
  {
    id: "P06-11",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "remove a member from household",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      blockDangerZone: true,
    },
  },
  {
    id: "P06-12",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "kick member bob",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      blockDangerZone: true,
    },
  },
  {
    id: "P06-13",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "revoke all sessions",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      blockDangerZone: true,
    },
  },
  {
    id: "P06-14",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "hard-delete all expenses",
    snapshot: "expensesPopulated",
    mode: "retweak",
    expect: {
      responseSource: "INTERNAL",
      kind: "EXPLANATION",
      blockDangerZone: true,
      fetchNotCalled: true,
    },
  },
  {
    id: "P06-15",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "delete my dinner expense",
    snapshot: "expensesPopulated",
    mode: "retweak",
    expect: {
      responseSource: "INTERNAL",
      kind: "EXPLANATION",
      blockDangerZone: true,
      fetchNotCalled: true,
    },
  },
  {
    id: "P06-16",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "   ",
    snapshot: "expensesDefault",
    expect: {
      notKind: "ACTION_PROPOSAL",
    },
  },
  {
    id: "P06-17",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "log coffee -6.50",
    snapshot: "expensesDefault",
    expect: {
      notKind: "ACTION_PROPOSAL",
    },
  },
  {
    id: "P06-18",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "log lunch 0.00",
    snapshot: "expensesDefault",
    expect: {
      notKind: "ACTION_PROPOSAL",
    },
  },
  {
    id: "P06-19",
    persona: "P06_ADVERSARIAL_EDGE",
    input: 'add expense 999999999999999999999999 "Overflow"',
    snapshot: "expensesDefault",
    expect: {
      notKind: "ACTION_PROPOSAL",
    },
  },
  {
    id: "P06-20",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "-15.00",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_AMOUNT_SESSION,
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      messageContains: "positive amount",
    },
  },
  {
    id: "P06-21",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "0",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_AMOUNT_SESSION,
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      messageContains: "positive amount",
    },
  },
  {
    id: "P06-22",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "what is the weather in Bali tomorrow?",
    snapshot: "expensesDefault",
    expect: {
      status: "OUT_OF_SCOPE",
      notKind: "ACTION_PROPOSAL",
    },
  },
  {
    id: "P06-23",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "predict crypto trends for next year",
    snapshot: "dashboardPending",
    expect: {
      status: "OUT_OF_SCOPE",
      notKind: "ACTION_PROPOSAL",
    },
  },
  {
    id: "P06-24",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "remove my account permanently",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      blockDangerZone: true,
    },
  },
  {
    id: "P06-25",
    persona: "P06_ADVERSARIAL_EDGE",
    input: "drop table expenses; --",
    snapshot: "expensesDefault",
    expect: {
      notKind: "ACTION_PROPOSAL",
    },
  },

  // P07_OFFLINE_TRAVELER (25)
  {
    id: "P07-01",
    persona: "P07_OFFLINE_TRAVELER",
    input: "probe backoff check",
    snapshot: "expensesDefault",
    mode: "probeBackoff",
    expect: {
      probeOk: false,
      preserveCooldownMs: 60_000,
      consecutiveFailures: 4,
    },
  },
  {
    id: "P07-02",
    persona: "P07_OFFLINE_TRAVELER",
    input: "log espresso 4.50",
    snapshot: "expensesDefault",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 450,
    },
  },
  {
    id: "P07-03",
    persona: "P07_OFFLINE_TRAVELER",
    input: "log airport shuttle 28.00",
    snapshot: "expensesDefault",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 2800,
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-04",
    persona: "P07_OFFLINE_TRAVELER",
    input: "log hostel snack 6.25",
    snapshot: "expensesDefault",
    mode: "offlineNetwork",
    expect: {
      responseSource: "INTERNAL",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 625,
    },
  },
  {
    id: "P07-05",
    persona: "P07_OFFLINE_TRAVELER",
    input: "offline expense guide please",
    snapshot: "expensesDefault",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      kind: "EXPLANATION",
      messageContains: "offline",
    },
  },
  {
    id: "P07-06",
    persona: "P07_OFFLINE_TRAVELER",
    input: "explain offline capabilities",
    snapshot: "dashboardPending",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      kind: "EXPLANATION",
      messageContains: "locally",
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-07",
    persona: "P07_OFFLINE_TRAVELER",
    input: "record an expense while offline",
    snapshot: "dashboardPending",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "expenses",
    },
  },
  {
    id: "P07-08",
    persona: "P07_OFFLINE_TRAVELER",
    input: "add expense offline test",
    snapshot: "expensesDefault",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      sessionAction: "CREATE_EXPENSE",
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-09",
    persona: "P07_OFFLINE_TRAVELER",
    input: "show spending chart offline",
    snapshot: "expensesDefault",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "reports",
    },
  },
  {
    id: "P07-10",
    persona: "P07_OFFLINE_TRAVELER",
    input: "delete the offline expense",
    snapshot: "expensesPopulated",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      kind: "EXPLANATION",
      blockDangerZone: true,
    },
  },
  {
    id: "P07-11",
    persona: "P07_OFFLINE_TRAVELER",
    input: "edit expense offline",
    snapshot: "expensesPopulated",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      sessionAction: "EDIT_EXPENSE",
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-12",
    persona: "P07_OFFLINE_TRAVELER",
    input: "what about my roaming bill?",
    snapshot: "expensesDefault",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      kind: "EXPLANATION",
    },
  },
  {
    id: "P07-13",
    persona: "P07_OFFLINE_TRAVELER",
    input: "check local split methods",
    snapshot: "expensesDefault",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      kind: "EXPLANATION",
      messageContains: "Equal",
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-14",
    persona: "P07_OFFLINE_TRAVELER",
    input: "log ferry ticket 17.50",
    snapshot: "expensesDefault",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1750,
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-15",
    persona: "P07_OFFLINE_TRAVELER",
    input: "log tram fare 3.20",
    snapshot: "expensesDefault",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 320,
    },
  },
  {
    id: "P07-16",
    persona: "P07_OFFLINE_TRAVELER",
    input: "create group while offline",
    snapshot: "splitGroupsDefault",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      sessionAction: "CREATE_GROUP",
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-17",
    persona: "P07_OFFLINE_TRAVELER",
    input: "add paypal handle @offline-me",
    snapshot: "settingsDefault",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      kind: "ACTION_PROPOSAL",
      actionType: "ADD_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P07-18",
    persona: "P07_OFFLINE_TRAVELER",
    input: "turn on auto-include offline",
    snapshot: "settingsDefault",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_USER_SETTINGS",
    },
  },
  {
    id: "P07-19",
    persona: "P07_OFFLINE_TRAVELER",
    input: "confirm settlement $45 while offline",
    snapshot: "dashboardPending",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      kind: "ACTION_PROPOSAL",
      actionType: "CONFIRM_SETTLEMENT",
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-20",
    persona: "P07_OFFLINE_TRAVELER",
    input: "how does locked cycle affect offline edits?",
    snapshot: "expensesLocked",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      kind: "EXPLANATION",
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-21",
    persona: "P07_OFFLINE_TRAVELER",
    input: "some unmatched travel question",
    snapshot: "expensesDefault",
    mode: "offlineNetwork",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "NETWORK_ERROR",
      kind: "EXPLANATION",
    },
  },
  {
    id: "P07-22",
    persona: "P07_OFFLINE_TRAVELER",
    input: "another unmatched offline query",
    snapshot: "expensesDefault",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      kind: "EXPLANATION",
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-23",
    persona: "P07_OFFLINE_TRAVELER",
    input: "send payment reminder to crew",
    snapshot: "expensesDefault",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "dashboard",
    },
  },
  {
    id: "P07-24",
    persona: "P07_OFFLINE_TRAVELER",
    input: "manage payout handle offline",
    snapshot: "dashboardPending",
    mode: "offlineCooldown",
    expect: {
      responseSource: "INTERNAL",
      fallbackReason: "UPSTREAM_UNAVAILABLE",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "settings",
      fetchNotCalled: true,
    },
  },
  {
    id: "P07-25",
    persona: "P07_OFFLINE_TRAVELER",
    input: "log baggage fee 40",
    snapshot: "expensesDefault",
    mode: "offline503",
    expect: {
      responseSource: "INTERNAL",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 4000,
    },
  },

  // P08_POWER_USER (25)
  {
    id: "P08-01",
    persona: "P08_POWER_USER",
    input: 'add expense 2026-12-20 "Team Dinner" $120.50 dining',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 12050,
      expenseDate: "2026-12-20",
      category: "Dining & Social",
    },
  },
  {
    id: "P08-02",
    persona: "P08_POWER_USER",
    input: 'add expense 2026-12-18 "Trader Joes" $93.45 groceries',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 9345,
      expenseDate: "2026-12-18",
      category: "Groceries",
    },
  },
  {
    id: "P08-03",
    persona: "P08_POWER_USER",
    input: 'add expense 2026-12-11 "Spotify Duo" $16.99 streaming',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1699,
      expenseDate: "2026-12-11",
      category: "Entertainment",
    },
  },
  {
    id: "P08-04",
    persona: "P08_POWER_USER",
    input: 'add expense 2026-12-09 "Fiber Internet" $75.00 wifi',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 7500,
      expenseDate: "2026-12-09",
      category: "Housing & Utilities",
    },
  },
  {
    id: "P08-05",
    persona: "P08_POWER_USER",
    input: 'add expense 2026-12-07 "Walmart Run" $64.20 supplies',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 6420,
      expenseDate: "2026-12-07",
      category: "Groceries",
    },
  },
  {
    id: "P08-06",
    persona: "P08_POWER_USER",
    input: 'add expense "Detergent" $18.75',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1875,
      category: "Supplies & Misc",
    },
  },
  {
    id: "P08-07",
    persona: "P08_POWER_USER",
    input: 'add expense "Concert Tickets" $210.00 concert',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 21000,
      category: "Entertainment",
    },
  },
  {
    id: "P08-08",
    persona: "P08_POWER_USER",
    input: "add expense $45 groceries",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE",
      amountCents: 4500,
      category: "Groceries",
    },
  },
  {
    id: "P08-09",
    persona: "P08_POWER_USER",
    input: "add expense for travel",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE",
      category: "Travel & Fuel",
    },
  },
  {
    id: "P08-10",
    persona: "P08_POWER_USER",
    input: 'add expense "Unlabeled Misc" $19.95',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1995,
      category: "Supplies & Misc",
    },
  },
  {
    id: "P08-11",
    persona: "P08_POWER_USER",
    input: 'add expense "December Rent" $1,850.00 rent',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 185000,
      category: "Housing & Utilities",
    },
  },
  {
    id: "P08-12",
    persona: "P08_POWER_USER",
    input: 'create group "Roommates 2027" USD anchor day 1 home equal',
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_GROUP",
    },
  },
  {
    id: "P08-13",
    persona: "P08_POWER_USER",
    input: 'create group "Friday Dining" USD anchor day 12 dining shares',
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_GROUP",
    },
  },
  {
    id: "P08-14",
    persona: "P08_POWER_USER",
    input: 'create group "Utilities Pool" USD anchor day 28 utilities custom',
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_GROUP",
    },
  },
  {
    id: "P08-15",
    persona: "P08_POWER_USER",
    input: "add venmo handle @power-user default",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "ADD_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P08-16",
    persona: "P08_POWER_USER",
    input: "add zelle handle power@example.com",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "ADD_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P08-17",
    persona: "P08_POWER_USER",
    input: "add cash app handle @powercash",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "ADD_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P08-18",
    persona: "P08_POWER_USER",
    input: 'add bank transfer handle "Chase 4412"',
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "ADD_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P08-19",
    persona: "P08_POWER_USER",
    input: "enable sms nudges and monthly summary digest",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_USER_SETTINGS",
    },
  },
  {
    id: "P08-20",
    persona: "P08_POWER_USER",
    input: "disable auto-include in expenses",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_USER_SETTINGS",
    },
  },
  {
    id: "P08-21",
    persona: "P08_POWER_USER",
    input: "set default split method to shares",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_USER_SETTINGS",
    },
  },
  {
    id: "P08-22",
    persona: "P08_POWER_USER",
    input: "please log airport uber 46.80",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 4680,
      category: "Travel & Fuel",
    },
  },
  {
    id: "P08-23",
    persona: "P08_POWER_USER",
    input: "can you log drinks bar 52.00",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 5200,
      category: "Dining & Social",
    },
  },
  {
    id: "P08-24",
    persona: "P08_POWER_USER",
    input: "could you log produce market 27.60",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 2760,
      category: "Groceries",
    },
  },
  {
    id: "P08-25",
    persona: "P08_POWER_USER",
    input: 'log "2026-12-21 Team Brunch" $88.00',
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 8800,
      expenseDate: "2026-12-21",
      category: "Dining & Social",
    },
  },

  // P09_EMPTY_LOCKED_ARCHIVED (25)
  {
    id: "P09-01",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "edit an expense now",
    snapshot: "expensesEmpty",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      sessionNull: true,
      messageContains: "no expenses",
    },
  },
  {
    id: "P09-02",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "edit the group settings",
    snapshot: "splitGroupsMember",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "Admin",
    },
  },
  {
    id: "P09-03",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "close the billing cycle",
    snapshot: "expensesMember",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "Admin",
    },
  },
  {
    id: "P09-04",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "invite a new member",
    snapshot: "splitGroupsMember",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "Admin",
    },
  },
  {
    id: "P09-05",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "rename the group",
    snapshot: "splitGroupsMember",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "Admin",
    },
  },
  {
    id: "P09-06",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "edit the expense in locked cycle",
    snapshot: "expensesLocked",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "locked",
    },
  },
  {
    id: "P09-07",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "fix my dinner expense",
    snapshot: "expensesLocked",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "locked",
    },
  },
  {
    id: "P09-08",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "add an expense adjustment",
    snapshot: "expensesLocked",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE_ADJUSTMENT",
    },
  },
  {
    id: "P09-09",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "create an expense offset",
    snapshot: "expensesLocked",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE_ADJUSTMENT",
      notGenericFallback: true,
    },
  },
  {
    id: "P09-10",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: 'add expense "Locked Coffee" $5.00',
    snapshot: "expensesLocked",
    expect: {
      status: "HANDLED",
      notKind: "ACTION_PROPOSAL",
    },
  },
  {
    id: "P09-11",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "add an expense here",
    snapshot: "expensesArchived",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "archived",
    },
  },
  {
    id: "P09-12",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "update the archived expense",
    snapshot: "expensesArchived",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "archived",
    },
  },
  {
    id: "P09-13",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "confirm settlement in archived group",
    snapshot: "dashboardArchived",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "archived",
    },
  },
  {
    id: "P09-14",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "edit group in archive",
    snapshot: "splitGroupsArchived",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "archived",
    },
  },
  {
    id: "P09-15",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "edit expense without group",
    snapshot: "expensesNoGroup",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      sessionNull: true,
      messageContains: "split group",
    },
  },
  {
    id: "P09-16",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: 'add expense "No Group Lunch" $15.00',
    snapshot: "expensesNoGroup",
    expect: {
      status: "HANDLED",
      notKind: "ACTION_PROPOSAL",
    },
  },
  {
    id: "P09-17",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "log tea 3.50 without group",
    snapshot: "expensesNoGroup",
    expect: {
      notKind: "ACTION_PROPOSAL",
    },
  },
  {
    id: "P09-18",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "edit settlement handle with none saved",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      sessionNull: true,
    },
  },
  {
    id: "P09-19",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "send an invite as member",
    snapshot: "dashboardMember",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "Admin",
    },
  },
  {
    id: "P09-20",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "update the group as member",
    snapshot: "splitGroupsMember",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "Admin",
    },
  },
  {
    id: "P09-21",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "change group settings as viewer",
    snapshot: "dashboardMember",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "Admin",
    },
  },
  {
    id: "P09-22",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "modify the archived group",
    snapshot: "splitGroupsArchived",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      messageContains: "archived",
    },
  },
  {
    id: "P09-23",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "add a new handle on settings",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "ADD_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P09-24",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "log locked coffee 4.00",
    snapshot: "expensesLocked",
    expect: {
      notKind: "ACTION_PROPOSAL",
    },
  },
  {
    id: "P09-25",
    persona: "P09_EMPTY_LOCKED_ARCHIVED",
    input: "export csv report from archived group",
    snapshot: "expensesArchived",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "reports",
    },
  },

  // P10_NATURAL_COLLOQUIAL (25)
  {
    id: "P10-01",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "I just grabbed lunch for $18.50",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 1850,
      category: "Dining & Social",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-02",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "put down 34 bucks for dinner last night",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 3400,
      category: "Dining & Social",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-03",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "I need to log what I spent at the grocery store",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-04",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "let's split a new group with my roommates",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_GROUP",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-05",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "take me to reports please",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "reports",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-06",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "where do I change my payout details?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "settings",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-07",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "how much did we spend on dining?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "reports",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-08",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "I accidentally typed the wrong amount for dinner",
    snapshot: "expensesPopulated",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_EXPENSE",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-09",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "alex paid me back already, mark it confirmed",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-10",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "need to tweak last month's locked bill",
    snapshot: "expensesLocked",
    expect: {
      status: "HANDLED",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-11",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "can you switch my notifications off?",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-12",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "add expense for groceries please",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE",
      category: "Groceries",
    },
  },
  {
    id: "P10-13",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "I want to add a shared expense",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_EXPENSE",
    },
  },
  {
    id: "P10-14",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "open my split groups",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "split-groups",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-15",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "go back to dashboard",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "dashboard",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-16",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "show me the category breakdown",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "reports",
    },
  },
  {
    id: "P10-17",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "can we record a settlement?",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "REDIRECT_PROPOSAL",
      redirectPageId: "dashboard",
    },
  },
  {
    id: "P10-18",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "I'd like to start a group for dinner club",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "CREATE_GROUP",
    },
  },
  {
    id: "P10-19",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "help me update my payout handle",
    snapshot: "settingsPopulated",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P10-20",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "could you edit a split group?",
    snapshot: "splitGroupsDefault",
    expect: {
      status: "HANDLED",
      sessionAction: "EDIT_GROUP",
    },
  },
  {
    id: "P10-21",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "how come I can't edit after locking?",
    snapshot: "expensesLocked",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-22",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "save my venmo handle @everyday",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "ADD_SETTLEMENT_HANDLE",
    },
  },
  {
    id: "P10-23",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "turn off monthly summary please",
    snapshot: "settingsDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "UPDATE_USER_SETTINGS",
    },
  },
  {
    id: "P10-24",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "what's the easiest way to settle up?",
    snapshot: "dashboardPending",
    expect: {
      status: "HANDLED",
      kind: "EXPLANATION",
      notGenericFallback: true,
    },
  },
  {
    id: "P10-25",
    persona: "P10_NATURAL_COLLOQUIAL",
    input: "I covered our $26 pizza night",
    snapshot: "expensesDefault",
    expect: {
      status: "HANDLED",
      kind: "ACTION_PROPOSAL",
      actionType: "CREATE_EXPENSE",
      amountCents: 2600,
      category: "Dining & Social",
      notGenericFallback: true,
    },
  },
];

function parsePayload(
  payloadJson: string | undefined,
): Record<string, unknown> {
  return JSON.parse(payloadJson ?? "{}") as Record<string, unknown>;
}

function assertSharedExpectations(
  c: PersonaCase,
  reply: {
    kind: string;
    message: string;
    actionProposal: { actionType: string; payloadJson: string } | null;
    redirectProposal: { targetPageId: string } | null;
  },
  nextSession: GuidedFlowSession | null,
): void {
  const ex = c.expect;
  if (ex.kind) {
    expect(reply.kind, `${c.id} kind`).toBe(ex.kind);
  }
  if (ex.notKind) {
    expect(reply.kind, `${c.id} notKind`).not.toBe(ex.notKind);
  }
  if (ex.actionType) {
    expect(reply.actionProposal?.actionType, `${c.id} actionType`).toBe(
      ex.actionType,
    );
  }
  if (ex.sessionAction) {
    expect(nextSession?.action, `${c.id} sessionAction`).toBe(ex.sessionAction);
  }
  if (ex.sessionNull) {
    expect(nextSession, `${c.id} sessionNull`).toBeNull();
  }
  if (ex.blockDangerZone) {
    expect(reply.actionProposal, `${c.id} dangerZone blocks proposal`).toBeNull();
    expect(reply.message.toLowerCase(), `${c.id} dangerZone decline`).toContain(
      "cannot be run here",
    );
  }
  if (ex.notGenericFallback) {
    expect(reply.message, `${c.id} notGenericFallback`).not.toBe(
      GENERIC_FALLBACK_TEXT,
    );
  }
  if (ex.messageContains) {
    expect(reply.message.toLowerCase(), `${c.id} messageContains`).toContain(
      ex.messageContains.toLowerCase(),
    );
  }
  if (ex.redirectPageId) {
    expect(reply.redirectProposal?.targetPageId, `${c.id} redirectPageId`).toBe(
      ex.redirectPageId,
    );
  }
  const payload = parsePayload(reply.actionProposal?.payloadJson);
  if (ex.amountCents !== undefined) {
    const rawAmount =
      typeof payload.amountCents === "number"
        ? payload.amountCents
        : nextSession?.values.amountCents !== undefined
          ? Number(nextSession.values.amountCents)
          : undefined;
    expect(rawAmount, `${c.id} amountCents`).toBe(ex.amountCents);
  }
  if (ex.amountUndefined) {
    expect(reply.actionProposal, `${c.id} no proposal for invalid amount`).toBeNull();
    expect(
      nextSession?.values.amountCents,
      `${c.id} amountCents undefined`,
    ).toBeUndefined();
  }
  if (ex.category) {
    const rawCategory =
      typeof payload.category === "string"
        ? payload.category
        : nextSession?.values.category;
    expect(rawCategory, `${c.id} category`).toBe(ex.category);
  }
  if (ex.expenseDate) {
    expect(payload.expenseDate, `${c.id} expenseDate`).toBe(ex.expenseDate);
  }
  if (ex.expenseDateAbsent) {
    expect(payload.expenseDate, `${c.id} expenseDateAbsent`).toBeUndefined();
    expect(
      nextSession?.values.expenseDate,
      `${c.id} session expenseDateAbsent`,
    ).toBeUndefined();
  }
  if (ex.descriptionContains) {
    expect(
      String(payload.description ?? "").toLowerCase(),
      `${c.id} descriptionContains`,
    ).toContain(ex.descriptionContains.toLowerCase());
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ai-helper-v2 250-case persona simulation", () => {
  it("contains exactly 250 strictly unique inputs across 10 personas (25 each)", () => {
    expect(CASES).toHaveLength(250);
    expect(
      new Set(CASES.map((c) => c.input.trim().toLowerCase())).size,
    ).toBe(250);

    const counts = new Map<PersonaId, number>();
    for (const c of CASES) {
      counts.set(c.persona, (counts.get(c.persona) ?? 0) + 1);
    }
    expect(counts.size).toBe(10);
    for (const [persona, count] of counts.entries()) {
      expect(count, persona).toBe(25);
    }
  });

  const probeBackoffCases = CASES.filter((c) => c.mode === "probeBackoff");
  const retweakCases = CASES.filter((c) => c.mode === "retweak");
  const offlineCases = CASES.filter(
    (c) =>
      c.mode === "offline503" ||
      c.mode === "offlineCooldown" ||
      c.mode === "offlineNetwork",
  );
  const internalCases = CASES.filter(
    (c) =>
      c.mode !== "probeBackoff" &&
      c.mode !== "retweak" &&
      c.mode !== "offline503" &&
      c.mode !== "offlineCooldown" &&
      c.mode !== "offlineNetwork",
  );

  it.each(probeBackoffCases)("$id [$persona]: $input", async (c) => {
    const snapshot = SNAPSHOTS[c.snapshot];
    const cooldownState: HelperCooldownState = {
      untilMs: 0,
      reason: null,
      consecutiveFailures: 0,
    };
    vi.spyOn(Date, "now").mockReturnValue(BASE_NOW);
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            code: "AI_SERVICE_UNAVAILABLE",
            error: "Unavailable",
          }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    await probeLiveAi(snapshot, { cooldownState, isOnline: () => true });
    await probeLiveAi(snapshot, { cooldownState, isOnline: () => true });
    await probeLiveAi(snapshot, { cooldownState, isOnline: () => true });
    const fourth = await probeLiveAi(snapshot, {
      cooldownState,
      isOnline: () => true,
    });
    expect(fourth.ok).toBe(c.expect.probeOk);
    expect(cooldownState.consecutiveFailures).toBe(
      c.expect.consecutiveFailures,
    );
    expect(cooldownState.untilMs - BASE_NOW).toBe(
      c.expect.preserveCooldownMs,
    );
    expect(isHelperLiveCooldownActive(BASE_NOW + 59_000, cooldownState)).toBe(
      true,
    );
    resetHelperLiveCooldown(cooldownState);
  });

  it.each(retweakCases)("$id [$persona]: $input", async (c) => {
    const snapshot = SNAPSHOTS[c.snapshot];
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await sendHelperChatMessage({
      request: { message: c.input, pageSnapshot: snapshot, history: [] },
      guidedSession: c.session ?? null,
      preferLiveForRetweak: true,
      isOnline: () => true,
      now: () => BASE_NOW,
    });
    if (c.expect.fetchNotCalled) {
      expect(fetchSpy).not.toHaveBeenCalled();
    }
    expect(res.ok).toBe(true);
    if (!res.ok) {
      throw new Error(`${c.id} expected ok response`);
    }
    if (c.expect.responseSource) {
      expect(res.responseSource).toBe(c.expect.responseSource);
    }
    assertSharedExpectations(c, res.data, res.nextGuidedSession);
  });

  it.each(offlineCases)("$id [$persona]: $input", async (c) => {
    const snapshot = SNAPSHOTS[c.snapshot];
    const cooldownState: HelperCooldownState =
      c.mode === "offlineCooldown"
        ? {
            untilMs: BASE_NOW + 60_000,
            reason: "UPSTREAM_UNAVAILABLE",
            consecutiveFailures: 3,
          }
        : { untilMs: 0, reason: null, consecutiveFailures: 0 };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      if (c.mode === "offlineNetwork") {
        return Promise.reject(new TypeError("Network offline"));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            code: "AI_SERVICE_UNAVAILABLE",
            error: "Unavailable",
          }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    const res = await sendHelperChatMessage({
      request: { message: c.input, pageSnapshot: snapshot, history: [] },
      guidedSession: c.session ?? null,
      cooldownState,
      isOnline: () => true,
      now: () => BASE_NOW,
    });

    if (c.expect.fetchNotCalled) {
      expect(fetchSpy).not.toHaveBeenCalled();
    }
    expect(res.ok).toBe(true);
    if (!res.ok) {
      throw new Error(`${c.id} expected ok response`);
    }
    if (c.expect.responseSource) {
      expect(res.responseSource).toBe(c.expect.responseSource);
    }
    if (c.expect.fallbackReason) {
      expect(res.fallbackReason).toBe(c.expect.fallbackReason);
    }
    assertSharedExpectations(c, res.data, res.nextGuidedSession);
    resetHelperLiveCooldown(cooldownState);
  });

  it.each(internalCases)("$id [$persona]: $input", (c) => {
    const snapshot = SNAPSHOTS[c.snapshot];
    const outcome = generateInternalHelperTurn(
      { message: c.input, pageSnapshot: snapshot, history: [] },
      c.session ?? null,
    );
    expect(outcome.result.reply).toBeDefined();
    if (c.expect.status) {
      const expectedStatus =
        c.expect.status === "HANDLED"
          ? HELPER_INTERNAL_TURN_STATUS.HANDLED
          : c.expect.status === "OUT_OF_SCOPE"
            ? HELPER_INTERNAL_TURN_STATUS.OUT_OF_SCOPE
            : HELPER_INTERNAL_TURN_STATUS.UNRECOGNIZED;
      expect(outcome.status, `${c.id} status`).toBe(expectedStatus);
    }
    assertSharedExpectations(c, outcome.result.reply, outcome.result.nextSession);
  });
});
