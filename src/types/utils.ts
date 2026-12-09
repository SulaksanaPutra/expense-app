export interface CycleOption {
  value: string;
  label: string;
}

export interface CurrencyOption {
  code: string;
  label: string;
  symbol: string;
  minorDigits: number;
}

export interface FormatMinorUnitsOptions {
  showPlus?: boolean;
  absolute?: boolean;
}

export type SplitPreviewMethod = "EQUAL" | "PERCENTAGE" | "SHARES" | "EXACT";

export interface SplitPreviewParticipantInput {
  userId: string;
  percentage?: number;
  shares?: number;
  exactCents?: number;
}

export interface SplitPreviewLine {
  userId: string;
  shareCents: number;
  percentage: number;
}

export interface SplitPreviewResult {
  method: SplitPreviewMethod;
  totalCents: number;
  allocatedCents: number;
  remainingCents: number;
  totalPercentage: number;
  totalShares: number;
  isBalanced: boolean;
  lines: SplitPreviewLine[];
}

export type SearchParamsLike =
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

export interface ShellQueryState {
  group?: string | null;
  cycle?: string | null;
}
