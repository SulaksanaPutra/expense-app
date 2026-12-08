import type {
  DeleteAccountOutput,
  DeleteAccountRequest,
  GetAccountStatusOutput,
} from "@/dto/account";
import {
  ConflictError,
  InternalServerError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "@/lib/errors";
import { createAdminClient, hasSupabaseAdminEnv } from "@/lib/supabase/admin";
import type { SplitBreakdownItem } from "@/types";
import { formatMinorUnits } from "@/utils/money";
import {
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

function computeUserNetBalanceCents(params: {
  userId: string;
  expenses: Array<{
    paid_by: string;
    amount_cents: number;
    split_breakdown: unknown;
    deleted_at: string | null;
  }>;
  settlements: Array<{
    payer_id: string;
    recipient_id: string;
    amount_cents: number;
    status?: string | null;
  }>;
}): number {
  let net = 0;

  for (const exp of params.expenses) {
    if (exp.deleted_at) continue;
    const amountCents = Math.trunc(Number(exp.amount_cents));
    if (exp.paid_by === params.userId) {
      net += amountCents;
    }
    const breakdown = Array.isArray(exp.split_breakdown)
      ? (exp.split_breakdown as SplitBreakdownItem[])
      : [];
    for (const part of breakdown) {
      if (part && part.user_id === params.userId) {
        net -= Math.trunc(Number(part.share_cents ?? 0));
      }
    }
  }

  for (const s of params.settlements) {
    if (s.status === "PENDING_CONFIRMATION") continue;
    const amountCents = Math.trunc(Number(s.amount_cents));
    if (s.payer_id === params.userId) {
      net += amountCents;
    }
    if (s.recipient_id === params.userId) {
      net -= amountCents;
    }
  }

  return net;
}

export async function getAccountStatus(): Promise<GetAccountStatusOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SERVICE_UNAVAILABLE",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.", "UNAUTHORIZED");
  }

  const { data: memberships, error: memErr } = await supabase
    .from("group_members")
    .select("group_id, role, status")
    .eq("user_id", userId);

  if (memErr) {
    throw new InternalServerError(
      memErr.message || "Unable to verify group balances.",
      "SERVER_ERROR",
    );
  }

  if (!memberships || memberships.length === 0) {
    return {
      canDelete: true,
      balances: [],
    };
  }

  const groupIds = memberships.map((m) => m.group_id);

  const [
    { data: groupRows, error: groupsError },
    { data: expenseRows, error: expensesError },
    { data: settlementRows, error: settlementsError },
  ] = await Promise.all([
    supabase
      .from("groups")
      .select("id, name, status, base_currency")
      .in("id", groupIds),
    supabase
      .from("expenses")
      .select("group_id, paid_by, amount_cents, split_breakdown, deleted_at")
      .in("group_id", groupIds)
      .is("deleted_at", null),
    supabase
      .from("settlements")
      .select("group_id, payer_id, recipient_id, amount_cents, status")
      .in("group_id", groupIds),
  ]);

  if (groupsError || expensesError || settlementsError) {
    throw new InternalServerError(
      groupsError?.message ||
        expensesError?.message ||
        settlementsError?.message ||
        "Unable to load group ledger balances.",
      "SERVER_ERROR",
    );
  }

  const groupsById = new Map((groupRows ?? []).map((g) => [g.id, g]));
  const expensesByGroup = new Map<
    string,
    Array<{
      paid_by: string;
      amount_cents: number;
      split_breakdown: unknown;
      deleted_at: string | null;
    }>
  >();
  for (const row of expenseRows ?? []) {
    const list = expensesByGroup.get(row.group_id) ?? [];
    list.push(row);
    expensesByGroup.set(row.group_id, list);
  }

  const settlementsByGroup = new Map<
    string,
    Array<{
      payer_id: string;
      recipient_id: string;
      amount_cents: number;
      status?: string | null;
    }>
  >();
  for (const row of settlementRows ?? []) {
    const list = settlementsByGroup.get(row.group_id) ?? [];
    list.push(row);
    settlementsByGroup.set(row.group_id, list);
  }

  const balances: GetAccountStatusOutput["balances"] = memberships.map((m) => {
    const group = groupsById.get(m.group_id);
    const baseCurrency = group?.base_currency ?? "USD";
    const netBalanceCents = computeUserNetBalanceCents({
      userId,
      expenses: expensesByGroup.get(m.group_id) ?? [],
      settlements: settlementsByGroup.get(m.group_id) ?? [],
    });

    return {
      groupId: m.group_id,
      groupName: group?.name ?? "Split Group",
      groupStatus: group?.status ?? "ACTIVE",
      baseCurrency,
      memberStatus: m.status,
      role: m.role,
      netBalanceCents,
      formattedBalance: formatMinorUnits(netBalanceCents, baseCurrency, {
        showPlus: true,
      }),
    };
  });

  const canDelete = balances.every((b) => b.netBalanceCents === 0);

  return {
    canDelete,
    balances,
  };
}

