import type { User as AuthUser } from "@supabase/supabase-js";
import type { ActionResult } from "@/dto/common";
import type {
  CreateSettlementHandleRequest,
  DeletePasskeyRequest,
  DeleteSettlementHandleOutput,
  DeleteSettlementHandleRequest,
  GetSettingsOutput,
  GetSettingsRequest,
  ListSettlementHandlesOutput,
  MutateSettlementHandleOutput,
  RevokeSessionsRequest,
  SettingsReportOutput,
  SettingsReportRequest,
  UpdateSettingsOutput,
  UpdateSettingsRequest,
  UpdateSettlementHandleRequest,
} from "@/dto/settings";
import { checkRateLimit } from "@/lib/security/rate-limit";
import type {
  Expense,
  NotificationPrefs,
  SettlementHandle,
  SettlementHandleProvider,
  User,
} from "@/types";
import { isValidCurrencyCode } from "@/utils/money";
import {
  getAuthenticatedProfile,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

export const DEFAULT_TIMEZONE = "America/Los_Angeles";
export const SETTINGS_REPORT_MAX_ROWS = 10_000;

export const SETTLEMENT_HANDLE_PROVIDERS: readonly SettlementHandleProvider[] = [
  "VENMO",
  "ZELLE",
  "CASH_APP",
  "PAYPAL",
  "WISE",
  "REVOLUT",
  "BANK_TRANSFER",
  "CUSTOM",
] as const;

const VALID_PROVIDER_SET = new Set<string>(SETTLEMENT_HANDLE_PROVIDERS);

export interface RequestDeviceMeta {
  userAgent?: string | null;
  ipAddress?: string | null;
  location?: string | null;
}

export interface SsoProviderStatusOutput {
  googleConnected: boolean;
  email: string;
  providerLabel: string;
  statusLabel: string;
  twoFactorEnforced: boolean;
}

export interface EnrolledPasskeyOutput {
  id: string;
  credentialId: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  provider: "supabase";
}

export interface ActiveDeviceSessionOutput {
  id: string;
  deviceLabel: string;
  browser: string;
  os: string;
  deviceType: "desktop" | "mobile";
  location: string;
  ipAddress: string;
  createdAt: string;
  lastActiveAt: string;
  isCurrent: boolean;
}

export interface GetSecuritySessionsOutput {
  sso: SsoProviderStatusOutput;
  passkeys: EnrolledPasskeyOutput[];
  sessions: ActiveDeviceSessionOutput[];
}

export interface RevokeSessionsOutput {
  scope: "others" | "local";
  signedOutLocal: boolean;
  sessions: ActiveDeviceSessionOutput[];
  message: string;
}

export interface ListPasskeysOutput {
  passkeys: EnrolledPasskeyOutput[];
  managedBy: "supabase_auth";
}

export interface DeletePasskeyOutput {
  removedPasskeyId: string;
  passkeys: EnrolledPasskeyOutput[];
  managedBy: "supabase_auth";
}

export function normalizePhoneNumber(
  raw: string | null | undefined,
): { ok: true; value: string | null } | { ok: false; message: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) {
    return {
      ok: false,
      message: "Enter a valid phone number (7 to 15 digits).",
    };
  }
  if (trimmed.length > 32) {
    return {
      ok: false,
      message: "Phone number must be 32 characters or fewer.",
    };
  }
  return { ok: true, value: trimmed };
}

export function validateTimezone(
  raw: string,
): { ok: true; value: string } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 80) {
    return {
      ok: false,
      message: "Timezone must be a valid IANA timezone identifier.",
    };
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return { ok: true, value: trimmed };
  } catch {
    return {
      ok: false,
      message: `"${trimmed}" is not a valid IANA timezone identifier.`,
    };
  }
}

