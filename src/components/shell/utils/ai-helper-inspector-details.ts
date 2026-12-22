import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import {
  HELPER_AMOUNT_GLOBAL_PATTERN,
  HELPER_AMOUNT_PATTERN,
  HELPER_CURRENCY_SYMBOL_SRC,
} from "@/utils/ai-helper-shared";
import { formatMinorUnits } from "@/utils/money";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const DATE_PATTERN =
  /^(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:,\s*\d{4})?|\d{4}-\d{2}-\d{2})$/i;
const AMOUNT_SOURCE = HELPER_AMOUNT_PATTERN.source;
const AMOUNT_PATTERN = HELPER_AMOUNT_PATTERN;
const AMOUNT_GLOBAL_PATTERN = HELPER_AMOUNT_GLOBAL_PATTERN;
const TOTAL_AMOUNT_PATTERN = new RegExp(
  `total\\s*:?\\s*(${AMOUNT_SOURCE})`,
  "i",
);
const CYCLE_SPEND_AMOUNT_PATTERN = new RegExp(
  `cycle\\s+spend\\s*:?\\s*(${AMOUNT_SOURCE})`,
  "i",
);
const LOOKS_LIKE_AMOUNT_PATTERN = new RegExp(
  `^(?:total\\s*:?\\s*)?${AMOUNT_SOURCE}$`,
  "i",
);
const KPI_VALUE_PATTERN = new RegExp(
  `${AMOUNT_SOURCE}|[+-]?\\d+(?:\\.\\d+)?%`,
  "i",
);
const PAID_AMOUNT_PATTERN = new RegExp(`Paid:\\s*(${AMOUNT_SOURCE})`, "i");
const SHARE_AMOUNT_PATTERN = new RegExp(`Share:\\s*(${AMOUNT_SOURCE})`, "i");
const NET_POSITION_AMOUNT_PATTERN = new RegExp(
  `Net Position\\s*(${AMOUNT_SOURCE})`,
  "i",
);
const ZERO_BALANCE_PATTERN = new RegExp(
  `^[+-]?${HELPER_CURRENCY_SYMBOL_SRC}\\s?0+(?:[.,]0{1,2})?$`,
  "i",
);
const STATUS_LOCKED_PATTERN = /\blocked\b/i;
const STATUS_OPEN_PATTERN = /\bopen\b/i;
const SETTLED_PATTERN = /\bsettled\b/i;
const SPLIT_RULE_PATTERN =
  /\b(\d+-way\s+equal(?:\s+split)?|equal\s+split|shares?\s+split|custom\s+split|exact\s+split|percent(?:age)?\s+split)\b/i;
const CATEGORY_KEYWORDS = [
  "entertainment",
  "groceries",
  "grocery",
  "dining",
  "food",
  "transport",
  "transportation",
  "travel",
  "trip",
  "lodging",
  "hotel",
  "utilities",
  "rent",
  "housing",
  "residential",
  "household",
  "shopping",
  "health",
  "bills",
  "subscriptions",
  "coffee",
  "snacks",
  "friends",
  "roommates",
  "project",
  "work",
  "general",
  "other",
] as const;

export function formatCycleLabel(cycleSlug: string | null | undefined): string {
  if (!cycleSlug) return "the current billing cycle";
  const match = /^(\d{4})-(\d{2})$/.exec(cycleSlug.trim());
  if (!match) return cycleSlug;
  const monthName = MONTH_NAMES[Number(match[2]) - 1];
  return monthName ? `${monthName} ${match[1]}` : cycleSlug;
}

export function cleanText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export function getGroupName(snapshot: HelperPageSnapshotRequest): string {
  return snapshot.activeGroupName?.trim() || "your selected group";
}

function formatCents(cents: number, currency: string | null): string {
  return formatMinorUnits(cents, currency ?? "USD");
}

function getDirectLines(el: Element): string[] {
  const nodes = Array.from(
    el.querySelectorAll("div, span, p, h1, h2, h3, h4, strong"),
  );
  const lines: string[] = [];
  for (const node of nodes) {
    if (node.children.length > 0) continue;
    const text = cleanText(node.textContent);
    if (text && !lines.includes(text)) lines.push(text);
  }
  if (lines.length === 0) {
    const raw = cleanText(el.textContent);
    if (raw) lines.push(raw);
  }
  return lines;
}

