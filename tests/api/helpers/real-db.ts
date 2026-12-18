import fs from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function loadEnvLocal(): void {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

export interface RealDbConfig {
  url: string;
  anonKey: string;
  serviceKey: string;
  hasEnv: boolean;
  shouldRunRealDb: boolean;
}

export function getRealDbConfig(): RealDbConfig {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const hasEnv = Boolean(url && anonKey && serviceKey);
  const flag = process.env.API_TEST_USE_REAL_DB;

  if (flag === "true" && !hasEnv) {
    throw new Error(
      "API_TEST_USE_REAL_DB=true requires NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  const isStrykerSandbox =
    Boolean(process.env.STRYKER_MUTATOR_RUNNER) ||
    process.cwd().includes(".stryker-tmp");
  const shouldRunRealDb =
    !isStrykerSandbox && (flag === "true" || (flag !== "false" && hasEnv));
  return { url, anonKey, serviceKey, hasEnv, shouldRunRealDb };
}

export interface RealDbUser {
  id: string;
  email: string;
  jwt: string;
}

export async function supabaseRestFetch<T = unknown>(
  urlPath: string,
  options: {
    method?: string;
    key: string;
    jwt?: string;
    body?: unknown;
    headers?: Record<string, string>;
  },
): Promise<{ status: number; ok: boolean; data: T }> {
  const { url } = getRealDbConfig();
  const res = await fetch(`${url}${urlPath}`, {
    method: options.method ?? "GET",
    headers: {
      apikey: options.key,
      Authorization: `Bearer ${options.jwt ?? options.key}`,
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, ok: res.ok, data: json as T };
}

export async function createRealDbUser(
  label: string,
  stamp = Date.now(),
): Promise<RealDbUser> {
  const { anonKey, serviceKey } = getRealDbConfig();
  const email = `api-realdb-${label}-${stamp}@ledgersplit.test`;
  const password = `RealDbTest!${stamp}`;

  const created = await supabaseRestFetch<{ id?: string }>(
    "/auth/v1/admin/users",
    {
      method: "POST",
      key: serviceKey,
      body: {
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: `API RealDB ${label}` },
      },
    },
  );

  if (!created.ok || !created.data?.id) {
    throw new Error(
      `Failed to create real DB test user (${label}): ${JSON.stringify(created.data)}`,
    );
  }

  const userId = created.data.id;

  await supabaseRestFetch("/rest/v1/users", {
    method: "POST",
    key: serviceKey,
    headers: { Prefer: "resolution=merge-duplicates" },
    body: { id: userId, email, full_name: `API RealDB ${label}` },
  });

  const tokenRes = await supabaseRestFetch<{ access_token?: string }>(
    "/auth/v1/token?grant_type=password",
    {
      method: "POST",
      key: anonKey,
      body: { email, password },
    },
  );

  if (!tokenRes.ok || !tokenRes.data?.access_token) {
    throw new Error(
      `Failed to sign in real DB test user (${label}): ${JSON.stringify(tokenRes.data)}`,
    );
  }

  return { id: userId, email, jwt: tokenRes.data.access_token };
}

export async function deleteRealDbUser(userId: string): Promise<void> {
  if (!userId) return;
  const { serviceKey } = getRealDbConfig();
  await supabaseRestFetch(`/auth/v1/admin/users/${userId}`, {
    method: "DELETE",
    key: serviceKey,
  }).catch(() => {});
}

export function createRealSupabaseClientForJwt(
  jwt: string | null,
): SupabaseClient {
  const { url, anonKey } = getRealDbConfig();
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    ...(jwt
      ? {
          global: {
            headers: {
              Authorization: `Bearer ${jwt}`,
            },
          },
        }
      : {}),
  });
}

export function createRealSupabaseAdminClient(): SupabaseClient {
  const { url, serviceKey } = getRealDbConfig();
  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
