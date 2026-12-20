export const fxKeys = {
  all: ["fx-rate"] as const,
  pair: (fromCurrency: string, toCurrency: string) =>
    [...fxKeys.all, fromCurrency, toCurrency] as const,
  dashboardBatch: (displayCurrency: string, foreignCurrenciesKey: string) =>
    ["dashboard-fx-rates", displayCurrency, foreignCurrenciesKey] as const,
};