function findMatchingExpense(
  rowText: string,
  snapshot: HelperPageSnapshotRequest,
): NonNullable<HelperPageSnapshotRequest["expenses"]>[number] | null {
  const expenses = snapshot.expenses;
  if (!expenses || expenses.length === 0) return null;
  const normalized = rowText.toLowerCase();
  for (const expense of expenses) {
    const desc = cleanText(expense.description).toLowerCase();
    if (desc && normalized.includes(desc)) return expense;
  }
  return null;
}

function findMatchingGroup(
  cardText: string,
  snapshot: HelperPageSnapshotRequest,
): NonNullable<HelperPageSnapshotRequest["groups"]>[number] | null {
  const groups = snapshot.groups;
  if (!groups || groups.length === 0) return null;
  const normalized = cardText.toLowerCase();
  for (const group of groups) {
    const name = cleanText(group.name).toLowerCase();
    if (name && normalized.includes(name)) return group;
  }
  return null;
}

function isKnownCategory(text: string): boolean {
  const lower = text.toLowerCase();
  return CATEGORY_KEYWORDS.some(
    (kw) => lower === kw || lower === `${kw} & social`,
  );
}

function isSplitRuleText(text: string): boolean {
  return (
    SPLIT_RULE_PATTERN.test(text) ||
    /\b(\d+-way|equal|shares?|custom|exact|percent)\b/i.test(text)
  );
}

function looksLikeStatus(text: string): boolean {
  return /^(locked|open|settled|pending|reconciled|draft)$/i.test(text);
}

function looksLikeAmount(text: string): boolean {
  return LOOKS_LIKE_AMOUNT_PATTERN.test(text);
}

function looksLikePerson(text: string): boolean {
  if (text.toLowerCase() === "you") return true;
  if (DATE_PATTERN.test(text) || looksLikeStatus(text) || looksLikeAmount(text))
    return false;
  if (isKnownCategory(text) || isSplitRuleText(text)) return false;
  return /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}$/.test(text);
}

