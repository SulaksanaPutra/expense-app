import { AiServiceUnavailableError } from "@/lib/errors";
import {
  isModelInCooldown,
  isRetryableGeminiStatus,
  markModelCooldown,
} from "@/lib/llm/provider";
import type { LlmRequest, LlmResponse } from "@/lib/llm/types";
import {
  COMMON_RUNTIME,
  GEMINI_ROTATION_CONFIG,
  LLM_ERROR_REASON,
  LLM_RUNTIME_CONFIG,
} from "@/types";

export function mapProviderAttemptError(
  err: unknown,
  parentSignal: AbortSignal | undefined,
  attemptSignal: AbortSignal,
): AiServiceUnavailableError {
  if (err instanceof AiServiceUnavailableError) return err;
  if (parentSignal?.aborted) {
    return new AiServiceUnavailableError({
      reason: LLM_ERROR_REASON.TIMEOUT,
      cause: err instanceof Error ? err.name : String(err),
    });
  }
  if (
    attemptSignal.aborted &&
    err instanceof Error &&
    (err.name === COMMON_RUNTIME.TIMEOUT_ERROR ||
      err.name === COMMON_RUNTIME.ABORT_ERROR)
  ) {
    return new AiServiceUnavailableError({
      reason: LLM_ERROR_REASON.TIMEOUT,
      cause: err.name,
    });
  }
  const record =
    err && typeof err === "object"
      ? (err as { status?: unknown; code?: unknown })
      : null;
  const status =
    typeof record?.status === "number" && Number.isFinite(record.status)
      ? record.status
      : typeof record?.code === "number" && Number.isFinite(record.code)
        ? record.code
        : 0;
  if (status === GEMINI_ROTATION_CONFIG.HTTP_TOO_MANY_REQUESTS) {
    return new AiServiceUnavailableError({
      reason: LLM_ERROR_REASON.RATE_LIMITED,
      upstreamStatus: status,
    });
  }
  return new AiServiceUnavailableError({
    reason: LLM_ERROR_REASON.UPSTREAM_ERROR,
    ...(status > 0
      ? { upstreamStatus: status }
      : { cause: err instanceof Error ? err.name : String(err) }),
  });
}

export function selectCandidateModels(
  models: readonly string[],
  request: LlmRequest,
): readonly string[] {
  const preferred = request.routing?.preferredModel;
  const ordered =
    preferred && models.includes(preferred)
      ? [preferred, ...models.filter((m) => m !== preferred)]
      : models;
  const available = ordered.filter((model) => !isModelInCooldown(model));
  const allowFallback = Boolean(
    request.routing?.allowCoolingDownFallback ??
      request.allowCoolingDownFallback,
  );
  const selected =
    available.length > 0 ? available : allowFallback ? ordered : [];
  if (selected.length === 0) {
    throw new AiServiceUnavailableError({
      reason: LLM_ERROR_REASON.ALL_MODELS_COOLING_DOWN,
    });
  }
  const maxAttempts =
    request.routing?.maxAttempts ??
    request.maxAttempts ??
    LLM_RUNTIME_CONFIG.DEFAULT_MAX_ATTEMPTS;
  return selected.slice(
    0,
    Math.min(
      LLM_RUNTIME_CONFIG.MAX_MAX_ATTEMPTS,
      Math.max(LLM_RUNTIME_CONFIG.MIN_MAX_ATTEMPTS, Math.trunc(maxAttempts)),
    ),
  );
}

export async function runProviderCompleteWithFallback(
  models: readonly string[],
  request: LlmRequest,
  executeModel: (model: string, attemptSignal: AbortSignal) => Promise<LlmResponse>,
): Promise<LlmResponse> {
  if (request.signal?.aborted) {
    throw new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT });
  }
  const candidates = selectCandidateModels(models, request);
  const totalTimeoutMs =
    typeof request.timeoutMs === "number" &&
    Number.isFinite(request.timeoutMs) &&
    request.timeoutMs > 0
      ? Math.min(LLM_RUNTIME_CONFIG.MAX_TIMEOUT_MS, Math.trunc(request.timeoutMs))
      : LLM_RUNTIME_CONFIG.DEFAULT_TIMEOUT_MS;
  const deadlineMs = Date.now() + totalTimeoutMs;

  let lastError: AiServiceUnavailableError | null = null;
  for (let index = 0; index < candidates.length; index += 1) {
    const model = candidates[index];
    if (!model) continue;
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) {
      throw (
        lastError ??
        new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT })
      );
    }
    const attemptTimeoutMs = Math.max(
      1,
      Math.min(remainingMs, Math.ceil(remainingMs / (candidates.length - index))),
    );
    const attemptController = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let onParentAbort: (() => void) | null = null;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          attemptController.abort();
          reject(
            new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.TIMEOUT }),
          );
        }, attemptTimeoutMs);
        if (request.signal) {
          onParentAbort = (): void => {
            attemptController.abort();
            reject(
              new AiServiceUnavailableError({
                reason: LLM_ERROR_REASON.TIMEOUT,
              }),
            );
          };
          if (request.signal.aborted) onParentAbort();
          else
            request.signal.addEventListener(
              COMMON_RUNTIME.ABORT_EVENT,
              onParentAbort,
              { once: true },
            );
        }
      });
      return await Promise.race([
        executeModel(model, attemptController.signal),
        timeoutPromise,
      ]);
    } catch (err) {
      lastError = mapProviderAttemptError(
        err,
        request.signal,
        attemptController.signal,
      );
      if (request.signal?.aborted) {
        throw lastError;
      }
      const upstreamStatus =
        typeof lastError.details?.upstreamStatus === "number"
          ? lastError.details.upstreamStatus
          : 0;
      const errMessage =
        err && typeof err === "object" && typeof (err as { message?: unknown }).message === "string"
          ? (err as { message: string }).message
          : "";
      const isRetryable =
        lastError.details?.reason === LLM_ERROR_REASON.TIMEOUT ||
        (upstreamStatus > 0 && isRetryableGeminiStatus(upstreamStatus)) ||
        errMessage.includes(String(GEMINI_ROTATION_CONFIG.HTTP_TOO_MANY_REQUESTS)) ||
        errMessage.includes(GEMINI_ROTATION_CONFIG.RESOURCE_EXHAUSTED_TOKEN);
      if (isRetryable) {
        markModelCooldown(model);
      } else {
        throw lastError;
      }
    } finally {
      if (timer !== null) clearTimeout(timer);
      if (request.signal && onParentAbort) {
        request.signal.removeEventListener(
          COMMON_RUNTIME.ABORT_EVENT,
          onParentAbort,
        );
      }
    }
  }

  throw (
    lastError ??
    new AiServiceUnavailableError({ reason: LLM_ERROR_REASON.UPSTREAM_ERROR })
  );
}