export function validateAvatarUrl(
  raw: string | null | undefined,
): { ok: true; value: string | null } | { ok: false; message: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (trimmed.startsWith("data:image/")) {
    if (
      !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(
        trimmed,
      )
    ) {
      return {
        ok: false,
        message: "Avatar image must be a valid PNG, JPEG, WebP, or GIF file.",
      };
    }
    if (trimmed.length > 350_000) {
      return {
        ok: false,
        message: "Avatar image must be 250 KB or smaller after compression.",
      };
    }
    return { ok: true, value: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return { ok: true, value: trimmed };
    }
  } catch {
    // Fall through
  }
  return {
    ok: false,
    message: "Avatar URL must be an https:// URL or valid uploaded image.",
  };
}

function normalizeHandleTag(
  raw: string,
): { ok: true; value: string } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: "Handle / Account Tag is required." };
  }
  if (trimmed.length > 120) {
    return {
      ok: false,
      message: "Handle / Account Tag must be 120 characters or fewer.",
    };
  }
  return { ok: true, value: trimmed };
}

function normalizeDisplayNote(
  raw: string | null | undefined,
): { ok: true; value: string | null } | { ok: false; message: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (trimmed.length > 120) {
    return {
      ok: false,
      message: "Display note must be 120 characters or fewer.",
    };
  }
  return { ok: true, value: trimmed };
}

function sortHandles(handles: SettlementHandle[]): SettlementHandle[] {
  const list = Array.isArray(handles) ? [...handles] : [];
  return list.sort((a, b) => {
    if (a.is_default !== b.is_default) {
      return a.is_default ? -1 : 1;
    }
    return a.created_at.localeCompare(b.created_at);
  });
}

function extractSessionIdFromJwt(
  accessToken: string | null | undefined,
): string | null {
  if (!accessToken) return null;
  const parts = accessToken.split(".");
  if (parts.length < 2) return null;
  try {
    const payloadJson = Buffer.from(parts[1], "base64url").toString("utf8");
    const parsed = JSON.parse(payloadJson) as { session_id?: unknown };
    return typeof parsed.session_id === "string" && parsed.session_id.trim()
      ? parsed.session_id.trim()
      : null;
  } catch {
    return null;
  }
}

function parseUserAgentToDevice(userAgent: string | null | undefined): {
  deviceLabel: string;
  browser: string;
  os: string;
  deviceType: "desktop" | "mobile";
} {
  const ua = (userAgent ?? "").trim();
  if (!ua) {
    return {
      deviceLabel: "Web Browser · Current Session",
      browser: "Browser",
      os: "Unknown OS",
      deviceType: "desktop",
    };
  }

  let os = "Desktop";
  let hardware = "Desktop";
  let deviceType: "desktop" | "mobile" = "desktop";

  if (/iPhone/i.test(ua)) {
    os = "iOS";
    hardware = "iPhone";
    deviceType = "mobile";
  } else if (/iPad/i.test(ua)) {
    os = "iPadOS";
    hardware = "iPad";
    deviceType = "mobile";
  } else if (/Android/i.test(ua)) {
    os = "Android";
    hardware = "Android Device";
    deviceType = "mobile";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = "macOS";
    hardware = "Mac";
  } else if (/Windows/i.test(ua)) {
    os = "Windows";
    hardware = "Windows PC";
  } else if (/Linux/i.test(ua)) {
    os = "Linux";
    hardware = "Linux Workstation";
  }

  let browser = "Browser";
  if (/Edg\//i.test(ua)) {
    browser = "Edge";
  } else if (/Firefox\//i.test(ua)) {
    browser = "Firefox";
  } else if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) {
    browser = "Chrome";
  } else if (/Safari\//i.test(ua)) {
    browser = deviceType === "mobile" ? "Safari Mobile" : "Safari";
  }

  const deviceLabel =
    deviceType === "mobile"
      ? `${hardware} · ${browser}`
      : `${hardware} · ${browser} (${os})`;

  return { deviceLabel, browser, os, deviceType };
}