export function explainExpenseRow(
  el: HTMLElement,
  snapshot: HelperPageSnapshotRequest,
): string {
  const cells = Array.from(el.querySelectorAll("td"));
  const rowText = cleanText(el.textContent);
  const matchedExpense = findMatchingExpense(rowText, snapshot);
  const cycleLabel = formatCycleLabel(snapshot.cycleSlug);
  const groupName = getGroupName(snapshot);

  if (cells.length === 0 && !matchedExpense && !rowText) {
    const base = `This row shows a logged expense in ${groupName} with who paid, the category, and the total.`;
    return snapshot.isCycleLocked
      ? `${base} Because ${cycleLabel} is locked, changes require an adjustment instead of direct edits.`
      : `${base} You can edit it or add an adjustment while ${cycleLabel} is open.`;
  }

  let date = "";
  let merchant = matchedExpense ? cleanText(matchedExpense.description) : "";
  let category = "";
  let paidBy = "";
  let total = "";
  let share = "";
  let status: "locked" | "open" | null = null;

  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i];
    const text = cleanText(cell?.textContent);
    if (!text) continue;

    if (STATUS_LOCKED_PATTERN.test(text) && !STATUS_OPEN_PATTERN.test(text))
      status = "locked";
    else if (
      STATUS_OPEN_PATTERN.test(text) &&
      !STATUS_LOCKED_PATTERN.test(text)
    )
      status = "open";

    const totalMatch = TOTAL_AMOUNT_PATTERN.exec(text);
    if (totalMatch && totalMatch[1]) total = totalMatch[1];

    const lines = cell ? getDirectLines(cell) : [text];
    for (const line of lines) {
      if (!date && DATE_PATTERN.test(line)) {
        date = line;
        continue;
      }
      if (!status && /^locked$/i.test(line)) {
        status = "locked";
        continue;
      }
      if (!status && /^open$/i.test(line)) {
        status = "open";
        continue;
      }
      if (TOTAL_AMOUNT_PATTERN.test(line)) {
        const m = TOTAL_AMOUNT_PATTERN.exec(line);
        if (m?.[1]) total = m[1];
        continue;
      }
      const lineAmounts = line.match(AMOUNT_GLOBAL_PATTERN);
      if (lineAmounts && lineAmounts.length > 0) {
        for (const amt of lineAmounts) {
          if (amt.startsWith("+") || amt.startsWith("-")) {
            if (!share) share = amt;
          } else if (!total) total = amt;
        }
        continue;
      }
      if (!category && isKnownCategory(line)) {
        category = line;
        continue;
      }
      if (isSplitRuleText(line)) continue;
      if (/^paid\s+by\s+/i.test(line)) {
        paidBy = cleanText(line.replace(/^paid\s+by\s+/i, ""));
        continue;
      }
      if (!merchant && !looksLikeStatus(line) && !DATE_PATTERN.test(line)) {
        merchant = line;
        continue;
      }
      if (
        !paidBy &&
        merchant &&
        line !== merchant &&
        looksLikePerson(line) &&
        i >= 2
      )
        paidBy = line;
    }
  }

  if (!total && matchedExpense)
    total = formatCents(matchedExpense.amountCents, snapshot.currency);
  if (!status) {
    if (
      STATUS_LOCKED_PATTERN.test(rowText) &&
      !STATUS_OPEN_PATTERN.test(rowText)
    )
      status = "locked";
    else if (
      STATUS_OPEN_PATTERN.test(rowText) &&
      !STATUS_LOCKED_PATTERN.test(rowText)
    )
      status = "open";
    else status = snapshot.isCycleLocked ? "locked" : "open";
  }

  if (!merchant && !total && !category) {
    const base = `This row shows a logged expense in ${groupName} with who paid, the category, and the total.`;
    return status === "locked"
      ? `${base} It's currently locked, so it can't be edited directly.`
      : `${base} Since it's open, you can edit it or add an adjustment.`;
  }

  const descriptorParts: string[] = [];
  if (total) descriptorParts.push(total);
  if (category) descriptorParts.push(category);
  const descriptor =
    descriptorParts.length > 0
      ? `the ${descriptorParts.join(" ")} expense`
      : "an expense";

  const detailParts: string[] = [];
  if (paidBy && date) detailParts.push(`paid by ${paidBy} on ${date}`);
  else if (paidBy) detailParts.push(`paid by ${paidBy}`);
  else if (date) detailParts.push(`logged on ${date}`);
  if (share) detailParts.push(`your share ${share}`);

  const forClause = merchant ? ` for ${merchant}` : "";
  const parens = detailParts.length > 0 ? ` (${detailParts.join(", ")})` : "";
  const secondSentence =
    status === "locked"
      ? "It's currently locked, so it can't be edited directly."
      : "Since it's open, you can edit it or add an adjustment.";
  return `This row is ${descriptor}${forClause}${parens}. ${secondSentence}`;
}

export function explainSplitGroupCard(
  el: HTMLElement,
  snapshot: HelperPageSnapshotRequest,
): string {
  const cardText = cleanText(el.textContent);
  if (!cardText) {
    return "This card shows a split group's split rule, members, cycle spend, and your net balance. Click it to view or manage that group.";
  }

  const matchedGroup = findMatchingGroup(cardText, snapshot);
  const heading = el.querySelector(
    "h1, h2, h3, h4, [data-testid*='group-name']",
  );
  const lines = getDirectLines(el);
  const name =
    cleanText(heading?.textContent) ||
    (matchedGroup ? cleanText(matchedGroup.name) : "") ||
    lines.find(
      (line) =>
        !looksLikeAmount(line) &&
        !looksLikeStatus(line) &&
        !isKnownCategory(line) &&
        !isSplitRuleText(line),
    ) ||
    "";

  if (!name) {
    return "This card shows a split group's split rule, members, cycle spend, and your net balance. Click it to view or manage that group.";
  }

  let category = "";
  let splitRule = "";
  let cycleSpend = "";
  let netBalance = "";
  const isSettled = SETTLED_PATTERN.test(cardText);

  const spendMatch =
    CYCLE_SPEND_AMOUNT_PATTERN.exec(lines.join(" ")) ??
    CYCLE_SPEND_AMOUNT_PATTERN.exec(cardText);
  if (spendMatch?.[1]) cycleSpend = spendMatch[1];

  for (const line of lines) {
    if (line === name) continue;
    if (!category && isKnownCategory(line)) {
      category = line;
      continue;
    }
    if (!splitRule && isSplitRuleText(line)) {
      splitRule = line;
      continue;
    }
    const amounts = line.match(AMOUNT_GLOBAL_PATTERN);
    if (amounts && amounts.length > 0) {
      for (const amt of amounts) {
        if (amt.startsWith("+") || amt.startsWith("-")) {
          if (!netBalance) netBalance = amt;
        } else if (!cycleSpend && !/net|balance|owed|owe/i.test(line))
          cycleSpend = amt;
      }
    }
  }

  const metaParts = [category, splitRule].filter(Boolean);
  const meta = metaParts.length > 0 ? ` (${metaParts.join(", ")})` : "";
  const spendClause = cycleSpend ? `Cycle spend is ${cycleSpend}` : "";

  if (isSettled) {
    const second = spendClause
      ? `${spendClause} and all balances are settled.`
      : "All balances are currently settled.";
    return `This card is ${name}${meta}. ${second}`;
  }
  if (netBalance.startsWith("+")) {
    const prefix = spendClause
      ? `${spendClause} and you're owed ${netBalance}`
      : `You're owed ${netBalance}`;
    return `This card is ${name}${meta}. ${prefix}—click it to view expenses or balances.`;
  }
  if (netBalance.startsWith("-")) {
    const prefix = spendClause
      ? `${spendClause} and you owe ${netBalance}`
      : `You owe ${netBalance}`;
    return `This card is ${name}${meta}. ${prefix}—click it to view expenses or balances.`;
  }
  if (spendClause)
    return `This card is ${name}${meta}. ${spendClause}—click it to view expenses or balances.`;
  return `This card is ${name}${meta}. Click it to view expenses, split rules, or balances.`;
}

