import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { zodValidationDefaultHook } from "./middleware";

const READY_CACHE_TTL_MS = 2000;

interface ReadyProbeResult {
  ok: boolean;
  status: "ready" | "degraded";
  httpStatus: 200 | 503;
  supabaseCheck: "ok" | "error";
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

const healthResponseSchema = z.object({
  ok: z.literal(true),
  status: z.literal("ok"),
  timestamp: z.string(),
  uptimeSeconds: z.number().int(),
});

const readyOkResponseSchema = z.object({
  ok: z.literal(true),
  status: z.literal("ready"),
  checks: z.object({
    env: z.literal("ok"),
    supabase: z.literal("ok"),
  }),
});

const readyDegradedResponseSchema = z.object({
  ok: z.literal(false),
  status: z.literal("degraded"),
  checks: z.object({
    env: z.enum(["ok", "missing"]),
    supabase: z.enum(["ok", "error", "skipped"]),
  }),
});

const healthRoute = createRoute({
  method: "get",
  path: "/health",
  tags: ["health"],
  summary: "Liveness probe",
  responses: {
    200: {
      description: "Service is alive",
      content: {
        "application/json": {
          schema: healthResponseSchema,
        },
      },
    },
  },
});

const readyRoute = createRoute({
  method: "get",
  path: "/ready",
  tags: ["ready"],
  summary: "Readiness probe",
  responses: {
    200: {
      description: "Service and Supabase dependencies are ready",
      content: {
        "application/json": {
          schema: readyOkResponseSchema,
        },
      },
    },
    503: {
      description: "Service is degraded",
      content: {
        "application/json": {
          schema: readyDegradedResponseSchema,
        },
      },
    },
  },
});

export const healthRoutes = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
});

healthRoutes.openapi(healthRoute, (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(
    {
      ok: true as const,
      status: "ok" as const,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    },
    200,
  );
});

healthRoutes.openapi(readyRoute, async (c) => {
  c.header("Cache-Control", "no-store");

  if (!hasSupabaseEnv()) {
    return c.json(
      {
        ok: false as const,
        status: "degraded" as const,
        checks: {
          env: "missing" as const,
          supabase: "skipped" as const,
        },
      },
      503,
    );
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
    if (cachedProbe.result.httpStatus === 200) {
      return c.json(
        {
          ok: true as const,
          status: "ready" as const,
          checks: {
            env: "ok" as const,
            supabase: "ok" as const,
          },
        },
        200,
      );
    }
    return c.json(
      {
        ok: false as const,
        status: "degraded" as const,
        checks: {
          env: "ok" as const,
          supabase: "error" as const,
        },
      },
      503,
    );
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

  if (probeResult.httpStatus === 200) {
    return c.json(
      {
        ok: true as const,
        status: "ready" as const,
        checks: {
          env: "ok" as const,
          supabase: "ok" as const,
        },
      },
      200,
    );
  }

  return c.json(
    {
      ok: false as const,
      status: "degraded" as const,
      checks: {
        env: "ok" as const,
        supabase: "error" as const,
      },
    },
    503,
  );
});