function buildCurrentDeviceSession(
  userId: string,
  meta: RequestDeviceMeta,
  currentSessionId: string | null,
): ActiveDeviceSessionOutput {
  const id = currentSessionId?.trim() || `session-current-${userId.slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  const parsed = parseUserAgentToDevice(meta.userAgent);
  const cleanIp = meta.ipAddress?.split(",")[0]?.trim() || "127.0.0.1";
  const cleanLocation = meta.location?.trim() || "Current session";

  return {
    id,
    deviceLabel: parsed.deviceLabel,
    browser: parsed.browser,
    os: parsed.os,
    deviceType: parsed.deviceType,
    location: cleanLocation,
    ipAddress: cleanIp,
    createdAt: nowIso,
    lastActiveAt: nowIso,
    isCurrent: true,
  };
}

function extractSsoStatus(user: AuthUser): SsoProviderStatusOutput {
  const email = user.email ?? "";
  const providers = Array.isArray(user.app_metadata?.providers)
    ? (user.app_metadata.providers as unknown[]).filter(
        (p): p is string => typeof p === "string",
      )
    : [];
  const primaryProvider =
    typeof user.app_metadata?.provider === "string"
      ? user.app_metadata.provider
      : "";
  const identityProviders = Array.isArray(user.identities)
    ? user.identities.map((i) => i.provider)
    : [];

  const googleConnected =
    primaryProvider === "google" ||
    providers.includes("google") ||
    identityProviders.includes("google");

  return {
    googleConnected,
    email,
    providerLabel: "Google Workspace SSO",
    statusLabel: googleConnected ? "Active" : "Available",
    twoFactorEnforced: googleConnected,
  };
}

export async function getSettings(
  request: GetSettingsRequest = {},
): Promise<ActionResult<GetSettingsOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const includeHandles = request.includeHandles !== false;

  const [profile, membershipsRes, handlesRes] = await Promise.all([
    getAuthenticatedProfile(),
    supabase
      .from("group_members")
      .select("group_id")
      .eq("user_id", userId)
      .eq("status", "ACTIVE"),
    includeHandles
      ? supabase
          .from("settlement_handles")
          .select(
            "id, user_id, provider, handle, display_note, is_default, created_at, updated_at",
          )
          .eq("user_id", userId)
          .order("is_default", { ascending: false })
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] as SettlementHandle[], error: null }),
  ]);

  if (!profile) {
    return {
      ok: false,
      status: 404,
      code: "USER_NOT_FOUND",
      error: "User profile record was not found.",
    };
  }

  if (membershipsRes.error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: membershipsRes.error.message || "Unable to load group count.",
    };
  }

  if (handlesRes.error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: handlesRes.error.message || "Unable to load settlement handles.",
    };
  }

  const groupCount = new Set(
    (membershipsRes.data ?? []).map((m) => m.group_id),
  ).size;

  return {
    ok: true,
    data: {
      user: profile,
      groupCount,
      handles: sortHandles(handlesRes.data ?? []),
    },
  };
}

export async function updateSettings(
  request: UpdateSettingsRequest,
): Promise<ActionResult<UpdateSettingsOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const existing = await getAuthenticatedProfile();
  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "USER_NOT_FOUND",
      error: "User profile record was not found.",
    };
  }

  let nextFullName = existing.full_name;
  if (request.fullName !== undefined) {
    const trimmed = request.fullName.trim();
    if (trimmed.length < 2 || trimmed.length > 100) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_FULL_NAME",
        error: "Full name must be between 2 and 100 characters.",
      };
    }
    nextFullName = trimmed;
  }

  let nextPhoneNumber = existing.phone_number;
  if (request.phoneNumber !== undefined) {
    const phoneCheck = normalizePhoneNumber(request.phoneNumber);
    if (!phoneCheck.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PHONE",
        error: phoneCheck.message,
      };
    }
    nextPhoneNumber = phoneCheck.value;
  }

  let nextTimezone = existing.timezone || DEFAULT_TIMEZONE;
  if (request.timezone !== undefined) {
    const tzCheck = validateTimezone(request.timezone);
    if (!tzCheck.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_TIMEZONE",
        error: tzCheck.message,
      };
    }
    nextTimezone = tzCheck.value;
  }

  let nextDisplayCurrency =
    existing.display_currency || existing.base_currency || "USD";
  if (request.displayCurrency !== undefined) {
    const code = request.displayCurrency.trim().toUpperCase();
    if (!isValidCurrencyCode(code)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_CURRENCY",
        error: "Display currency must be a valid 3-letter ISO-4217 code.",
      };
    }
    nextDisplayCurrency = code;
  }

  let nextCapCents = existing.personal_share_cap_cents;
  if (request.personalShareCapCents !== undefined) {
    if (request.personalShareCapCents === null) {
      nextCapCents = null;
    } else if (
      !Number.isSafeInteger(request.personalShareCapCents) ||
      request.personalShareCapCents < 0
    ) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PERSONAL_CAP",
        error:
          "Personal monthly share cap must be a non-negative integer in minor units.",
      };
    } else {
      nextCapCents = request.personalShareCapCents;
    }
  }

  const nextAutoInclude =
    request.autoIncludeInExpenses !== undefined
      ? request.autoIncludeInExpenses
      : existing.auto_include_in_expenses;

  if (request.avatarUrl !== undefined) {
    const avatarCheck = validateAvatarUrl(request.avatarUrl);
    if (!avatarCheck.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_AVATAR",
        error: avatarCheck.message,
      };
    }
    if (typeof supabase.auth.updateUser === "function") {
      await supabase.auth.updateUser({
        data: { avatar_url: avatarCheck.value },
      });
    }
  }

  const existingPrefs = existing.notification_prefs ?? {};
  const nextPrefs: NotificationPrefs = {
    ...existingPrefs,
    ...(request.notificationPrefs?.newExpenseAdded !== undefined
      ? { new_expense_added: request.notificationPrefs.newExpenseAdded }
      : {}),
    ...(request.notificationPrefs?.settlementRecorded !== undefined
      ? { settlement_recorded: request.notificationPrefs.settlementRecorded }
      : {}),
    ...(request.notificationPrefs?.cycleCloseReminder !== undefined
      ? { cycle_close_reminder: request.notificationPrefs.cycleCloseReminder }
      : {}),
    ...(request.notificationPrefs?.monthlySummaryDigest !== undefined
      ? { monthly_summary_digest: request.notificationPrefs.monthlySummaryDigest }
      : {}),
  };

  const { data: updatedUser, error: updateErr } = await supabase
    .from("users")
    .update({
      full_name: nextFullName,
      phone_number: nextPhoneNumber,
      timezone: nextTimezone,
      base_currency: nextDisplayCurrency,
      display_currency: nextDisplayCurrency,
      personal_share_cap_cents: nextCapCents,
      auto_include_in_expenses: nextAutoInclude,
      notification_prefs: nextPrefs,
    })
    .eq("id", userId)
    .select("*")
    .single();

  if (updateErr || !updatedUser) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: updateErr?.message || "Failed to update settings.",
    };
  }

  return {
    ok: true,
    data: {
      user: updatedUser,
    },
  };
}

export async function listSettlementHandles(): Promise<
  ActionResult<ListSettlementHandlesOutput>
> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const { data, error } = await supabase
    .from("settlement_handles")
    .select(
      "id, user_id, provider, handle, display_note, is_default, created_at, updated_at",
    )
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });

  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Unable to load settlement handles.",
    };
  }

  return {
    ok: true,
    data: {
      handles: sortHandles(data ?? []),
    },
  };
}

export async function createSettlementHandle(
  request: CreateSettlementHandleRequest,
): Promise<ActionResult<MutateSettlementHandleOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const provider = request.provider?.trim().toUpperCase().replace(/\s+/g, "_");
  if (!provider || !VALID_PROVIDER_SET.has(provider)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PROVIDER",
      error:
        "Provider must be Venmo, Zelle, Cash App, PayPal, Wise, Revolut, Bank Transfer, or Custom.",
    };
  }

  const handleCheck = normalizeHandleTag(request.handle ?? "");
  if (!handleCheck.ok) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_HANDLE",
      error: handleCheck.message,
    };
  }

  const noteCheck = normalizeDisplayNote(request.displayNote);
  if (!noteCheck.ok) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_DISPLAY_NOTE",
      error: noteCheck.message,
    };
  }

  const isDefault = Boolean(request.isDefault);
  const validatedProvider = provider as SettlementHandleProvider;

  const { data: existingHandles, error: dupErr } = await supabase
    .from("settlement_handles")
    .select(
      "id, user_id, provider, handle, display_note, is_default, created_at, updated_at",
    )
    .eq("user_id", userId)
    .eq("provider", validatedProvider);

  if (dupErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: dupErr.message || "Unable to verify existing settlement handles.",
    };
  }

  const normalizedTag = handleCheck.value.toLowerCase();
  const duplicate = (existingHandles ?? []).find(
    (h) => h.handle.trim().toLowerCase() === normalizedTag,
  );
  if (duplicate) {
    const listRes = await listSettlementHandles();
    return {
      ok: true,
      data: {
        handle: duplicate,
        handles: listRes.ok ? listRes.data.handles : [duplicate],
      },
    };
  }

  if (isDefault) {
    const clearRes = await supabase
      .from("settlement_handles")
      .update({ is_default: false })
      .eq("user_id", userId)
      .eq("is_default", true);

    if (clearRes.error) {
      return {
        ok: false,
        status: 500,
        code: "SERVER_ERROR",
        error:
          clearRes.error.message || "Unable to update existing default handle.",
      };
    }
  }

  const { data: created, error: insertErr } = await supabase
    .from("settlement_handles")
    .insert({
      user_id: userId,
      provider: validatedProvider,
      handle: handleCheck.value,
      display_note: noteCheck.value,
      is_default: isDefault,
    })
    .select(
      "id, user_id, provider, handle, display_note, is_default, created_at, updated_at",
    )
    .single();

  if (insertErr || !created) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: insertErr?.message || "Failed to create settlement handle.",
    };
  }

  const listRes = await listSettlementHandles();
  return {
    ok: true,
    data: {
      handle: created,
      handles: listRes.ok ? listRes.data.handles : [created],
    },
  };
}

export async function updateSettlementHandle(
  request: UpdateSettlementHandleRequest,
): Promise<ActionResult<MutateSettlementHandleOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const handleId = request.handleId?.trim();
  if (!handleId) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_HANDLE_ID",
      error: "Settlement handle ID is required.",
    };
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("settlement_handles")
    .select(
      "id, user_id, provider, handle, display_note, is_default, created_at, updated_at",
    )
    .eq("id", handleId)
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: fetchErr.message || "Unable to load settlement handle.",
    };
  }

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "HANDLE_NOT_FOUND",
      error: "Settlement handle not found.",
    };
  }

  let nextProvider = existing.provider;
  if (request.provider !== undefined) {
    const normalized = request.provider.trim().toUpperCase().replace(/\s+/g, "_");
    if (!VALID_PROVIDER_SET.has(normalized)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PROVIDER",
        error:
          "Provider must be Venmo, Zelle, Cash App, PayPal, Wise, Revolut, Bank Transfer, or Custom.",
      };
    }
    nextProvider = normalized as SettlementHandleProvider;
  }

  let nextHandle = existing.handle;
  if (request.handle !== undefined) {
    const handleCheck = normalizeHandleTag(request.handle);
    if (!handleCheck.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_HANDLE",
        error: handleCheck.message,
      };
    }
    nextHandle = handleCheck.value;
  }

  let nextDisplayNote = existing.display_note;
  if (request.displayNote !== undefined) {
    const noteCheck = normalizeDisplayNote(request.displayNote);
    if (!noteCheck.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_DISPLAY_NOTE",
        error: noteCheck.message,
      };
    }
    nextDisplayNote = noteCheck.value;
  }

  const nextIsDefault =
    request.isDefault !== undefined ? request.isDefault : existing.is_default;

  if (nextIsDefault) {
    const clearRes = await supabase
      .from("settlement_handles")
      .update({ is_default: false })
      .eq("user_id", userId)
      .eq("is_default", true)
      .neq("id", handleId);

    if (clearRes.error) {
      return {
        ok: false,
        status: 500,
        code: "SERVER_ERROR",
        error:
          clearRes.error.message || "Unable to update existing default handle.",
      };
    }
  }

  const { data: updated, error: updateErr } = await supabase
    .from("settlement_handles")
    .update({
      provider: nextProvider,
      handle: nextHandle,
      display_note: nextDisplayNote,
      is_default: nextIsDefault,
    })
    .eq("id", handleId)
    .eq("user_id", userId)
    .select(
      "id, user_id, provider, handle, display_note, is_default, created_at, updated_at",
    )
    .single();

  if (updateErr || !updated) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: updateErr?.message || "Failed to update settlement handle.",
    };
  }

  const listRes = await listSettlementHandles();
  return {
    ok: true,
    data: {
      handle: updated,
      handles: listRes.ok ? listRes.data.handles : [updated],
    },
  };
}

export async function deleteSettlementHandle(
  request: DeleteSettlementHandleRequest,
): Promise<ActionResult<DeleteSettlementHandleOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const handleId = request.handleId?.trim();
  if (!handleId) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_HANDLE_ID",
      error: "Settlement handle ID is required.",
    };
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("settlement_handles")
    .select("id")
    .eq("id", handleId)
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: fetchErr.message || "Unable to verify settlement handle.",
    };
  }

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "HANDLE_NOT_FOUND",
      error: "Settlement handle not found.",
    };
  }

  const { error: deleteErr } = await supabase
    .from("settlement_handles")
    .delete()
    .eq("id", handleId)
    .eq("user_id", userId);

  if (deleteErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: deleteErr.message || "Failed to delete settlement handle.",
    };
  }

  const listRes = await listSettlementHandles();
  return {
    ok: true,
    data: {
      deletedHandleId: handleId,
      handles: listRes.ok ? listRes.data.handles : [],
    },
  };
}

export async function getSecuritySessions(
  meta: RequestDeviceMeta = {},
): Promise<ActionResult<GetSecuritySessionsOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const sessionRes =
    (await supabase.auth.getSession?.()) ?? { data: { session: null } };
  const currentSessionId = extractSessionIdFromJwt(
    sessionRes?.data?.session?.access_token,
  );

  return {
    ok: true,
    data: {
      sso: extractSsoStatus(user),
      passkeys: [],
      sessions: [buildCurrentDeviceSession(user.id, meta, currentSessionId)],
    },
  };
}

export async function revokeSessions(
  request: RevokeSessionsRequest,
  meta: RequestDeviceMeta = {},
): Promise<ActionResult<RevokeSessionsOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const sessionRes =
    (await supabase.auth.getSession?.()) ?? { data: { session: null } };
  const currentSessionId = extractSessionIdFromJwt(
    sessionRes?.data?.session?.access_token,
  );

  const currentFallbackId = `session-current-${user.id.slice(0, 8)}`;
  const resolvedScope: "others" | "local" =
    request.scope ??
    (request.sessionId?.trim() === (currentSessionId || currentFallbackId)
      ? "local"
      : "others");

  const { error } = await supabase.auth.signOut({ scope: resolvedScope });
  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error:
        error.message ||
        (resolvedScope === "local"
          ? "Failed to sign out current device."
          : "Failed to sign out other devices."),
    };
  }

  if (resolvedScope === "local") {
    return {
      ok: true,
      data: {
        scope: "local",
        signedOutLocal: true,
        sessions: [],
        message: "Signed out current device.",
      },
    };
  }

  return {
    ok: true,
    data: {
      scope: "others",
      signedOutLocal: false,
      sessions: [buildCurrentDeviceSession(user.id, meta, currentSessionId)],
      message: "Signed out all other devices.",
    },
  };
}

interface PasskeyApi {
  list?: () => Promise<{
    data: Array<{
      id: string;
      friendly_name?: string | null;
      created_at: string;
      last_used_at?: string | null;
    }> | null;
    error: { message?: string } | null;
  }>;
  delete?: (params: { passkeyId: string }) => Promise<{
    error: { message?: string } | null;
  }>;
}

export async function listPasskeys(): Promise<ActionResult<ListPasskeysOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const passkeyApi = (supabase.auth as unknown as { passkey?: PasskeyApi })
    .passkey;
  if (typeof passkeyApi?.list !== "function") {
    return {
      ok: true,
      data: { passkeys: [], managedBy: "supabase_auth" },
    };
  }

  try {
    const { data, error } = await passkeyApi.list();
    if (error || !Array.isArray(data)) {
      return {
        ok: true,
        data: { passkeys: [], managedBy: "supabase_auth" },
      };
    }

    return {
      ok: true,
      data: {
        passkeys: data.map((item) => ({
          id: item.id,
          credentialId: item.id,
          name: item.friendly_name?.trim() || "Passkey",
          createdAt: item.created_at,
          lastUsedAt: item.last_used_at ?? null,
          provider: "supabase",
        })),
        managedBy: "supabase_auth",
      },
    };
  } catch {
    return {
      ok: true,
      data: { passkeys: [], managedBy: "supabase_auth" },
    };
  }
}

export async function deletePasskey(
  request: DeletePasskeyRequest,
): Promise<ActionResult<DeletePasskeyOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const passkeyId = request.passkeyId?.trim();
  if (!passkeyId) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PASSKEY_ID",
      error: "Passkey ID is required.",
    };
  }

  const passkeyApi = (supabase.auth as unknown as { passkey?: PasskeyApi })
    .passkey;
  if (typeof passkeyApi?.delete !== "function") {
    return {
      ok: false,
      status: 501,
      code: "PASSKEY_UNSUPPORTED",
      error:
        "Passkey deletion is managed via Supabase Auth (supabase.auth.passkey.delete).",
    };
  }

  const { error: deleteErr } = await passkeyApi.delete({ passkeyId });
  if (deleteErr) {
    return {
      ok: false,
      status: 400,
      code: "PASSKEY_DELETE_FAILED",
      error: deleteErr.message || "Failed to remove passkey.",
    };
  }

  const listRes = await listPasskeys();
  return {
    ok: true,
    data: {
      removedPasskeyId: passkeyId,
      passkeys: listRes.ok ? listRes.data.passkeys : [],
      managedBy: "supabase_auth",
    },
  };
}

export async function getSettingsReport(
  request: SettingsReportRequest = {},
): Promise<ActionResult<SettingsReportOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const rl = await checkRateLimit({
    key: `report-settings:${userId}`,
    limit: 10,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      error: "Too many report requests. Please try again shortly.",
      details: { retryAfterSeconds: rl.retryAfterSeconds },
    };
  }

  const targetGroupId = request.groupId?.trim();
  const { data: memberships, error: memErr } = await supabase
    .from("group_members")
    .select("group_id")
    .eq("user_id", userId);

  if (memErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error:
        memErr.message || "Unable to verify group memberships for report.",
    };
  }

  const memberGroupIds = Array.from(
    new Set((memberships ?? []).map((m) => m.group_id)),
  );

  if (targetGroupId && !memberGroupIds.includes(targetGroupId)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "You do not have access to this group.",
    };
  }

  const scopedGroupIds = targetGroupId ? [targetGroupId] : memberGroupIds;
  if (scopedGroupIds.length === 0) {
    return {
      ok: true,
      data: {
        expenses: [],
        totalCount: 0,
        truncated: false,
      },
    };
  }

  const { data: rows, error: expErr, count } = await supabase
    .from("expenses")
    .select("*", { count: "exact" })
    .in("group_id", scopedGroupIds)
    .is("deleted_at", null)
    .order("expense_date", { ascending: false })
    .limit(SETTINGS_REPORT_MAX_ROWS + 1);

  if (expErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: expErr.message || "Unable to load ledger report.",
    };
  }

  const rawList: Expense[] = rows ?? [];
  const truncated = rawList.length > SETTINGS_REPORT_MAX_ROWS;
  const expenses = truncated
    ? rawList.slice(0, SETTINGS_REPORT_MAX_ROWS)
    : rawList;
  const totalCount =
    typeof count === "number" ? count : rawList.length;

  return {
    ok: true,
    data: {
      expenses,
      totalCount,
      truncated,
    },
  };
}