function findKpiFromSnapshot(
  snapshot: HelperPageSnapshotRequest,
  keywords: readonly string[],
): { label: string; value: string } | null {
  return (
    snapshot.visibleKpis.find((kpi) => {
      const label = kpi.label.toLowerCase();
      return keywords.some((kw) => label.includes(kw));
    }) ?? null
  );
}

export function explainSummaryKpiCard(
  el: HTMLElement,
  snapshot: HelperPageSnapshotRequest,
  options?: { defaultLabel?: string; keywords?: readonly string[] },
): string {
  const cycleLabel = formatCycleLabel(snapshot.cycleSlug);
  const groupName = getGroupName(snapshot);
  const lines = getDirectLines(el);

  let label = "";
  let value = "";
  for (const line of lines) {
    const match = KPI_VALUE_PATTERN.exec(line);
    if (match && !value && line.length <= 24) {
      value = match[0];
      continue;
    }
    if (!label && !AMOUNT_PATTERN.test(line) && line.length <= 48) label = line;
  }

  const snapshotMatch = options?.keywords
    ? findKpiFromSnapshot(snapshot, options.keywords)
    : null;
  if (!value && snapshotMatch?.value) value = snapshotMatch.value;
  if (!label) label = options?.defaultLabel || snapshotMatch?.label || "";

  const normalizedLabel = label.toLowerCase();
  if (
    normalizedLabel.includes("net") ||
    normalizedLabel.includes("settlement balance")
  ) {
    const displayLabel = label || "Net Balance";
    if (!value)
      return `This card shows whether ${groupName} owes you money or you owe others for ${cycleLabel}.`;
    if (value.startsWith("-"))
      return `This card shows your ${displayLabel} is ${value} for ${cycleLabel}, meaning you owe that amount until a settlement is confirmed.`;
    if (ZERO_BALANCE_PATTERN.test(value))
      return `This card shows your ${displayLabel} is ${value} for ${cycleLabel}, meaning balances are settled right now.`;
    return `This card shows your ${displayLabel} is ${value} for ${cycleLabel}, meaning the group owes you that amount until a settlement is confirmed.`;
  }
  if (
    normalizedLabel.includes("total spent") ||
    normalizedLabel.includes("total spend")
  ) {
    return value
      ? `This card shows ${label || "Total Spent"} is ${value} for ${groupName} in ${cycleLabel}.`
      : `This card tracks the combined shared spending logged in ${groupName} during ${cycleLabel}.`;
  }
  if (normalizedLabel.includes("you owe")) {
    return value
      ? `This card shows ${label || "You Owe"} is ${value} for ${groupName} in ${cycleLabel}, which you still need to repay to other members.`
      : `This card summarizes the total amount you still need to repay to other members in ${groupName} for ${cycleLabel}.`;
  }
  if (
    normalizedLabel.includes("mom") ||
    normalizedLabel.includes("month-over-month") ||
    normalizedLabel.includes("delta")
  ) {
    return value
      ? `This card shows ${label || "Month-over-Month Change"} is ${value} for ${groupName} in ${cycleLabel} compared against the previous month.`
      : `This card compares ${cycleLabel} spending against the previous month for ${groupName}.`;
  }
  if (label && value)
    return `This card shows ${label} is ${value} for ${groupName} in ${cycleLabel}.`;
  if (value)
    return `This card shows ${value} for ${groupName} in ${cycleLabel}.`;
  if (label)
    return `This card tracks ${label} for ${groupName} in ${cycleLabel}.`;
  return `This card summarizes a key spending metric for ${groupName} in ${cycleLabel}.`;
}

