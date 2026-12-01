import { NextResponse } from "next/server";

const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
const MAX_IDEMPOTENCY_ENTRIES = 2000;
const MAX_KEY_LENGTH = 128;

interface CachedIdempotencyEntry {
  status: number;
  body: unknown;
  expiresAt: number;
}

const idempotencyCache = new Map<string, CachedIdempotencyEntry>();
const inFlightRequests = new Map<
  string,
  Promise<{ status: number; body: unknown }>
>();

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

export async function withIdempotency(
  req: Request,
  userId: string,
  routeKey: string,
  handler: () => Promise<NextResponse>,
): Promise<NextResponse> {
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
      return NextResponse.json(cached.body, {
        status: cached.status,
        headers: { "X-Idempotency-Replayed": "true" },
      });
    }
    idempotencyCache.delete(compositeKey);
  }

  const existingInFlight = inFlightRequests.get(compositeKey);
  if (existingInFlight) {
    const coalesced = await existingInFlight;
    return NextResponse.json(coalesced.body, {
      status: coalesced.status,
      headers:
        coalesced.status >= 200 && coalesced.status < 300
          ? { "X-Idempotency-Replayed": "true" }
          : undefined,
    });
  }

  let primaryResponse: NextResponse | null = null;

  const execution = (async () => {
    const response = await handler();
    primaryResponse = response;
    const status = response.status;
    let body: unknown = null;
    try {
      body = await response.clone().json();
    } catch {
      body = null;
    }

    if (status >= 200 && status < 300) {
      const completedAt = Date.now();
      evictExpiredAndBoundCache(completedAt);
      idempotencyCache.set(compositeKey, {
        status,
        body,
        expiresAt: completedAt + IDEMPOTENCY_TTL_MS,
      });
    }

    return { status, body };
  })().finally(() => {
    inFlightRequests.delete(compositeKey);
  });

  inFlightRequests.set(compositeKey, execution);

  const result = await execution;
  if (primaryResponse) {
    return primaryResponse;
  }
  return NextResponse.json(result.body, { status: result.status });
}
