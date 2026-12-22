import type { HelperChatResource } from "@/dto/ai-helper";
import type { GuidedFlowOption } from "./ai-helper-ui-types";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ZERO_DECIMAL_CURRENCIES = Object.freeze(["JPY", "KRW", "VND", "IDR"]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
  const tokenRe = new RegExp(`\\b${escapeRegExp(normalized)}\\b`, "i");
  const partialMatches = options.filter((opt) => {
    const valueLower = opt.value.toLowerCase();
    const labelLower = opt.label.toLowerCase();
    return (
      tokenRe.test(opt.label) ||
      tokenRe.test(opt.value) ||
      (normalized.length >= 3 &&
        (labelLower.includes(normalized) || valueLower.includes(normalized)))
    );
  });
  return partialMatches.length === 1 ? (partialMatches[0] ?? null) : null;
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