export async function deleteAccount(
  _request: DeleteAccountRequest = {},
): Promise<DeleteAccountOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SERVICE_UNAVAILABLE",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.", "UNAUTHORIZED");
  }

  const statusResult = await getAccountStatus();
  const unsettledGroups = statusResult.balances.filter(
    (b) => b.netBalanceCents !== 0,
  );
  if (unsettledGroups.length > 0) {
    const summaryText = unsettledGroups
      .map((g) => `${g.groupName} (${g.formattedBalance})`)
      .join(", ");
    throw new ConflictError(
      `Account deletion is blocked while you have unpaid balances in: ${summaryText}. Settle all group balances to zero first.`,
      "UNSETTLED_BALANCES",
      { unsettledGroups },
    );
  }

  const adminSupabase = hasSupabaseAdminEnv() ? createAdminClient() : null;
  const dbClient = adminSupabase ?? supabase;

  let hasHistoricalRefs = false;
  try {
    const checkHasRows = async (
      fn: () => PromiseLike<{ data?: unknown[] | null }>,
    ): Promise<boolean> => {
      try {
        const res = await fn();
        return Array.isArray(res?.data) && res.data.length > 0;
      } catch {
        return false;
      }
    };

    const refChecks = await Promise.all([
      checkHasRows(() =>
        dbClient
          .from("expenses")
          .select("id")
          .or(`created_by.eq.${userId},paid_by.eq.${userId}`)
          .limit(1),
      ),
      checkHasRows(() =>
        dbClient
          .from("settlements")
          .select("id")
          .or(`payer_id.eq.${userId},recipient_id.eq.${userId}`)
          .limit(1),
      ),
      checkHasRows(() =>
        dbClient
          .from("expense_revisions")
          .select("id")
          .eq("updated_by", userId)
          .limit(1),
      ),
      checkHasRows(() =>
        dbClient
          .from("reminder_logs")
          .select("id")
          .or(`creditor_id.eq.${userId},debtor_id.eq.${userId}`)
          .limit(1),
      ),
      checkHasRows(() =>
        dbClient
          .from("group_invites")
          .select("id")
          .eq("invited_by", userId)
          .limit(1),
      ),
    ]);
    hasHistoricalRefs = refChecks.some(Boolean);
  } catch {
    hasHistoricalRefs = false;
  }

  for (const membership of statusResult.balances) {
    if (membership.groupStatus !== "ARCHIVED") {
      if (membership.role === "ADMIN") {
        const { data: otherMembers } = await supabase
          .from("group_members")
          .select("user_id, role")
          .eq("group_id", membership.groupId)
          .eq("status", "ACTIVE")
          .neq("user_id", userId)
          .order("joined_at", { ascending: true });

        const activeOthers = otherMembers ?? [];
        const hasOtherAdmin = activeOthers.some((m) => m.role === "ADMIN");
        if (activeOthers.length > 0 && !hasOtherAdmin) {
          await supabase
            .from("group_members")
            .update({ role: "ADMIN" })
            .eq("group_id", membership.groupId)
            .eq("user_id", activeOthers[0].user_id);
        }
      }

      const { error: removeErr } = await supabase
        .from("group_members")
        .delete()
        .eq("group_id", membership.groupId)
        .eq("user_id", userId);

      if (removeErr) {
        throw new InternalServerError(
          removeErr.message || "Unable to leave split group.",
          "SERVER_ERROR",
        );
      }
    }
  }

  const anonymizeUserProfile = async (): Promise<{ message?: string } | null> => {
    const { error } = await dbClient
      .from("users")
      .update({
        full_name: "Deleted User",
        email: `deleted+${userId}@deleted.ledgersplit.local`,
        phone_number: null,
        phone_verified: false,
        personal_share_cap_cents: null,
        auto_include_in_expenses: false,
      })
      .eq("id", userId);
    return error;
  };

  if (hasHistoricalRefs) {
    const anonymizeError = await anonymizeUserProfile();
    if (anonymizeError) {
      throw new InternalServerError(
        anonymizeError.message ||
          "Unable to anonymize user account with historical ledger references.",
        "SERVER_ERROR",
      );
    }
  } else {
    const { error: deleteUserError } = await dbClient
      .from("users")
      .delete()
      .eq("id", userId);

    if (deleteUserError) {
      const isFkViolation =
        deleteUserError.code === "23503" ||
        /foreign key|violates/i.test(deleteUserError.message ?? "");
      if (isFkViolation) {
        const anonymizeError = await anonymizeUserProfile();
        if (anonymizeError) {
          throw new InternalServerError(
            anonymizeError.message ||
              "Unable to anonymize user account due to historical ledger references.",
            "SERVER_ERROR",
          );
        }
      } else {
        throw new InternalServerError(
          deleteUserError.message ||
            "Unable to delete user account due to historical ledger references.",
          "SERVER_ERROR",
        );
      }
    }
  }

  if (adminSupabase?.auth?.admin?.deleteUser) {
    const result = await adminSupabase.auth.admin.deleteUser(userId);
    if (result?.error) {
      throw new InternalServerError(
        result.error.message || "Failed to delete Supabase auth user.",
        "SERVER_ERROR",
      );
    }
  }

  await supabase.auth.signOut?.({ scope: "local" })?.catch?.(() => {});

  return {
    deletedUserId: userId,
  };
}
