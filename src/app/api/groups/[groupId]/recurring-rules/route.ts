import { NextResponse, type NextRequest } from "next/server";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { isValidCurrencyCode } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

function computeNextMonthlyRunDate(dayOfMonth: number): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const nextMonthDate = new Date(Date.UTC(y, m + 1, Math.min(28, Math.max(1, dayOfMonth))));
  return nextMonthDate.toISOString().slice(0, 10);
}

export async function GET(_request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const { groupId } = await context.params;
  const gid = groupId?.trim() ?? "";
  if (!gid) {
    return NextResponse.json({ error: "Group ID is required." }, { status: 400 });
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

  const { data, error } = await supabase
    .from("recurring_rules")
    .select("*")
    .eq("group_id", gid)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: error.message || "Unable to load recurring rules." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, rules: data ?? [] }, { status: 200 });
}

export async function POST(request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const { groupId } = await context.params;
  const gid = groupId?.trim() ?? "";
  if (!gid) {
    return NextResponse.json({ error: "Group ID is required." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 },
    );
  }

  const input = body as Record<string, unknown>;
  const paidBy = typeof input.paid_by === "string" ? input.paid_by.trim() : "";
  const description =
    typeof input.description === "string" ? input.description.trim() : "";
  const category =
    typeof input.category === "string" && input.category.trim()
      ? input.category.trim()
      : "Utilities";
  const amountCents = Number(input.amount_cents);
  const currency =
    typeof input.currency === "string"
      ? input.currency.trim().toUpperCase()
      : "USD";
  const dayOfMonth = Number(input.day_of_month ?? 1);
  const splitRule =
    input.split_rule === "CUSTOM_RATIOS" ? "CUSTOM_RATIOS" : "EQUAL";

  if (!paidBy || !description || description.length > 200) {
    return NextResponse.json(
      { error: "paid_by and description (<= 200 chars) are required." },
      { status: 400 },
    );
  }
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    return NextResponse.json(
      { error: "amount_cents must be a positive integer." },
      { status: 400 },
    );
  }
  if (!isValidCurrencyCode(currency)) {
    return NextResponse.json(
      { error: "currency must be a 3-letter ISO-4217 code." },
      { status: 400 },
    );
  }
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 28) {
    return NextResponse.json(
      { error: "day_of_month must be an integer between 1 and 28." },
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

  const { data: rule, error } = await supabase
    .from("recurring_rules")
    .insert({
      group_id: gid,
      paid_by: paidBy,
      created_by: user.id,
      description,
      category,
      amount_cents: amountCents,
      currency,
      frequency: "MONTHLY",
      day_of_month: dayOfMonth,
      split_rule: splitRule,
      is_active: true,
      next_run_date: computeNextMonthlyRunDate(dayOfMonth),
    })
    .select("*")
    .single();

  if (error || !rule) {
    return NextResponse.json(
      { error: error?.message || "Unable to create recurring expense rule." },
      { status: 400 },
    );
  }

  return NextResponse.json({ ok: true, rule }, { status: 201 });
}
