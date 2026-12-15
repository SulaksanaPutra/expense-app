import type { ReadinessProbeOutput } from "@/dto/services";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import {
  COMMON_FETCH_CACHE,
  COMMON_HEALTH_PROBE,
  COMMON_HTTP_METHOD,
  HEALTH_STATUS,
} from "@/types";

const READY_CACHE_TTL_MS = 2000;
const READY_PROBE_TIMEOUT_MS = 5000;

let cachedProbe: {
  cacheKey: string;
  result: ReadinessProbeOutput;
  expiresAt: number;
} | null = null;

let inFlightProbe: {
  cacheKey: string;
  promise: Promise<ReadinessProbeOutput>;
} | null = null;

async function cancelBodySafely(response: Response): Promise<void> {
  if (!response.body) {
    return;
  }
  try {
    await response.body.cancel();
  } catch {
    // Best-effort stream cancellation during health probe teardown.
  }
}

function isJwtLikeKey(key: string): boolean {
  return key.split(".").length === 3;
}

function isRestEndpointReachable(response: Response): boolean {
  return (
    response.ok ||
    response.status === 401 ||
    response.status === 403 ||
    response.status === 404 ||
    response.status === 405
  );
}

async function checkReadiness(): Promise<ReadinessProbeOutput> {
  if (!hasSupabaseEnv()) {
    return {
      ready: false,
      dbReachable: false,
      timestamp: new Date().toISOString(),
      checks: {
        env: HEALTH_STATUS.MISSING,
        supabase: HEALTH_STATUS.SKIPPED,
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

  let currentInFlight = inFlightProbe;
  if (!currentInFlight || currentInFlight.cacheKey !== cacheKey) {
    const promise: Promise<ReadinessProbeOutput> = (async (): Promise<ReadinessProbeOutput> => {
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(),
        READY_PROBE_TIMEOUT_MS,
      );

      const restHeaders: Record<string, string> = {
        apikey: supabaseAnonKey,
        ...(isJwtLikeKey(supabaseAnonKey)
          ? {
              Authorization:
                COMMON_HEALTH_PROBE.BEARER_PREFIX + supabaseAnonKey,
            }
          : {}),
      };

      try {
        const [authRes, restRes] = await Promise.all([
          fetch(supabaseUrl + COMMON_HEALTH_PROBE.AUTH_HEALTH_PATH, {
            method: COMMON_HTTP_METHOD.GET,
            headers: {
              apikey: supabaseAnonKey,
            },
            cache: COMMON_FETCH_CACHE.NO_STORE,
            signal: controller.signal,
          }),
          fetch(supabaseUrl + COMMON_HEALTH_PROBE.REST_ROOT_PATH, {
            method: COMMON_HTTP_METHOD.HEAD,
            headers: restHeaders,
            cache: COMMON_FETCH_CACHE.NO_STORE,
            signal: controller.signal,
          }),
        ]);

        await Promise.all([cancelBodySafely(authRes), cancelBodySafely(restRes)]);

        if (!authRes.ok || !isRestEndpointReachable(restRes)) {
          return {
            ready: false,
            dbReachable: false,
            timestamp: new Date().toISOString(),
            checks: {
              env: HEALTH_STATUS.OK,
              supabase: HEALTH_STATUS.ERROR,
            },
          };
        }

        return {
          ready: true,
          dbReachable: true,
          timestamp: new Date().toISOString(),
          checks: {
            env: HEALTH_STATUS.OK,
            supabase: HEALTH_STATUS.OK,
          },
        };
      } catch {
        return {
          ready: false,
          dbReachable: false,
          timestamp: new Date().toISOString(),
          checks: {
            env: HEALTH_STATUS.OK,
            supabase: HEALTH_STATUS.ERROR,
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

    currentInFlight = { cacheKey, promise };
    inFlightProbe = currentInFlight;
  }

  return currentInFlight.promise;
}

export const healthService = {
  checkReadiness,
};
