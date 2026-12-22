import type { HelperChatResource } from "@/dto/ai-helper";
import type { GuidedFlowOption } from "./ai-helper-ui-types";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ZERO_DECIMAL_CURRENCIES = Object.freeze(["JPY", "KRW", "VND", "IDR"]);
const MAX_HELPER_AMOUNT_INPUT_LENGTH = 32;
const UNSIGNED_INT_RE = /^\d+$/;
const COMMA_GROUPED_RE = /^\d{1,3}(?:,\d{3})+$/;
const DOT_GROUPED_RE = /^\d{1,3}(?:\.\d{3})+$/;
const FRAC_1_2_RE = /^\d{1,2}$/;

export const HELPER_CURRENCY_SYMBOL_SRC =
  "(?:\\b(?:USD|EUR|GBP|SGD|IDR|JPY|KRW|VND|Rp)\\.?\\s?|S\\$|US\\$|CA\\$|A\\$|MX\\$|[€£¥₩₫$])";

const HELPER_AMOUNT_SOURCE = `[+-]?${HELPER_CURRENCY_SYMBOL_SRC}\\s?\\d+(?:[.,]\\d{3})*(?:[.,]\\d{1,2})?`;

export const HELPER_AMOUNT_PATTERN = new RegExp(HELPER_AMOUNT_SOURCE, "i");

export const HELPER_AMOUNT_GLOBAL_PATTERN = new RegExp(
  HELPER_AMOUNT_SOURCE,
  "gi",
);

const STRICT_NUMBER_BODY_SRC = "(\\d+(?:[.,]\\d+)*)";

export const HELPER_STRICT_POSITIVE_AMOUNT_RE = new RegExp(
  `^(?:${HELPER_CURRENCY_SYMBOL_SRC}\\s?)?${STRICT_NUMBER_BODY_SRC}$`,
  "i",
);

export const HELPER_STRICT_SIGNED_AMOUNT_RE = new RegExp(
  `^([+-])?\\s?(?:${HELPER_CURRENCY_SYMBOL_SRC}\\s?)?${STRICT_NUMBER_BODY_SRC}$`,
  "i",
);

export interface ParseHelperMinorUnitsOptions {
  allowSigned?: boolean;
}

