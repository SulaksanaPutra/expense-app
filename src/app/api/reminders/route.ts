import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse, ApiResponse } from "@/dto/common";
import type {
  ReminderCooldownResource,
  SendBatchRemindersOutput,
  SendBatchRemindersResponse,
  SendReminderOutput,
  SendReminderResponse,
} from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  getActiveReminderCooldowns,
  sendBatchSettlementReminders,
  sendSettlementReminder,
  type BatchReminderTarget,
} from "@/services/groups";

/**
 * List all active 24h settlement reminder cooldowns for the authenticated creditor across groups.
 */
export async function GET() {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      {
        error: "Supabase environment is not configured.",
        code: "SERVICE_UNAVAILABLE",
      } satisfies ApiErrorResponse,
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      {
        error: "Authentication required.",
        code: "UNAUTHORIZED",
      } satisfies ApiErrorResponse,
      { status: 401 },
    );
  }

  const cooldowns = await getActiveReminderCooldowns(supabase, user.id);
  const payload: ApiResponse<ReminderCooldownResource[]> = {
    data: cooldowns,
  };

  return NextResponse.json(payload, { status: 200 });
}

/**
 * Send one or a cross-group batch of settlement reminders with strict 24h cooldown and SMS opt-in gating.
 */
export async function POST(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      {
        error: "Supabase environment is not configured.",
        code: "SERVICE_UNAVAILABLE",
      } satisfies ApiErrorResponse,
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: "Invalid JSON request body.",
        code: "INVALID_JSON",
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      {
        error: "Invalid request payload.",
        code: "INVALID_PAYLOAD",
      } satisfies ApiErrorResponse,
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
      {
        error: "Authentication required.",
        code: "UNAUTHORIZED",
      } satisfies ApiErrorResponse,
      { status: 401 },
    );
  }

  const record = body as Record<string, unknown>;

  if (Array.isArray(record.targets)) {
    const targets: BatchReminderTarget[] = [];
    for (const item of record.targets) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const groupId =
        typeof obj.groupId === "string"
          ? obj.groupId.trim()
          : typeof obj.group_id === "string"
            ? obj.group_id.trim()
            : "";
      const debtorId =
        typeof obj.debtorId === "string"
          ? obj.debtorId.trim()
          : typeof obj.debtor_id === "string"
            ? obj.debtor_id.trim()
            : "";
      const rawAmountCents =
        obj.amountCents !== undefined ? obj.amountCents : obj.amount_cents;
      const amountCents =
        typeof rawAmountCents === "number" && Number.isFinite(rawAmountCents)
          ? rawAmountCents
          : undefined;
      if (groupId && debtorId) {
        targets.push({ groupId, debtorId, amountCents });
      }
    }

    if (targets.length === 0) {
      return NextResponse.json(
        {
          error: "At least one valid reminder target is required.",
          code: "MISSING_TARGETS",
        } satisfies ApiErrorResponse,
        { status: 400 },
      );
    }

    const batch = await sendBatchSettlementReminders(supabase, {
      creditorId: user.id,
      targets,
    });

    if (batch.sent.length === 0 && batch.rateLimited.length > 0) {
      const firstCooldown = batch.rateLimited[0].cooldown;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil(firstCooldown.remainingMs / 1000),
      );
      return NextResponse.json(
        {
          error: batch.rateLimited[0].message,
          code: "REMINDER_COOLDOWN",
          details: {
            remainingHours: firstCooldown.remainingHours,
            retryAfterSeconds,
            cooldown: firstCooldown,
            rateLimited: batch.rateLimited,
          },
        } satisfies ApiErrorResponse,
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSeconds) },
        },
      );
    }

    if (batch.sent.length === 0 && batch.failed.length > 0) {
      const firstFail = batch.failed[0];
      return NextResponse.json(
        {
          error: firstFail.message,
          code: firstFail.code,
        } satisfies ApiErrorResponse,
        { status: firstFail.status },
      );
    }

    const data: SendBatchRemindersOutput = {
      sent: batch.sent.map((item) => ({
        reminderId: item.reminder.id,
        channel: item.channel,
        deliveryMode: item.deliveryMode,
        cooldown: item.cooldown,
      })),
      rateLimited: batch.rateLimited,
      failed: batch.failed,
    };

    return NextResponse.json(
      { data } satisfies SendBatchRemindersResponse,
      { status: 201 },
    );
  }

  const groupId =
    typeof record.groupId === "string"
      ? record.groupId.trim()
      : typeof record.group_id === "string"
        ? record.group_id.trim()
        : "";
  const debtorId =
    typeof record.debtorId === "string"
      ? record.debtorId.trim()
      : typeof record.debtor_id === "string"
        ? record.debtor_id.trim()
        : "";
  const rawAmountCents =
    record.amountCents !== undefined ? record.amountCents : record.amount_cents;
  const amountCents =
    typeof rawAmountCents === "number" && Number.isFinite(rawAmountCents)
      ? rawAmountCents
      : undefined;

  const result = await sendSettlementReminder(supabase, {
    groupId,
    creditorId: user.id,
    debtorId,
    amountCents,
  });

  if (!result.ok) {
    if (result.status === 429 && result.cooldown) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil(result.cooldown.remainingMs / 1000),
      );
      return NextResponse.json(
        {
          error: result.message,
          code: result.code,
          details: {
            remainingHours: result.cooldown.remainingHours,
            retryAfterSeconds,
            lastSentAt: result.cooldown.sentAt,
            nextAllowedAt: result.cooldown.nextAllowedAt,
            cooldown: result.cooldown,
          },
        } satisfies ApiErrorResponse,
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSeconds) },
        },
      );
    }

    return NextResponse.json(
      {
        error: result.message,
        code: result.code,
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const data: SendReminderOutput = {
    reminderId: result.reminder.id,
    channel: result.channel,
    deliveryMode: result.deliveryMode,
    cooldown: result.cooldown,
  };

  return NextResponse.json(
    { data } satisfies SendReminderResponse,
    { status: 201 },
  );
}
