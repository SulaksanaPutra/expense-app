import { hasSupabaseEnv } from "@/lib/auth/guards";

const READY_CACHE_TTL_MS = 2000;

interface ReadyProbeResult {
  ok: boolean;
  status: "ready" | "degraded";
  httpStatus: 200 | 503;
  supabaseCheck: "ok" | "error";
}

export interface HealthResponse {
  ok: true;
  status: "ok";
  timestamp: string;
  uptimeSeconds: number;
}

export interface ReadyResponse {
  ok: boolean;
  status: "ready" | "degraded";
  httpStatus: 200 | 503;
  checks: {
    env: "ok" | "missing";
    supabase: "ok" | "error" | "skipped";
  };
}

let cachedProbe: {
  cacheKey: string;
  result: ReadyProbeResult;
  expiresAt: number;
} | null = null;

let inFlightProbe: {
  cacheKey: string;
  promise: Promise<ReadyProbeResult>;
} | null = null;

export function resetReadyProbeCacheForTests(): void {
  cachedProbe = null;
  inFlightProbe = null;
}

async function probeSupabaseHealth(
  supabaseUrl: string,
  supabaseAnonKey: string,
): Promise<ReadyProbeResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2000);

  try {
    const [authRes, restRes] = await Promise.all([
      fetch(`${supabaseUrl}/auth/v1/health`, {
        method: "GET",
        headers: {
          apikey: supabaseAnonKey,
        },
        cache: "no-store",
        signal: controller.signal,
      }),
      fetch(`${supabaseUrl}/rest/v1/`, {
        method: "HEAD",
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        cache: "no-store",
        signal: controller.signal,
      }),
    ]);

    await Promise.all([
      authRes.body?.cancel().catch(() => {}),
      restRes.body?.cancel().catch(() => {}),
    ]);

    if (!authRes.ok || !restRes.ok) {
      return {
        ok: false,
        status: "degraded",
        httpStatus: 503,
        supabaseCheck: "error",
      };
    }

    return {
      ok: true,
      status: "ready",
      httpStatus: 200,
      supabaseCheck: "ok",
    };
  } catch {
    return {
      ok: false,
      status: "degraded",
      httpStatus: 503,
      supabaseCheck: "error",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function getHealthController(): Promise<HealthResponse> {
  return {
    ok: true,
    status: "ok",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  };
}

export async function getReadyController(): Promise<ReadyResponse> {
  if (!hasSupabaseEnv()) {
    return {
      ok: false,
      status: "degraded",
      httpStatus: 503,
      checks: {
        env: "missing",
        supabase: "skipped",
      },
    };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(
    /\/+$/,
    "",
  );
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const cacheKey = `${supabaseUrl}:${supabaseAnonKey}`;
  const now = Date.now();

  if (
    cachedProbe &&
    cachedProbe.cacheKey === cacheKey &&
    cachedProbe.expiresAt > now
  ) {
    return {
      ok: cachedProbe.result.ok,
      status: cachedProbe.result.status,
      httpStatus: cachedProbe.result.httpStatus,
      checks: {
        env: "ok",
        supabase: cachedProbe.result.supabaseCheck,
      },
    };
  }

  if (!inFlightProbe || inFlightProbe.cacheKey !== cacheKey) {
    const promise = probeSupabaseHealth(supabaseUrl, supabaseAnonKey)
      .then((result) => {
        cachedProbe = {
          cacheKey,
          result,
          expiresAt: Date.now() + READY_CACHE_TTL_MS,
        };
        return result;
      })
      .finally(() => {
        if (inFlightProbe?.promise === promise) {
          inFlightProbe = null;
        }
      });

    inFlightProbe = { cacheKey, promise };
  }

  const probeResult = await inFlightProbe.promise;

  return {
    ok: probeResult.ok,
    status: probeResult.status,
    httpStatus: probeResult.httpStatus,
    checks: {
      env: "ok",
      supabase: probeResult.supabaseCheck,
    },
  };
}
