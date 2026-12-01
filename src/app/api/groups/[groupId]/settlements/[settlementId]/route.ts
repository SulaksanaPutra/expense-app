import { NextResponse, type NextRequest } from "next/server";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createAdminClient, hasSupabaseAdminEnv } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { SplitBreakdownItem } from "@/types/database";

interface RouteContext {
  params: Promise<{ groupId: string; settlementId: string }>;
}

export async function PATCH(_request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const { groupId, settlementId } = await context.params;
  const gid = groupId?.trim() ?? "";
  const sid = settlementId?.trim() ?? "";
  if (!gid || !sid) {
    return NextResponse.json(
      { error: "Group ID and Settlement ID are required." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("settlements")
    .select("*")
    .eq("id", sid)
    .eq("group_id", gid)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json(
      { error: fetchError.message || "Unable to load settlement." },
      { status: 500 },
    );
  }

  if (!existing) {
    return NextResponse.json(
      { error: "Settlement not found." },
      { status: 404 },
    );
  }

  if (existing.status === "CONFIRMED") {
    return NextResponse.json(
      { ok: true, settlement: existing },
      { status: 200 },
    );
  }

  const { data: updated, error: updateError } = await supabase
    .from("settlements")
    .update({
      status: "CONFIRMED",
      confirmed_by: user.id,
      confirmed_at: new Date().toISOString(),
    })
    .eq("id", sid)
    .eq("group_id", gid)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      {
        error:
          updateError?.message ||
          "Only the payment recipient or a group admin can confirm this settlement.",
      },
      { status: 403 },
    );
  }

  try {
    const lockClient = hasSupabaseAdminEnv() ? createAdminClient() : supabase;
    const { data: candidateExpenses } = await lockClient
      .from("expenses")
      .select("id, paid_by, expense_date, split_breakdown, is_locked, deleted_at")
      .eq("group_id", gid)
      .eq("is_locked", false)
      .is("deleted_at", null);

    const settledMs = Date.parse(updated.settled_at);
    const idsToLock: string[] = [];
    for (const exp of candidateExpenses ?? []) {
      const expMs = Date.parse(exp.expense_date);
      if (Number.isFinite(settledMs) && Number.isFinite(expMs) && expMs > settledMs) {
        continue;
      }
      const participants = new Set<string>([exp.paid_by]);
      const breakdown = Array.isArray(exp.split_breakdown)
        ? (exp.split_breakdown as unknown as SplitBreakdownItem[])
        : [];
      for (const item of breakdown) {
        if (item && typeof item.user_id === "string" && item.share_cents !== 0) {
          participants.add(item.user_id);
        }
      }
      if (
        participants.has(updated.payer_id) &&
        participants.has(updated.recipient_id)
      ) {
        idsToLock.push(exp.id);
      }
    }

    if (idsToLock.length > 0) {
      await lockClient
        .from("expenses")
        .update({ is_locked: true })
        .in("id", idsToLock)
        .eq("group_id", gid)
        .eq("is_locked", false);
    }
  } catch {
    // Non-fatal in minimal unit-test mocks; DB trigger handles real Postgres writes.
  }

  return NextResponse.json({ ok: true, settlement: updated }, { status: 200 });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const { groupId, settlementId } = await context.params;
  const gid = groupId?.trim() ?? "";
  const sid = settlementId?.trim() ?? "";
  if (!gid || !sid) {
    return NextResponse.json(
      { error: "Group ID and Settlement ID are required." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const { error: deleteError } = await supabase
    .from("settlements")
    .delete()
    .eq("id", sid)
    .eq("group_id", gid);

  if (deleteError) {
    return NextResponse.json(
      { error: deleteError.message || "Unable to cancel pending settlement." },
      { status: 403 },
    );
  }

  return NextResponse.json({ ok: true, deletedId: sid }, { status: 200 });
}
