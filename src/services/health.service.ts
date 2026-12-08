import { hasSupabaseEnv } from "@/lib/auth/guards";

const READY_CACHE_TTL_MS = 2000;

let cachedProbe: {
  cacheKey: string;
  result: {
    ready: boolean;
    dbReachable: boolean;
    timestamp: string;
    checks: {
      env: "ok" | "missing";
      supabase: "ok" | "error" | "skipped";
    };
  };
  expiresAt: number;
} | null = null;

let inFlightProbe: {
  cacheKey: string;
  promise: Promise<{
    ready: boolean;
    dbReachable: boolean;
    timestamp: string;
    checks: {
      env: "ok" | "missing";
      supabase: "ok" | "error" | "skipped";
    };
  }>;
} | null = null;

function resetReadyProbeCacheForTests(): void {
  cachedProbe = null;
  inFlightProbe = null;
}

async function cancelBodySafely(response: Response): Promise<void> {
  if (!response.body) {
    return;
  }
  try {
    await response.body.cancel();
  } catch (err) {
    console.warn(
      "healthService.cancelBodyFailed",
      err instanceof Error ? err.message : String(err),
    );
  }
}

async function probeSupabaseHealth(
  supabaseUrl: string,
  supabaseAnonKey: string,
): Promise<{
  ready: boolean;
  dbReachable: boolean;
  timestamp: string;
  checks: {
    env: "ok" | "missing";
    supabase: "ok" | "error" | "skipped";
  };
}> {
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

    await Promise.all([cancelBodySafely(authRes), cancelBodySafely(restRes)]);

    if (!authRes.ok || !restRes.ok) {
      return {
        ready: false,
        dbReachable: false,
        timestamp: new Date().toISOString(),
        checks: {
          env: "ok",
          supabase: "error",
        },
      };
    }

    return {
      ready: true,
      dbReachable: true,
      timestamp: new Date().toISOString(),
      checks: {
        env: "ok",
        supabase: "ok",
      },
    };
  } catch (err) {
    console.warn(
      "healthService.probeFailed",
      err instanceof Error ? err.message : String(err),
    );
    return {
      ready: false,
      dbReachable: false,
      timestamp: new Date().toISOString(),
      checks: {
        env: "ok",
        supabase: "error",
      },
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function getLiveness(): Promise<{
  alive: true;
  timestamp: string;
  uptimeSeconds: number;
}> {
  return {
    alive: true,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  };
}

async function checkReadiness(): Promise<{
  ready: boolean;
  dbReachable: boolean;
  timestamp: string;
  checks: {
    env: "ok" | "missing";
    supabase: "ok" | "error" | "skipped";
  };
}> {
  if (!hasSupabaseEnv()) {
    return {
      ready: false,
      dbReachable: false,
      timestamp: new Date().toISOString(),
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
    return cachedProbe.result;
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

  return inFlightProbe.promise;
}

export const healthService = {
  getLiveness,
  checkReadiness,
  resetReadyProbeCacheForTests,
};
