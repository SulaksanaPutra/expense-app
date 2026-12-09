export const DEFAULT_USD_PER_UNIT: Record<string, number> = {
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

export function isValidCurrencyCode(code: string): boolean {
  return /^[A-Z]{3}$/.test(code);
}

export function getFallbackFxRate(from: string, to: string): number {
  const normFrom = from.trim().toUpperCase();
  const normTo = to.trim().toUpperCase();
  if (normFrom === normTo) return 1;
  const fromUsd = DEFAULT_USD_PER_UNIT[normFrom] ?? 1;
  const toUsd = DEFAULT_USD_PER_UNIT[normTo] ?? 1;
  return Number((fromUsd / toUsd).toFixed(6));
}
