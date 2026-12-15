import { ServiceNotConfiguredError } from "@/lib/errors";
import { isE2EMockSupabaseEnabled } from "./mock";

export function hasSupabasePublicEnv(): boolean {
  if (isE2EMockSupabaseEnabled()) {
    return true;
  }
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export function getSupabaseEnv(): {
  supabaseUrl: string;
  supabaseAnonKey: string;
} {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new ServiceNotConfiguredError();
  }

  return { supabaseUrl, supabaseAnonKey };
}
