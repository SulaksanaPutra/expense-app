import { GEMINI_ROTATION_CONFIG } from "@/types";

export interface GeminiModelHealthEntry {
  model: string;
  inCooldown: boolean;
  cooldownRemainingMs: number;
}

export interface GeminiRouterHealthSnapshot {
  totalModels: number;
  availableModels: number;
  coolingDownModels: number;
  isAnyModelAvailable: boolean;
  nextAvailableInMs: number;
  models: GeminiModelHealthEntry[];
}

const currentWeights = new Map<string, number>();
const cooldownUntilByModel = new Map<string, number>();
let lastPoolSignature = "";

function resolveModelPool(): Array<{ model: string; weight: number }> {
  const rawModels = process.env[GEMINI_ROTATION_CONFIG.MODELS_ENV];
  const fallbackModel = process.env[GEMINI_ROTATION_CONFIG.MODEL_ENV];

  const seen = new Set<string>();
  const pool: Array<{ model: string; weight: number }> = [];

  if (typeof rawModels === "string" && rawModels.trim().length > 0) {
    for (const rawPart of rawModels.split(
      GEMINI_ROTATION_CONFIG.ENTRY_SEPARATOR,
    )) {
      const trimmed = rawPart.trim();
      if (!trimmed) continue;
      const sepIndex = trimmed.lastIndexOf(
        GEMINI_ROTATION_CONFIG.WEIGHT_SEPARATOR,
      );
      let modelName = trimmed;
      let weight: number = GEMINI_ROTATION_CONFIG.DEFAULT_WEIGHT;

      if (sepIndex > 0) {
        const candidateModel = trimmed.slice(0, sepIndex).trim();
        const candidateWeight = Number(trimmed.slice(sepIndex + 1).trim());
        if (candidateModel && Number.isFinite(candidateWeight)) {
          modelName = candidateModel;
          const rounded = Math.trunc(candidateWeight);
          weight =
            rounded < GEMINI_ROTATION_CONFIG.MIN_WEIGHT
              ? GEMINI_ROTATION_CONFIG.MIN_WEIGHT
              : rounded > GEMINI_ROTATION_CONFIG.MAX_WEIGHT
                ? GEMINI_ROTATION_CONFIG.MAX_WEIGHT
                : rounded;
        }
      }

      if (!modelName || seen.has(modelName)) continue;
      seen.add(modelName);
      pool.push({ model: modelName, weight });
    }
  }

  if (pool.length === 0) {
    const trimmedFallback = fallbackModel?.trim();
    pool.push({
      model:
        trimmedFallback && trimmedFallback.length > 0
          ? trimmedFallback
          : GEMINI_ROTATION_CONFIG.DEFAULT_MODEL,
      weight: GEMINI_ROTATION_CONFIG.DEFAULT_WEIGHT,
    });
  }

  return pool;
}

export function selectModelOrder(now: number = Date.now()): string[] {
  const pool = resolveModelPool();

  const signature = pool.map((e) => `${e.model}:${e.weight}`).join(",");
  if (signature !== lastPoolSignature) {
    currentWeights.clear();
    lastPoolSignature = signature;
  }

  const available = pool.filter(
    (entry) => !isModelInCooldown(entry.model, now),
  );

  if (available.length > 0) {
    const first = available[0];
    if (!first) return [GEMINI_ROTATION_CONFIG.DEFAULT_MODEL];
    let primary = first;

    if (available.length > 1) {
      let totalWeight = 0;
      let bestWeight = Number.NEGATIVE_INFINITY;
      for (const entry of available) {
        totalWeight += entry.weight;
        const nextWeight =
          (currentWeights.get(entry.model) ?? 0) + entry.weight;
        currentWeights.set(entry.model, nextWeight);
        if (nextWeight > bestWeight) {
          bestWeight = nextWeight;
          primary = entry;
        }
      }
      currentWeights.set(primary.model, bestWeight - totalWeight);
    }

    return [
      primary.model,
      ...available
        .filter((entry) => entry.model !== primary.model)
        .map((entry) => entry.model),
    ];
  }

  return [...pool]
    .sort(
      (a, b) =>
        (cooldownUntilByModel.get(a.model) ?? 0) -
        (cooldownUntilByModel.get(b.model) ?? 0),
    )
    .map((entry) => entry.model);
}

export function markModelCooldown(
  model: string,
  now: number = Date.now(),
): void {
  cooldownUntilByModel.set(model, now + GEMINI_ROTATION_CONFIG.COOLDOWN_MS);
}

export function isModelInCooldown(
  model: string,
  now: number = Date.now(),
): boolean {
  return (cooldownUntilByModel.get(model) ?? 0) > now;
}

export function getRouterHealthSnapshot(
  now: number = Date.now(),
): GeminiRouterHealthSnapshot {
  const pool = resolveModelPool();
  const models: GeminiModelHealthEntry[] = pool.map((entry) => {
    const cooldownUntil = cooldownUntilByModel.get(entry.model) ?? 0;
    const cooldownRemainingMs = Math.max(0, cooldownUntil - now);
    return {
      model: entry.model,
      inCooldown: cooldownRemainingMs > 0,
      cooldownRemainingMs,
    };
  });

  const coolingDownModels = models.filter((entry) => entry.inCooldown).length;
  const availableModels = models.length - coolingDownModels;
  const isAnyModelAvailable = availableModels > 0;
  const nextAvailableInMs = isAnyModelAvailable
    ? 0
    : models.reduce(
        (min, entry) =>
          entry.cooldownRemainingMs < min ? entry.cooldownRemainingMs : min,
        Number.POSITIVE_INFINITY,
      );

  return {
    totalModels: models.length,
    availableModels,
    coolingDownModels,
    isAnyModelAvailable,
    nextAvailableInMs: Number.isFinite(nextAvailableInMs)
      ? nextAvailableInMs
      : 0,
    models,
  };
}

export function resetGeminiRouterForTests(): void {
  currentWeights.clear();
  cooldownUntilByModel.clear();
  lastPoolSignature = "";
}

export function isRetryableGeminiStatus(status: number): boolean {
  return (
    status === GEMINI_ROTATION_CONFIG.HTTP_TOO_MANY_REQUESTS ||
    status === GEMINI_ROTATION_CONFIG.HTTP_INTERNAL_SERVER_ERROR ||
    status === GEMINI_ROTATION_CONFIG.HTTP_BAD_GATEWAY ||
    status === GEMINI_ROTATION_CONFIG.HTTP_SERVICE_UNAVAILABLE ||
    status === GEMINI_ROTATION_CONFIG.HTTP_GATEWAY_TIMEOUT
  );
}

export function createAttemptSignal(
  timeoutMs: number = GEMINI_ROTATION_CONFIG.DEFAULT_ATTEMPT_TIMEOUT_MS,
  parentSignal?: AbortSignal,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return parentSignal
    ? AbortSignal.any([parentSignal, timeoutSignal])
    : timeoutSignal;
}
