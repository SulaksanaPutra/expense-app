const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
const MAX_IDEMPOTENCY_ENTRIES = 2000;
const MAX_KEY_LENGTH = 128;

interface CachedIdempotencyEntry<T = unknown> {
  value: T;
  expiresAt: number;
}

const idempotencyCache = new Map<string, CachedIdempotencyEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function evictExpiredAndBoundCache(now: number): void {
  if (idempotencyCache.size < MAX_IDEMPOTENCY_ENTRIES) {
    return;
  }

  for (const [k, entry] of idempotencyCache.entries()) {
    if (entry.expiresAt <= now) {
      idempotencyCache.delete(k);
    }
  }

  while (idempotencyCache.size >= MAX_IDEMPOTENCY_ENTRIES) {
    const oldestKey = idempotencyCache.keys().next().value;
    if (oldestKey === undefined) break;
    idempotencyCache.delete(oldestKey);
  }
}

export async function withIdempotency<T>(
  req: Request,
  userId: string,
  routeKey: string,
  handler: () => Promise<T>,
): Promise<T> {
  const rawKey = req.headers.get("Idempotency-Key");
  const key = rawKey ? rawKey.trim().slice(0, MAX_KEY_LENGTH) : "";
  if (!key) {
    return handler();
  }

  const compositeKey = `${userId}::${routeKey}::${key}`;
  const now = Date.now();
  const cached = idempotencyCache.get(compositeKey);
  if (cached) {
    if (cached.expiresAt > now) {
      return cached.value as T;
    }
    idempotencyCache.delete(compositeKey);
  }

  const existingInFlight = inFlightRequests.get(compositeKey);
  if (existingInFlight) {
    return (await existingInFlight) as T;
  }

  const execution = (async (): Promise<T> => {
    const value = await handler();
    const completedAt = Date.now();
    evictExpiredAndBoundCache(completedAt);
    idempotencyCache.set(compositeKey, {
      value,
      expiresAt: completedAt + IDEMPOTENCY_TTL_MS,
    });
    return value;
  })().finally(() => {
    inFlightRequests.delete(compositeKey);
  });

  inFlightRequests.set(compositeKey, execution);
  return execution;
}
