import type {
  ListRemindersOutput,
  ListRemindersRequest,
  SendBatchRemindersOutput,
  SendBatchRemindersRequest,
  SendReminderOutput,
  SendReminderRequest,
} from "@/dto/reminders";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalServerError,
  isAppError,
  NotFoundError,
  RateLimitError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "@/lib/errors";
import { checkRateLimit } from "@/lib/security/rate-limit";
import type { ReminderChannel, ReminderLog } from "@/types";
import { formatMinorUnits } from "@/utils/money";
import {
  getAuthenticatedMemberships,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

export const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;
const TWILIO_FETCH_TIMEOUT_MS = 3000;

export interface ReminderCooldownWindow {
  sentAt: string;
  nextAllowedAt: string;
  remainingMs: number;
  remainingHours: number;
}

export interface TwilioDispatchResult {
  ok: boolean;
  mode: "twilio" | "sandbox";
  sid?: string;
  error?: string;
}

export function computeReminderCooldownWindow(
  sentAt: string,
  nowMs: number = Date.now(),
): ReminderCooldownWindow | null {
  const sentAtMs = Date.parse(sentAt);
  if (!Number.isFinite(sentAtMs)) {
    return null;
  }

  const elapsedMs = Math.max(0, nowMs - sentAtMs);
  if (elapsedMs >= REMINDER_COOLDOWN_MS) {
    return null;
  }

  const remainingMs = REMINDER_COOLDOWN_MS - elapsedMs;
  const remainingHours = Math.max(1, Math.ceil(remainingMs / MS_PER_HOUR));
  const nextAllowedAt = new Date(sentAtMs + REMINDER_COOLDOWN_MS).toISOString();

  return {
    sentAt,
    nextAllowedAt,
    remainingMs,
    remainingHours,
  };
}

export function shouldDispatchSmsReminder(debtor: {
  phone_number?: string | null;
  phone_verified?: boolean | null;
  notification_prefs?: unknown;
}): { useSms: boolean; phoneNumber: string | null } {
  const phone =
    typeof debtor.phone_number === "string" ? debtor.phone_number.trim() : "";
  const verified = Boolean(debtor.phone_verified);
  const rawPrefs =
    debtor.notification_prefs && typeof debtor.notification_prefs === "object"
      ? (debtor.notification_prefs as Record<string, unknown>)
      : {};
  const smsOptIn = rawPrefs.sms_nudges_opt_in === true;

  if (!smsOptIn || !verified || !phone) {
    return { useSms: false, phoneNumber: null };
  }

  return { useSms: true, phoneNumber: phone };
}

export async function dispatchTwilioSms(params: {
  to: string;
  body: string;
}): Promise<TwilioDispatchResult> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim() ?? "";
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim() ?? "";
  const fromNumber = process.env.TWILIO_FROM_NUMBER?.trim() ?? "";
  const messagingServiceSid =
    process.env.TWILIO_MESSAGING_SERVICE_SID?.trim() ?? "";

  if (!accountSid || !authToken || (!fromNumber && !messagingServiceSid)) {
    return {
      ok: true,
      mode: "sandbox",
      sid: `SM_SANDBOX_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    TWILIO_FETCH_TIMEOUT_MS,
  );

  try {
    const formBody = new URLSearchParams({
      To: params.to,
      Body: params.body,
    });
    if (messagingServiceSid) {
      formBody.set("MessagingServiceSid", messagingServiceSid);
    } else {
      formBody.set("From", fromNumber);
    }

    const authHeader = Buffer.from(
      `${accountSid}:${authToken}`,
      "utf8",
    ).toString("base64");

    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${authHeader}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody.toString(),
        signal: controller.signal,
      },
    );

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      return {
        ok: false,
        mode: "twilio",
        error: errorText || `Twilio API returned HTTP ${response.status}.`,
      };
    }

    const payload = (await response.json().catch(() => ({}))) as {
      sid?: string;
    };

    return {
      ok: true,
      mode: "twilio",
      sid: payload.sid ?? undefined,
    };
  } catch (err) {
    return {
      ok: false,
      mode: "twilio",
      error:
        err instanceof Error
          ? err.message
          : "Network failure while dispatching Twilio SMS.",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function listReminders(
  request: ListRemindersRequest = {},
  options?: { nowMs?: number },
): Promise<ListRemindersOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.");
  }

  const groupId = request.groupId?.trim();
  if (groupId) {
    const memberships = await getAuthenticatedMemberships();
    const activeMembership = memberships.find(
      (m) => m.group_id === groupId && m.status === "ACTIVE",
    );
    if (!activeMembership) {
      throw new ForbiddenError(
        "Active group membership is required to view reminders.",
      );
    }
  }

  const nowMs = options?.nowMs ?? Date.now();
  const cutoffIso = new Date(nowMs - REMINDER_COOLDOWN_MS).toISOString();

  let query = supabase
    .from("reminder_logs")
    .select("id, creditor_id, debtor_id, group_id, channel, sent_at")
    .eq("creditor_id", userId)
    .gte("sent_at", cutoffIso)
    .order("sent_at", { ascending: false });

  if (groupId) {
    query = query.eq("group_id", groupId);
  }

  const { data, error } = await query;
  if (error) {
    throw new InternalServerError(
      error.message || "Failed to load reminders.",
      "SERVER_ERROR",
    );
  }

  const latestByKey = new Map<string, ReminderLog>();
  for (const row of data ?? []) {
    const key = `${row.group_id}::${row.debtor_id}`;
    if (latestByKey.has(key)) continue;
    if (computeReminderCooldownWindow(row.sent_at, nowMs)) {
      latestByKey.set(key, row);
    }
  }

  return {
    logs: Array.from(latestByKey.values()),
  };
}

export async function sendReminder(
  request: SendReminderRequest,
  options?: { nowMs?: number },
): Promise<SendReminderOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
    );
  }

  const creditorId = await getAuthenticatedUserId();
  if (!creditorId) {
    throw new UnauthorizedError("Authentication required.");
  }

  const groupId = request.groupId?.trim();
  const debtorId = request.debtorId?.trim();
  const nowMs = options?.nowMs ?? Date.now();

  if (!groupId || !debtorId) {
    throw new BadRequestError(
      "groupId and debtorId are required.",
      "INVALID_REMINDER_TARGET",
    );
  }

  if (creditorId === debtorId) {
    throw new BadRequestError(
      "You cannot send a settlement reminder to yourself.",
      "SELF_REMINDER_NOT_ALLOWED",
    );
  }

  const { data: groupRow, error: groupErr } = await supabase
    .from("groups")
    .select("id, name, status, base_currency")
    .eq("id", groupId)
    .maybeSingle();

  if (groupErr) {
    throw new InternalServerError(
      groupErr.message || "Unable to load split group.",
      "SERVER_ERROR",
    );
  }

  if (!groupRow) {
    throw new NotFoundError(
      "Split group was not found.",
      "GROUP_NOT_FOUND",
    );
  }

  if (groupRow.status === "ARCHIVED") {
    throw new ConflictError(
      "Archived groups are strictly read-only.",
      "GROUP_ARCHIVED",
    );
  }

  const { data: memberRows, error: memErr } = await supabase
    .from("group_members")
    .select("user_id, role, status")
    .eq("group_id", groupId)
    .in("user_id", [creditorId, debtorId]);

  if (memErr) {
    throw new InternalServerError(
      memErr.message || "Unable to verify group membership.",
      "SERVER_ERROR",
    );
  }

  const creditorMembership = (memberRows ?? []).find(
    (m) => m.user_id === creditorId,
  );
  if (!creditorMembership || creditorMembership.status !== "ACTIVE") {
    throw new ForbiddenError(
      "Only active group members can send settlement reminders.",
    );
  }

  const debtorMembership = (memberRows ?? []).find(
    (m) => m.user_id === debtorId,
  );
  if (!debtorMembership) {
    throw new NotFoundError(
      "Recipient is not a member of this split group.",
      "DEBTOR_NOT_IN_GROUP",
    );
  }

  const cutoffIso = new Date(nowMs - REMINDER_COOLDOWN_MS).toISOString();
  const { data: recentLogs, error: cooldownErr } = await supabase
    .from("reminder_logs")
    .select("id, creditor_id, debtor_id, group_id, channel, sent_at")
    .eq("creditor_id", creditorId)
    .eq("debtor_id", debtorId)
    .eq("group_id", groupId)
    .gte("sent_at", cutoffIso)
    .order("sent_at", { ascending: false })
    .limit(1);

  if (cooldownErr) {
    throw new InternalServerError(
      cooldownErr.message || "Unable to check reminder cooldown.",
      "SERVER_ERROR",
    );
  }

  const latestLog = (recentLogs ?? [])[0];
  if (latestLog) {
    const window = computeReminderCooldownWindow(latestLog.sent_at, nowMs);
    if (window) {
      throw new RateLimitError(
        `Reminder already sent within the last 24 hours (${window.remainingHours}h remaining).`,
        Math.ceil(window.remainingMs / 1000),
        "REMINDER_COOLDOWN",
        {
          remainingHours: window.remainingHours,
          cooldownEndsAt: window.nextAllowedAt,
        },
      );
    }
  }

  const rateLimit = await checkRateLimit({
    key: `reminder:${creditorId}:${debtorId}:${groupId}`,
    limit: 1,
    windowSeconds: 24 * 60 * 60,
    nowMs: options?.nowMs,
  });
  if (!rateLimit.allowed) {
    throw new RateLimitError(
      "Reminder already sent within the last 24 hours. Please wait before sending another reminder.",
      rateLimit.retryAfterSeconds,
      "REMINDER_COOLDOWN",
      {
        remainingHours: Math.max(
          1,
          Math.ceil(rateLimit.retryAfterSeconds / 3600),
        ),
        cooldownEndsAt: new Date(
          nowMs + rateLimit.retryAfterSeconds * 1000,
        ).toISOString(),
      },
    );
  }

  const { data: userRows, error: userErr } = await supabase
    .from("users")
    .select(
      "id, full_name, email, phone_number, phone_verified, notification_prefs",
    )
    .in("id", [creditorId, debtorId]);

  if (userErr) {
    throw new InternalServerError(
      userErr.message || "Unable to load reminder participant details.",
      "SERVER_ERROR",
    );
  }

  const creditorRow = (userRows ?? []).find((u) => u.id === creditorId);
  const debtorRow = (userRows ?? []).find((u) => u.id === debtorId);
  if (!debtorRow) {
    throw new NotFoundError(
      "Recipient user profile was not found.",
      "DEBTOR_NOT_FOUND",
    );
  }

  const creditorName =
    creditorRow?.full_name?.trim() ||
    creditorRow?.email?.trim() ||
    "A group member";

  const amountCents =
    typeof request.amountCents === "number" &&
    Number.isFinite(request.amountCents) &&
    request.amountCents > 0
      ? Math.trunc(request.amountCents)
      : null;

  const amountSuffix =
    amountCents !== null
      ? ` for ${formatMinorUnits(amountCents, groupRow.base_currency)}`
      : "";
  const reminderMessage = `${creditorName} sent you a settlement reminder${amountSuffix} in ${groupRow.name}.`;

  const smsGate = shouldDispatchSmsReminder(debtorRow);
  let channel: ReminderChannel = "PUSH";
  let deliveryMode: "sms" | "sandbox_sms" | "push" = "push";

  if (smsGate.useSms && smsGate.phoneNumber) {
    const smsResult = await dispatchTwilioSms({
      to: smsGate.phoneNumber,
      body: `LedgerSplit: ${reminderMessage}`,
    });
    if (smsResult.ok) {
      channel = "SMS";
      deliveryMode = smsResult.mode === "twilio" ? "sms" : "sandbox_sms";
    }
  }

  const sentAtIso = new Date(nowMs).toISOString();
  const reminderId = crypto.randomUUID();

  const { data: insertedReminder, error: insertErr } = await supabase
    .from("reminder_logs")
    .insert({
      id: reminderId,
      creditor_id: creditorId,
      debtor_id: debtorId,
      group_id: groupId,
      channel,
      sent_at: sentAtIso,
    })
    .select("id, creditor_id, debtor_id, group_id, channel, sent_at")
    .single();

  if (insertErr || !insertedReminder) {
    throw new InternalServerError(
      insertErr?.message || "Failed to log settlement reminder.",
      "SERVER_ERROR",
    );
  }

  return {
    reminderId: insertedReminder.id,
    channel: insertedReminder.channel,
    deliveryMode,
    sentAt: insertedReminder.sent_at,
  };
}

export async function sendBatchReminders(
  request: SendBatchRemindersRequest,
  options?: { nowMs?: number },
): Promise<SendBatchRemindersOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.");
  }

  const seen = new Set<string>();
  const uniqueTargets: SendReminderRequest[] = [];
  for (const target of request.targets ?? []) {
    const groupId = target.groupId?.trim();
    const debtorId = target.debtorId?.trim();
    if (!groupId || !debtorId) continue;
    const key = `${groupId}::${debtorId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueTargets.push({
      groupId,
      debtorId,
      amountCents: target.amountCents,
    });
  }

  if (uniqueTargets.length === 0) {
    throw new BadRequestError(
      "At least one valid reminder target is required.",
      "MISSING_TARGETS",
    );
  }

  const sent: SendReminderOutput[] = [];
  const rateLimited: SendBatchRemindersOutput["rateLimited"] = [];
  const failed: SendBatchRemindersOutput["failed"] = [];

  for (const target of uniqueTargets) {
    try {
      const result = await sendReminder(target, options);
      sent.push(result);
    } catch (err) {
      if (isAppError(err)) {
        if (err.status === 429) {
          rateLimited.push({
            groupId: target.groupId,
            debtorId: target.debtorId,
            message: err.message,
          });
        } else {
          failed.push({
            groupId: target.groupId,
            debtorId: target.debtorId,
            status: err.status,
            code: err.code,
            message: err.message,
          });
        }
      } else {
        failed.push({
          groupId: target.groupId,
          debtorId: target.debtorId,
          status: 500,
          code: "SERVER_ERROR",
          message:
            err instanceof Error
              ? err.message
              : "Failed to send settlement reminder.",
        });
      }
    }
  }

  return {
    sent,
    rateLimited,
    failed,
  };
}
