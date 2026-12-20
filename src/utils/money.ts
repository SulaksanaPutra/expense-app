export const SUPPORTED_CURRENCIES: Array<{
  code: string;
  label: string;
  symbol: string;
  minorDigits: number;
}> = [
  { code: "USD", label: "USD — US Dollar ($)", symbol: "$", minorDigits: 2 },
  { code: "EUR", label: "EUR — Euro (€)", symbol: "€", minorDigits: 2 },
  {
    code: "GBP",
    label: "GBP — British Pound (£)",
    symbol: "£",
    minorDigits: 2,
  },
  {
    code: "CAD",
    label: "CAD — Canadian Dollar (CA$)",
    symbol: "CA$",
    minorDigits: 2,
  },
  {
    code: "AUD",
    label: "AUD — Australian Dollar (A$)",
    symbol: "A$",
    minorDigits: 2,
  },
  {
    code: "CHF",
    label: "CHF — Swiss Franc (CHF)",
    symbol: "CHF",
    minorDigits: 2,
  },
  { code: "JPY", label: "JPY — Japanese Yen (¥)", symbol: "¥", minorDigits: 0 },
  {
    code: "IDR",
    label: "IDR — Indonesian Rupiah (Rp)",
    symbol: "Rp",
    minorDigits: 2,
  },
  {
    code: "SGD",
    label: "SGD — Singapore Dollar (S$)",
    symbol: "S$",
    minorDigits: 2,
  },
  { code: "THB", label: "THB — Thai Baht (฿)", symbol: "฿", minorDigits: 2 },
  {
    code: "MYR",
    label: "MYR — Malaysian Ringgit (RM)",
    symbol: "RM",
    minorDigits: 2,
  },
  {
    code: "KRW",
    label: "KRW — South Korean Won (₩)",
    symbol: "₩",
    minorDigits: 0,
  },
  { code: "INR", label: "INR — Indian Rupee (₹)", symbol: "₹", minorDigits: 2 },
  {
    code: "MXN",
    label: "MXN — Mexican Peso (MX$)",
    symbol: "MX$",
    minorDigits: 2,
  },
];

const DEFAULT_USD_PER_UNIT: Record<string, number> = {
  USD: 1,
  EUR: 1.085,
  GBP: 1.27,
  CAD: 0.725,
  AUD: 0.655,
  CHF: 1.135,
  JPY: 0.006667,
  IDR: 0.000063,
  SGD: 0.745,
  THB: 0.029,
  MYR: 0.225,
  KRW: 0.00072,
  INR: 0.0119,
  MXN: 0.05,
};

function getCurrencyMeta(
  code: string,
):
  | { code: string; label: string; symbol: string; minorDigits: number }
  | undefined {
  return SUPPORTED_CURRENCIES.find((c) => c.code === code);
}

export function safeInt(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.trunc(value) || 0;
}

export function isValidCurrencyCode(code: string): boolean {
  return /^[A-Z]{3}$/.test(code);
}

export function getCurrencyMinorDigits(currency = "USD"): number {
  const normalized = currency.trim().toUpperCase();
  const known = getCurrencyMeta(normalized);
  if (known) return known.minorDigits;
  if (!isValidCurrencyCode(normalized)) return 2;

  try {
    const resolved = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: normalized,
    }).resolvedOptions();
    return resolved.maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

export function getCurrencySymbol(currency = "USD"): string {
  const normalized = currency.trim().toUpperCase();
  const known = getCurrencyMeta(normalized);
  if (known) return known.symbol;
  if (!isValidCurrencyCode(normalized)) return normalized;

  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: normalized,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    return parts.find((part) => part.type === "currency")?.value ?? normalized;
  } catch {
    return normalized;
  }
}

export function convertMinorUnitsToCurrency(
  minorUnits: number,
  fromCurrency: string,
  toCurrency: string,
  fxRatesToTarget?: Readonly<Record<string, number>>,
): number {
  if (!Number.isFinite(minorUnits)) return 0;
  const truncated = Math.trunc(minorUnits);
  const normFrom = fromCurrency.trim().toUpperCase();
  const normTo = toCurrency.trim().toUpperCase();
  if (truncated === 0 || normFrom === normTo) {
    return truncated === 0 ? 0 : truncated;
  }

  const suppliedRate =
    fxRatesToTarget && Object.hasOwn(fxRatesToTarget, normFrom)
      ? fxRatesToTarget[normFrom]
      : undefined;
  const fallbackRate = Number(
    (
      (DEFAULT_USD_PER_UNIT[normFrom] ?? 1) /
      (DEFAULT_USD_PER_UNIT[normTo] ?? 1)
    ).toFixed(6),
  );
  const rate =
    typeof suppliedRate === "number" &&
    Number.isFinite(suppliedRate) &&
    suppliedRate > 0
      ? suppliedRate
      : fallbackRate;

  const fromDigits = getCurrencyMinorDigits(normFrom);
  const toDigits = getCurrencyMinorDigits(normTo);
  const digitDiff = toDigits - fromDigits;

  const sign = truncated < 0 ? -1 : 1;
  const absMinor = Math.abs(truncated);
  const scaled =
    digitDiff === 0
      ? absMinor * rate
      : digitDiff > 0
        ? absMinor * rate * 10 ** digitDiff
        : (absMinor * rate) / 10 ** -digitDiff;
  const convertedAbs = Math.round(scaled);
  if (!Number.isFinite(convertedAbs) || convertedAbs === 0) return 0;
  return sign * convertedAbs;
}

