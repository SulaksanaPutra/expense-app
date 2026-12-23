import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AdminServiceNotConfiguredError } from "@/lib/errors";
import type { Database } from "@/types/database";
import { createInMemorySupabaseClient, isE2EMockSupabaseEnabled } from "./mock";
import { handleMockRpc } from "./mock-rpc";
import { wrapSupabaseClient } from "./wrapper";

export function hasSupabaseAdminEnv(): boolean {
  if (isE2EMockSupabaseEnabled()) {
    return true;
  }
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

export function createAdminClient(): SupabaseClient<Database> {
  if (isE2EMockSupabaseEnabled()) {
    return createInMemorySupabaseClient(undefined, handleMockRpc);
  }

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

export function createWrappedAdminClient(): ReturnType<
  typeof wrapSupabaseClient<SupabaseClient<Database>>
> {
  return wrapSupabaseClient(createAdminClient());
}

export function getSupabaseServiceRoleKey(): string | undefined {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || undefined;
}
