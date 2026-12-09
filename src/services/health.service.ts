import { hasSupabaseEnv } from "@/lib/auth/guards";
import type { ReadinessProbeResult } from "@/types/services";

const READY_CACHE_TTL_MS = 2000;

let cachedProbe: {
  cacheKey: string;
  result: ReadinessProbeResult;
  expiresAt: number;
} | null = null;

let inFlightProbe: {
  cacheKey: string;
  promise: Promise<ReadinessProbeResult>;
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

async function checkReadiness(): Promise<ReadinessProbeResult> {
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
    const promise: Promise<ReadinessProbeResult> = (async (): Promise<ReadinessProbeResult> => {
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
    })()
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
  checkReadiness,
  resetReadyProbeCacheForTests,
};
