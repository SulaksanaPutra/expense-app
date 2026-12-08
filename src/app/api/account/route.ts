import { NextResponse } from "next/server";
import type { ApiErrorResponse, ApiResponse } from "@/dto/common";
import type { DeleteAccountResponse } from "@/dto/settings";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import {
  deleteUserAccount,
  getUserGroupBalances,
  type UserGroupBalanceSummary,
} from "@/services/groups/departure";
import { createAdminClient, hasSupabaseAdminEnv } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type GetAccountStatusResponse = ApiResponse<{
  canDelete: boolean;
  balances: UserGroupBalanceSummary[];
  unsettledGroups: UserGroupBalanceSummary[];
}>;

export async function GET() {
  if (!hasSupabaseEnv()) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const result = await getUserGroupBalances(supabase, user.id);
  if (!result.ok) {
    return NextResponse.json<ApiErrorResponse>(
      { error: result.message },
      { status: 500 },
    );
  }

  const unsettledGroups = result.balances.filter(
    (b) => b.netBalanceCents !== 0,
  );

  return NextResponse.json<GetAccountStatusResponse>(
    {
      data: {
        canDelete: unsettledGroups.length === 0,
        balances: result.balances,
        unsettledGroups,
      },
    },
    { status: 200 },
  );
}

export async function DELETE() {
  if (!hasSupabaseEnv()) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const adminSupabase = hasSupabaseAdminEnv() ? createAdminClient() : null;
  const result = await deleteUserAccount(supabase, user.id, adminSupabase);

  if (!result.ok) {
    return NextResponse.json<ApiErrorResponse>(
      {
        error: result.message,
        code: result.code,
        details: { unsettledGroups: result.unsettledGroups },
      },
      { status: result.status },
    );
  }

  await supabase.auth.signOut?.({ scope: "local" })?.catch?.(() => {});

  return NextResponse.json<DeleteAccountResponse>(
    {
      data: {
        deletedUserId: result.deletedUserId,
      },
    },
    { status: 200 },
  );
}