export function parseHelperMinorUnits(
  raw: string,
  currency: string | null,
  options: ParseHelperMinorUnitsOptions = {},
): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_HELPER_AMOUNT_INPUT_LENGTH) {
    return null;
  }
  const allowSigned = options.allowSigned ?? false;
  const match = (
    allowSigned
      ? HELPER_STRICT_SIGNED_AMOUNT_RE
      : HELPER_STRICT_POSITIVE_AMOUNT_RE
  ).exec(trimmed);
  if (!match) return null;

  const sign = allowSigned && match[1] === "-" ? -1 : 1;
  const numStr = allowSigned ? match[2] : match[1];
  if (!numStr) return null;

  const isZeroDec = currency
    ? ZERO_DECIMAL_CURRENCIES.includes(currency.toUpperCase())
    : false;
  let parsed: { whole: number; fracRaw: string } | null = null;
  const hasComma = numStr.includes(",");
  const hasDot = numStr.includes(".");

  if (!hasComma && !hasDot) {
    if (UNSIGNED_INT_RE.test(numStr)) {
      parsed = { whole: Number(numStr), fracRaw: "" };
    }
  } else if (hasComma && hasDot) {
    const lastComma = numStr.lastIndexOf(",");
    const lastDot = numStr.lastIndexOf(".");
    const decIdx = Math.max(lastComma, lastDot);
    const intPart = numStr.slice(0, decIdx);
    const fracPart = numStr.slice(decIdx + 1);
    const isEuropean = lastComma > lastDot;
    const groupedRe = isEuropean ? DOT_GROUPED_RE : COMMA_GROUPED_RE;
    if (groupedRe.test(intPart) && FRAC_1_2_RE.test(fracPart)) {
      const wholeDigits = intPart.replaceAll(isEuropean ? "." : ",", "");
      parsed = { whole: Number(wholeDigits), fracRaw: fracPart };
    }
  } else if (hasComma) {
    const parts = numStr.split(",");
    if (parts.length > 2) {
      if (COMMA_GROUPED_RE.test(numStr)) {
        parsed = { whole: Number(numStr.replaceAll(",", "")), fracRaw: "" };
      }
    } else {
      const [left = "", right = ""] = parts;
      if (FRAC_1_2_RE.test(right) && UNSIGNED_INT_RE.test(left)) {
        parsed = { whole: Number(left), fracRaw: right };
      } else if (
        right.length === 3 &&
        !left.startsWith("0") &&
        COMMA_GROUPED_RE.test(numStr)
      ) {
        parsed = { whole: Number(`${left}${right}`), fracRaw: "" };
      }
    }
  } else {
    const parts = numStr.split(".");
    if (parts.length > 2) {
      if (isZeroDec && DOT_GROUPED_RE.test(numStr)) {
        parsed = { whole: Number(numStr.replaceAll(".", "")), fracRaw: "" };
      }
    } else {
      const [left = "", right = ""] = parts;
      if (FRAC_1_2_RE.test(right) && UNSIGNED_INT_RE.test(left)) {
        parsed = { whole: Number(left), fracRaw: right };
      } else if (
        isZeroDec &&
        right.length === 3 &&
        !left.startsWith("0") &&
        DOT_GROUPED_RE.test(numStr)
      ) {
        parsed = { whole: Number(`${left}${right}`), fracRaw: "" };
      }
    }
  }
  if (!parsed) return null;

  if (isZeroDec && parsed.fracRaw && Number(parsed.fracRaw) > 0) {
    return null;
  }

  const absMinor = isZeroDec
    ? parsed.whole
    : parsed.whole * 100 + Number(parsed.fracRaw.padEnd(2, "0").slice(0, 2));
  if (!Number.isSafeInteger(absMinor) || absMinor === 0) {
    return null;
  }

  const result = sign * absMinor;
  return result === 0 ? 0 : result;
}

export function formatHelperMinorUnits(
  amountCents: number,
  currency: string | null,
): string {
  const upper = currency?.toUpperCase() ?? "USD";
  if (ZERO_DECIMAL_CURRENCIES.includes(upper)) return `${upper} ${amountCents}`;
  const abs = Math.abs(amountCents);
  return `${amountCents < 0 ? "-" : ""}${upper} ${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function isValidHelperIsoDate(raw: string): boolean {
  if (!ISO_DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function matchHelperFlowOption(
  input: string,
  options: readonly GuidedFlowOption[],
  allowIndex = false,
): GuidedFlowOption | null {
  const normalized = input.trim().toLowerCase();
  if (!normalized) return null;
  const direct = options.find(
    (opt) =>
      opt.value.toLowerCase() === normalized ||
      opt.label.toLowerCase() === normalized,
  );
  if (direct) return direct;
  if (allowIndex && /^\d+$/.test(normalized)) {
    const idx = Number(normalized) - 1;
    if (idx >= 0 && idx < options.length) return options[idx] ?? null;
  }
  if (normalized.length >= 2) {
    const tokenRe = new RegExp(
      `\\b${normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
      "i",
    );
    const tokenMatches = options.filter(
      (opt) => tokenRe.test(opt.label) || tokenRe.test(opt.value),
    );
    if (tokenMatches.length === 1) return tokenMatches[0] ?? null;

    const substringMatches = options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(normalized) ||
        opt.value.toLowerCase().includes(normalized),
    );
    if (substringMatches.length === 1) return substringMatches[0] ?? null;
  }
  return null;
}

export function makeHelperExplanation(
  message: string,
  followUpChips: string[] = [],
): HelperChatResource {
  return {
    kind: "EXPLANATION",
    message,
    capabilities: [],
    followUpChips,
    actionProposal: null,
    actionPreviewFields: [],
    redirectProposal: null,
  };
}
