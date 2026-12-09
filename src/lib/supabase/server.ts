import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/types/database";
import { getSupabaseEnv } from "./env";
import { wrapSupabaseClient, type WrappedSupabaseClient } from "./wrapper";

export async function createClient(): Promise<ReturnType<typeof createServerClient<Database>>> {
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
          void err;
        }
      },
    },
  });
}

export async function createWrappedClient(): Promise<
  WrappedSupabaseClient<SupabaseClient<Database>>
> {
  return wrapSupabaseClient(await createClient());
}

export type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;
export type WrappedServerSupabaseClient = Awaited<
  ReturnType<typeof createWrappedClient>
>;