export function explainReportCard(el: HTMLElement): string {
  const heading = el.querySelector("h1, h2, h3, h4, strong");
  const title = cleanText(heading?.textContent) || getDirectLines(el)[0] || "";
  if (!title)
    return "This card opens a saved report or template so you can inspect and export its breakdown.";
  const suffix = /\breport$/i.test(title) ? "" : " report";
  return `This card is the ${title}${suffix}—click it to open the full breakdown or export it.`;
}

export function explainReportRow(
  el: HTMLElement,
  snapshot: HelperPageSnapshotRequest,
): string {
  const cells = Array.from(el.querySelectorAll("td"));
  const rowText = cleanText(el.textContent);
  const matchedExpense = findMatchingExpense(rowText, snapshot);
  const cycleLabel = formatCycleLabel(snapshot.cycleSlug);

  if (cells.length === 0 && !matchedExpense && !rowText) {
    return `This row shows an individual line item in the report for ${cycleLabel}.`;
  }

  let title = matchedExpense ? cleanText(matchedExpense.description) : "";
  let amount = "";
  let category = "";

  for (const cell of cells) {
    for (const line of getDirectLines(cell)) {
      if (
        DATE_PATTERN.test(line) ||
        looksLikeStatus(line) ||
        isSplitRuleText(line)
      )
        continue;
      const amtMatch = AMOUNT_PATTERN.exec(line);
      if (amtMatch && !amount) {
        amount = amtMatch[0];
        continue;
      }
      if (!category && isKnownCategory(line)) {
        category = line;
        continue;
      }
      if (!title && !looksLikeAmount(line)) title = line;
    }
  }

  if (!amount && matchedExpense)
    amount = formatCents(matchedExpense.amountCents, snapshot.currency);
  if (!title)
    return `This row shows an individual line item in the report for ${cycleLabel}.`;
  const meta = [amount, category].filter(Boolean);
  return `This row shows ${title}${meta.length > 0 ? ` (${meta.join(", ")})` : ""} included in this report's totals.`;
}

export function explainMemberBalanceCard(el: HTMLElement): string {
  const rawName = cleanText(el.querySelector("h3, h4")?.textContent).replace(
    /\s*\(You\)\s*$/i,
    "",
  );
  const cardText =
    Array.from(el.querySelectorAll("div, span, p, h1, h2, h3, h4, strong"))
      .filter((n) => n.children.length === 0)
      .map((n) => cleanText(n.textContent))
      .filter(Boolean)
      .join(" ") || cleanText(el.textContent);
  if (!rawName && !cardText) {
    return "This card shows a group member's paid total, share of costs, net position, and settlement status.";
  }
  const role = /\bFormer Member\b/i.test(cardText)
    ? "Former Member"
    : /\bOwner\b/i.test(cardText)
      ? "Owner"
      : /\bMember\b/i.test(cardText)
        ? "Member"
        : "";
  const paid = PAID_AMOUNT_PATTERN.exec(cardText)?.[1] ?? "";
  const share = SHARE_AMOUNT_PATTERN.exec(cardText)?.[1] ?? "";
  const net = NET_POSITION_AMOUNT_PATTERN.exec(cardText)?.[1] ?? "";
  const status =
    /\b(Owed to you|Owed by group|Owes group|Settled|Former)\b/i.exec(
      cardText,
    )?.[1] ?? "";
  if (!rawName)
    return "This card shows a group member's paid total, share of costs, net position, and settlement status.";
  const rolePart = role ? ` (${role})` : "";
  const metrics = [
    paid ? `paid ${paid}` : "",
    share ? `share ${share}` : "",
  ].filter(Boolean);
  const netPart = net
    ? `${metrics.length > 0 ? ", with " : ""}a net position of ${net}${status ? ` (${status})` : ""}`
    : status
      ? ` (${status})`
      : "";
  if (metrics.length === 0 && !netPart)
    return `This card shows ${rawName}'s balance${rolePart} and settlement status in this group.`;
  return `This card shows ${rawName}'s balance${rolePart}: ${metrics.join(", ")}${netPart}.`;
}

