import { parseCurrencyInputToMinorUnits } from "@/utils/money";
import { formatMinorUnitsPlain } from "./expense-modal-helpers";

export function computeTaxTipExactAllocation(params: {
  selectedMemberIds: readonly string[];
  exactInputs: Record<string, string>;
  baseCurrency: string;
  taxInput: string;
  taxMode: "percent" | "amount";
  tipInput: string;
  tipMode: "percent" | "amount";
}):
  | { ok: true; nextExact: Record<string, string>; newTotalFormatted: string }
  | { ok: false; error: string } {
  const {
    selectedMemberIds,
    exactInputs,
    baseCurrency,
    taxInput,
    taxMode,
    tipInput,
    tipMode,
  } = params;

  const dishById = new Map<string, number>();
  let subtotalCents = 0;
  for (const id of selectedMemberIds) {
    const parsed = parseCurrencyInputToMinorUnits(
      exactInputs[id] ?? "",
      baseCurrency,
    );
    const dishCents = parsed !== null && parsed > 0 ? parsed : 0;
    dishById.set(id, dishCents);
    subtotalCents += dishCents;
  }
  if (subtotalCents <= 0) {
    return {
      ok: false,
      error: "Enter each member's dish amount first before applying tax & tip.",
    };
  }

  const validateExtra = (
    raw: string,
    modeVal: "percent" | "amount",
    label: string,
  ): { ok: true; cents: number } | { ok: false; error: string } => {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, cents: 0 };
    if (modeVal === "percent") {
      const pct = Number(trimmed);
      if (!Number.isFinite(pct) || pct < 0 || pct > 1000) {
        return {
          ok: false,
          error: `${label} percentage must be a valid number between 0% and 1000%.`,
        };
      }
      const cents = Math.round((subtotalCents * pct) / 100);
      if (!Number.isSafeInteger(cents) || cents < 0) {
        return {
          ok: false,
          error: `${label} amount exceeds safe currency limits.`,
        };
      }
      return { ok: true, cents };
    }
    const cents = parseCurrencyInputToMinorUnits(trimmed, baseCurrency);
    if (cents === null || !Number.isSafeInteger(cents) || cents < 0) {
      return {
        ok: false,
        error: `${label} amount must be a valid non-negative number.`,
      };
    }
    return { ok: true, cents };
  };

  const taxResult = validateExtra(taxInput, taxMode, "Tax");
  if (!taxResult.ok) return taxResult;
  const tipResult = validateExtra(tipInput, tipMode, "Tip");
  if (!tipResult.ok) return tipResult;

  const extrasCents = taxResult.cents + tipResult.cents;
  const newTotalCents = subtotalCents + extrasCents;
  if (
    !Number.isSafeInteger(extrasCents) ||
    !Number.isSafeInteger(newTotalCents) ||
    newTotalCents <= 0
  ) {
    return {
      ok: false,
      error: "Calculated total with tax & tip exceeds safe currency limits.",
    };
  }

  const allocations = selectedMemberIds.map((id, idx) => {
    const dish = dishById.get(id) ?? 0;
    const exactExtra = (extrasCents * dish) / subtotalCents;
    const floorExtra = Math.floor(exactExtra);
    return { id, idx, dish, floorExtra, rem: exactExtra - floorExtra };
  });
  let leftover =
    extrasCents - allocations.reduce((s, a) => s + a.floorExtra, 0);
  const sorted = [...allocations].sort(
    (a, b) => b.rem - a.rem || a.idx - b.idx,
  );
  for (const item of sorted) {
    if (leftover <= 0) break;
    item.floorExtra += 1;
    leftover -= 1;
  }

  const nextExact: Record<string, string> = { ...exactInputs };
  for (const item of allocations) {
    nextExact[item.id] = formatMinorUnitsPlain(
      item.dish + item.floorExtra,
      baseCurrency,
    );
  }
  return {
    ok: true,
    nextExact,
    newTotalFormatted: formatMinorUnitsPlain(newTotalCents, baseCurrency),
  };
}
