import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AdminServiceNotConfiguredError } from "@/lib/errors";
import type { Database } from "@/types/database";
import { wrapSupabaseClient, type WrappedSupabaseClient } from "./wrapper";

export function hasSupabaseAdminEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

export function createAdminClient(): SupabaseClient<Database> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new AdminServiceNotConfiguredError();
  }

  return createClient<Database>(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export function createWrappedAdminClient(): WrappedSupabaseClient<
  SupabaseClient<Database>
> {
  return wrapSupabaseClient(createAdminClient());
}

export type AdminSupabaseClient = WrappedSupabaseClient<
  SupabaseClient<Database>
>;