export function explainSettlementTransferRow(el: HTMLElement): string {
  const joinedText = Array.from(
    el.querySelectorAll("div, span, p, h1, h2, h3, h4, strong"),
  )
    .filter((n) => n.children.length === 0)
    .map((n) => cleanText(n.textContent))
    .filter(Boolean)
    .join(" ");
  const rawText = cleanText(el.textContent);
  const amount =
    AMOUNT_PATTERN.exec(joinedText)?.[0] ??
    AMOUNT_PATTERN.exec(rawText)?.[0] ??
    "";
  const names = Array.from(el.querySelectorAll("span"))
    .map((s) => cleanText(s.textContent))
    .filter(
      (t) =>
        t &&
        !AMOUNT_PATTERN.test(t) &&
        !/^(Mark Settled|Pay|Remind|\d+h)$/i.test(t),
    );
  const from = names[0] ?? "";
  const to = names[1] ?? "";
  const actionBtn = Array.from(el.querySelectorAll("button")).find((b) =>
    /\b(Mark Settled|Pay)\b/i.test(cleanText(b.textContent)),
  );
  const isPay =
    actionBtn &&
    /\bPay\b/i.test(cleanText(actionBtn.textContent)) &&
    !/Mark Settled/i.test(cleanText(actionBtn.textContent));
  if (from && to && amount) {
    const action = isPay
      ? "Click Pay to record the payment."
      : "Click Mark Settled once the payment is confirmed.";
    return `This row shows a ${amount} settlement from ${from} to ${to}. ${action}`;
  }
  return "This row shows a consolidated settlement transfer between group members to clear current balances.";
}

export function explainGroupDetailsCard(el: HTMLElement): string {
  const input = el.querySelector<HTMLInputElement>("input");
  const groupName = cleanText(input?.value);
  const selectedBtn = el.querySelector<HTMLButtonElement>(
    'button[aria-pressed="true"], button[aria-checked="true"]',
  );
  const category = cleanText(selectedBtn?.textContent);
  if (groupName && category)
    return `This card lets you rename ${groupName} or change its category (currently ${category}).`;
  if (groupName)
    return `This card lets you rename ${groupName} or change its category.`;
  if (category)
    return `This card lets you rename this group or change its category (currently ${category}).`;
  return "This card lets you rename this group or change its category.";
}

export function explainGroupSplitRulesCard(el: HTMLElement): string {
  const activeMethodEl = el.querySelector<HTMLElement>(
    '[role="radio"][aria-checked="true"], button[aria-pressed="true"], [data-state="active"]',
  );
  const method = cleanText(activeMethodEl?.textContent);
  if (method)
    return `This card sets how new expenses split in this group (currently ${method}), along with the group currency and cycle reset day.`;
  return "This card sets how new expenses split in this group, along with the group currency and cycle reset day.";
}

export function explainGroupMembersCard(el: HTMLElement): string {
  const joined =
    Array.from(el.querySelectorAll("div, span, p, h1, h2, h3, h4, strong"))
      .filter((n) => n.children.length === 0)
      .map((n) => cleanText(n.textContent))
      .filter(Boolean)
      .join(" ") || cleanText(el.textContent);
  const countMatch = /\b(\d+)\s+members?\b/i.exec(joined);
  if (countMatch?.[1]) {
    const count = Number(countMatch[1]);
    return `This card lists the ${count} active ${count === 1 ? "member" : "members"} in this group and their roles, and lets owners remove members.`;
  }
  return "This card lists the active members in this group and their roles, and lets owners remove members.";
}

export function explainSettingsProfileCard(el: HTMLElement): string {
  const text = cleanText(el.textContent);
  const currency = /Currency:\s*([A-Z]{3})/i.exec(text)?.[1] ?? "";
  const nameEl = el.querySelector("div.text-base.font-semibold, h3, strong");
  const name = cleanText(nameEl?.textContent);
  const details = [name, currency].filter(Boolean);
  if (details.length > 0)
    return `This card shows your verified account profile (${details.join(", ")}) and your locked primary email.`;
  return "This card shows your verified account profile and your locked primary email.";
}
