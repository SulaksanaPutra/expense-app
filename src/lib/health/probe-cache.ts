import type { ReadinessProbeOutput } from "@/dto/services";

export interface CachedReadinessProbe {
  cacheKey: string;
  result: ReadinessProbeOutput;
  expiresAt: number;
}

export interface InFlightReadinessProbe {
  cacheKey: string;
  promise: Promise<ReadinessProbeOutput>;
}

let cachedProbe: CachedReadinessProbe | null = null;
let inFlightProbe: InFlightReadinessProbe | null = null;

export function getCachedReadinessProbe(): CachedReadinessProbe | null {
  return cachedProbe;
}

export function setCachedReadinessProbe(entry: CachedReadinessProbe): void {
  cachedProbe = entry;
}

export function getInFlightReadinessProbe(): InFlightReadinessProbe | null {
  return inFlightProbe;
}

export function setInFlightReadinessProbe(entry: InFlightReadinessProbe): void {
  inFlightProbe = entry;
}

export function clearInFlightReadinessProbeIfMatch(
  promise: Promise<ReadinessProbeOutput>,
): void {
  if (inFlightProbe?.promise === promise) {
    inFlightProbe = null;
  }
}

export function resetReadyProbeCacheForTests(): void {
  cachedProbe = null;
  inFlightProbe = null;
}
