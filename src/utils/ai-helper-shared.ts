import type { HelperChatResource } from "@/dto/ai-helper";
import type { GuidedFlowOption } from "./ai-helper-ui-types";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ZERO_DECIMAL_CURRENCIES = Object.freeze(["JPY", "KRW", "VND", "IDR"]);
const MAX_HELPER_AMOUNT_INPUT_LENGTH = 32;
const UNSIGNED_INT_RE = /^\d+$/;
const COMMA_GROUPED_RE = /^\d{1,3}(?:,\d{3})+$/;
const DOT_GROUPED_RE = /^\d{1,3}(?:\.\d{3})+$/;
const FRAC_1_2_RE = /^\d{1,2}$/;

/**
 * Shared multi-currency symbol/code prefix source covering
 * USD, EUR, GBP, SGD, IDR, JPY, KRW, and VND (plus common dollar variants).
 */
export const HELPER_CURRENCY_SYMBOL_SRC =
  "(?:\\b(?:USD|EUR|GBP|SGD|IDR|JPY|KRW|VND|Rp)\\.?\\s?|S\\$|US\\$|CA\\$|A\\$|MX\\$|[€£¥₩₫$])";

const HELPER_AMOUNT_SOURCE = `[+-]?${HELPER_CURRENCY_SYMBOL_SRC}\\s?\\d+(?:[.,]\\d{3})*(?:[.,]\\d{1,2})?`;

/** Non-global multi-currency amount matcher (safe for repeated .test/.exec). */
export const HELPER_AMOUNT_PATTERN = new RegExp(HELPER_AMOUNT_SOURCE, "i");

/** Global multi-currency amount matcher for extracting all amounts in text. */
export const HELPER_AMOUNT_GLOBAL_PATTERN = new RegExp(
  HELPER_AMOUNT_SOURCE,
  "gi",
);

const STRICT_NUMBER_BODY_SRC = "(\\d+(?:[.,]\\d+)*)";

/** Strict positive amount matcher (optional currency symbol/code prefix). */
export const HELPER_STRICT_POSITIVE_AMOUNT_RE = new RegExp(
  `^(?:${HELPER_CURRENCY_SYMBOL_SRC}\\s?)?${STRICT_NUMBER_BODY_SRC}$`,
  "i",
);

/** Strict signed amount matcher (optional leading +/- and currency prefix). */
export const HELPER_STRICT_SIGNED_AMOUNT_RE = new RegExp(
  `^([+-])?\\s?(?:${HELPER_CURRENCY_SYMBOL_SRC}\\s?)?${STRICT_NUMBER_BODY_SRC}$`,
  "i",
);

export interface ParseHelperMinorUnitsOptions {
  allowSigned?: boolean;
}

function parseHelperNumericParts(
  numStr: string,
  isZeroDec: boolean,
): { whole: number; fracRaw: string } | null {
  const hasComma = numStr.includes(",");
  const hasDot = numStr.includes(".");

  if (!hasComma && !hasDot) {
    if (!UNSIGNED_INT_RE.test(numStr)) return null;
    return { whole: Number(numStr), fracRaw: "" };
  }

  if (hasComma && hasDot) {
    const lastComma = numStr.lastIndexOf(",");
    const lastDot = numStr.lastIndexOf(".");
    const decIdx = Math.max(lastComma, lastDot);
    const intPart = numStr.slice(0, decIdx);
    const fracPart = numStr.slice(decIdx + 1);
    const isEuropean = lastComma > lastDot;
    const groupedRe = isEuropean ? DOT_GROUPED_RE : COMMA_GROUPED_RE;
    if (!groupedRe.test(intPart) || !FRAC_1_2_RE.test(fracPart)) {
      return null;
    }
    const wholeDigits = intPart.replaceAll(isEuropean ? "." : ",", "");
    return { whole: Number(wholeDigits), fracRaw: fracPart };
  }

  if (hasComma) {
    const parts = numStr.split(",");
    if (parts.length > 2) {
      if (!COMMA_GROUPED_RE.test(numStr)) return null;
      return { whole: Number(numStr.replaceAll(",", "")), fracRaw: "" };
    }
    const [left = "", right = ""] = parts;
    if (FRAC_1_2_RE.test(right) && UNSIGNED_INT_RE.test(left)) {
      return { whole: Number(left), fracRaw: right };
    }
    if (
      right.length === 3 &&
      !left.startsWith("0") &&
      COMMA_GROUPED_RE.test(numStr)
    ) {
      return { whole: Number(`${left}${right}`), fracRaw: "" };
    }
    return null;
  }

  // Only dot separator present.
  const parts = numStr.split(".");
  if (parts.length > 2) {
    if (!isZeroDec || !DOT_GROUPED_RE.test(numStr)) return null;
    return { whole: Number(numStr.replaceAll(".", "")), fracRaw: "" };
  }
  const [left = "", right = ""] = parts;
  if (FRAC_1_2_RE.test(right) && UNSIGNED_INT_RE.test(left)) {
    return { whole: Number(left), fracRaw: right };
  }
  if (
    isZeroDec &&
    right.length === 3 &&
    !left.startsWith("0") &&
    DOT_GROUPED_RE.test(numStr)
  ) {
    return { whole: Number(`${left}${right}`), fracRaw: "" };
  }
  return null;
}

/**
 * Parses a human-entered or UI-extracted multi-currency amount into integer minor units.
 * Rejects inputs > 32 chars, ambiguous comma/dot formats, fractional zero-decimal amounts,
 * zero values, and non-safe integers. Never blindly strips commas.
 */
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
  const parsed = parseHelperNumericParts(numStr, isZeroDec);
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
