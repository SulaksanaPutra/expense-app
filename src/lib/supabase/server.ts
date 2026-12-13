import { createServerClient } from "@supabase/ssr";
import {
  createClient as createSupabaseClient,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/types/database";
import { getSupabaseEnv } from "./env";
import { wrapSupabaseClient } from "./wrapper";

export async function createClient(
  bearerToken?: string,
): Promise<SupabaseClient<Database>> {
  if (bearerToken) {
    const { supabaseUrl, supabaseAnonKey } = getSupabaseEnv();
    return createSupabaseClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
        },
      },
    });
  }

  const cookieStore = await cookies();
  const { supabaseUrl, supabaseAnonKey } = getSupabaseEnv();

  return createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch (err) {
          console.warn("[supabase/server] Cookie write skipped in RSC:", err);
        }
      },
    },
  });
}

export async function createWrappedClient(
  bearerToken?: string,
): Promise<ReturnType<typeof wrapSupabaseClient<SupabaseClient<Database>>>> {
  return wrapSupabaseClient(await createClient(bearerToken));
}