function toSafeBigIntMinorUnits(minorUnits: number | bigint): bigint {
  if (typeof minorUnits === "bigint") return minorUnits;
  if (!Number.isFinite(minorUnits)) return BigInt(0);
  return BigInt(Math.trunc(minorUnits));
}

export function formatMinorUnitsDecimal(
  minorUnits: number | bigint,
  currency = "USD",
  options: { showPlus?: boolean; absolute?: boolean } = {},
): string {
  const zero = BigInt(0);
  const safeUnits = toSafeBigIntMinorUnits(minorUnits);
  const trimmedCurrency = currency.trim().toUpperCase();
  const normalizedCurrency = isValidCurrencyCode(trimmedCurrency)
    ? trimmedCurrency
    : "USD";
  const digits = getCurrencyMinorDigits(normalizedCurrency);

  const isNegative = safeUnits < zero && !options.absolute;
  const absUnits = safeUnits < zero ? -safeUnits : safeUnits;

  let unsignedDecimal: string;
  if (digits === 0) {
    unsignedDecimal = absUnits.toString();
  } else {
    const raw = absUnits.toString().padStart(digits + 1, "0");
    const whole = raw.slice(0, -digits);
    const frac = raw.slice(-digits);
    unsignedDecimal = `${whole}.${frac}`;
  }

  if (isNegative) {
    return `-${unsignedDecimal}`;
  }
  if (options.showPlus && safeUnits > zero) {
    return `+${unsignedDecimal}`;
  }
  return unsignedDecimal;
}

export function formatMinorUnits(
  minorUnits: number | bigint,
  currency = "USD",
  options: { showPlus?: boolean; absolute?: boolean } = {},
): string {
  const zero = BigInt(0);
  const safeUnits = toSafeBigIntMinorUnits(minorUnits);
  const trimmedCurrency = currency.trim().toUpperCase();
  const normalizedCurrency = isValidCurrencyCode(trimmedCurrency)
    ? trimmedCurrency
    : "USD";
  const digits = getCurrencyMinorDigits(normalizedCurrency);
  const isNegative = safeUnits < zero && !options.absolute;
  const unsignedDecimal = formatMinorUnitsDecimal(
    safeUnits,
    normalizedCurrency,
    {
      absolute: true,
    },
  );

  let formatted: string;
  try {
    formatted = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: normalizedCurrency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(unsignedDecimal as unknown as number);
  } catch {
    formatted = `$${unsignedDecimal}`;
  }

  if (isNegative) {
    return `-${formatted}`;
  }
  if (options.showPlus && safeUnits > zero) {
    return `+${formatted}`;
  }
  return formatted;
}

export function parseCurrencyInputToMinorUnits(
  raw: string,
  currency = "USD",
): number | null {
  const cleaned = raw.trim().replaceAll(",", "").replaceAll(" ", "");
  if (!cleaned) return null;

  const digits = getCurrencyMinorDigits(currency);
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) return null;

  const wholePart = match[1];
  const fracPart = match[2] ?? "";

  if (digits === 0 && fracPart.length > 0) {
    return null;
  }
  if (fracPart.length > digits) {
    return null;
  }

  const paddedFrac = fracPart.padEnd(digits, "0");
  const combined = `${wholePart}${paddedFrac}`;
  const parsed = Number(combined);

  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
}

export function parseSignedCurrencyInputToMinorUnits(
  raw: string,
  currency = "USD",
): number | null {
  const cleaned = raw.trim().replaceAll(",", "").replaceAll(" ", "");
  if (!cleaned) return null;

  const isNegative = cleaned.startsWith("-");
  const unsigned =
    isNegative || cleaned.startsWith("+") ? cleaned.slice(1) : cleaned;
  const minor = parseCurrencyInputToMinorUnits(unsigned, currency);
  if (minor === null) return null;
  if (minor === 0) return 0;
  return isNegative ? -minor : minor;
}

export function formatNumberEnUs(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

export function formatCompactCurrencyMajor(
  majorAbs: number,
  currencyCode: string,
): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currencyCode,
    notation: "compact",
    compactDisplay: "short",
    maximumFractionDigits: 1,
  }).format(majorAbs);
}

export function resolveCurrencyNarrowSymbol(
  currencyCode: string,
): string | null {
  const parts = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currencyCode,
    currencyDisplay: "narrowSymbol",
  }).formatToParts(0);
  const symbol = parts.find((p) => p.type === "currency")?.value;
  return symbol && symbol !== currencyCode ? symbol : null;
}
