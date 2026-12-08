import type { User as AuthUser } from "@supabase/supabase-js";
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
import {
  AppError,
  BadRequestError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
  RateLimitError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "@/lib/errors";
import { checkRateLimit } from "@/lib/security/rate-limit";
import type {
  Expense,
  NotificationPrefs,
  SettlementHandle,
  SettlementHandleProvider,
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
): Promise<GetSettingsOutput> {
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
    throw new NotFoundError(
      "User profile record was not found.",
      "USER_NOT_FOUND",
    );
  }

  if (membershipsRes.error) {
    throw new InternalServerError(
      membershipsRes.error.message || "Unable to load group count.",
      "SERVER_ERROR",
    );
  }

  if (handlesRes.error) {
    throw new InternalServerError(
      handlesRes.error.message || "Unable to load settlement handles.",
      "SERVER_ERROR",
    );
  }

  const groupCount = new Set(
    (membershipsRes.data ?? []).map((m) => m.group_id),
  ).size;

  return {
    user: profile,
    groupCount,
    handles: sortHandles(handlesRes.data ?? []),
  };
}

export async function updateSettings(
  request: UpdateSettingsRequest,
): Promise<UpdateSettingsOutput> {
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

  const existing = await getAuthenticatedProfile();
  if (!existing) {
    throw new NotFoundError(
      "User profile record was not found.",
      "USER_NOT_FOUND",
    );
  }

  let nextFullName = existing.full_name;
  if (request.fullName !== undefined) {
    const trimmed = request.fullName.trim();
    if (trimmed.length < 2 || trimmed.length > 100) {
      throw new BadRequestError(
        "Full name must be between 2 and 100 characters.",
        "INVALID_FULL_NAME",
      );
    }
    nextFullName = trimmed;
  }

  let nextPhoneNumber = existing.phone_number;
  if (request.phoneNumber !== undefined) {
    const phoneCheck = normalizePhoneNumber(request.phoneNumber);
    if (!phoneCheck.ok) {
      throw new BadRequestError(phoneCheck.message, "INVALID_PHONE");
    }
    nextPhoneNumber = phoneCheck.value;
  }

  let nextTimezone = existing.timezone || DEFAULT_TIMEZONE;
  if (request.timezone !== undefined) {
    const tzCheck = validateTimezone(request.timezone);
    if (!tzCheck.ok) {
      throw new BadRequestError(tzCheck.message, "INVALID_TIMEZONE");
    }
    nextTimezone = tzCheck.value;
  }

  let nextDisplayCurrency =
    existing.display_currency || existing.base_currency || "USD";
  if (request.displayCurrency !== undefined) {
    const code = request.displayCurrency.trim().toUpperCase();
    if (!isValidCurrencyCode(code)) {
      throw new BadRequestError(
        "Display currency must be a valid 3-letter ISO-4217 code.",
        "INVALID_CURRENCY",
      );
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
      throw new BadRequestError(
        "Personal monthly share cap must be a non-negative integer in minor units.",
        "INVALID_PERSONAL_CAP",
      );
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
      throw new BadRequestError(avatarCheck.message, "INVALID_AVATAR");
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
    throw new InternalServerError(
      updateErr?.message || "Failed to update settings.",
      "SERVER_ERROR",
    );
  }

  return {
    user: updatedUser,
  };
}

export async function listSettlementHandles(): Promise<ListSettlementHandlesOutput> {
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

  const { data, error } = await supabase
    .from("settlement_handles")
    .select(
      "id, user_id, provider, handle, display_note, is_default, created_at, updated_at",
    )
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });

  if (error) {
    throw new InternalServerError(
      error.message || "Unable to load settlement handles.",
      "SERVER_ERROR",
    );
  }

  return {
    handles: sortHandles(data ?? []),
  };
}

export async function createSettlementHandle(
  request: CreateSettlementHandleRequest,
): Promise<MutateSettlementHandleOutput> {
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

  const provider = request.provider?.trim().toUpperCase().replace(/\s+/g, "_");
  if (!provider || !VALID_PROVIDER_SET.has(provider)) {
    throw new BadRequestError(
      "Provider must be Venmo, Zelle, Cash App, PayPal, Wise, Revolut, Bank Transfer, or Custom.",
      "INVALID_PROVIDER",
    );
  }

  const handleCheck = normalizeHandleTag(request.handle ?? "");
  if (!handleCheck.ok) {
    throw new BadRequestError(handleCheck.message, "INVALID_HANDLE");
  }

  const noteCheck = normalizeDisplayNote(request.displayNote);
  if (!noteCheck.ok) {
    throw new BadRequestError(noteCheck.message, "INVALID_DISPLAY_NOTE");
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
    throw new InternalServerError(
      dupErr.message || "Unable to verify existing settlement handles.",
      "SERVER_ERROR",
    );
  }

  const normalizedTag = handleCheck.value.toLowerCase();
  const duplicate = (existingHandles ?? []).find(
    (h) => h.handle.trim().toLowerCase() === normalizedTag,
  );
  if (duplicate) {
    const listRes = await listSettlementHandles();
    return {
      handle: duplicate,
      handles: listRes.handles,
    };
  }

  if (isDefault) {
    const clearRes = await supabase
      .from("settlement_handles")
      .update({ is_default: false })
      .eq("user_id", userId)
      .eq("is_default", true);

    if (clearRes.error) {
      throw new InternalServerError(
        clearRes.error.message || "Unable to update existing default handle.",
        "SERVER_ERROR",
      );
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
    throw new InternalServerError(
      insertErr?.message || "Failed to create settlement handle.",
      "SERVER_ERROR",
    );
  }

  const listRes = await listSettlementHandles();
  return {
    handle: created,
    handles: listRes.handles,
  };
}

export async function updateSettlementHandle(
  request: UpdateSettlementHandleRequest,
): Promise<MutateSettlementHandleOutput> {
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

  const handleId = request.handleId?.trim();
  if (!handleId) {
    throw new BadRequestError(
      "Settlement handle ID is required.",
      "INVALID_HANDLE_ID",
    );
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
    throw new InternalServerError(
      fetchErr.message || "Unable to load settlement handle.",
      "SERVER_ERROR",
    );
  }

  if (!existing) {
    throw new NotFoundError(
      "Settlement handle not found.",
      "HANDLE_NOT_FOUND",
    );
  }

  let nextProvider = existing.provider;
  if (request.provider !== undefined) {
    const normalized = request.provider.trim().toUpperCase().replace(/\s+/g, "_");
    if (!VALID_PROVIDER_SET.has(normalized)) {
      throw new BadRequestError(
        "Provider must be Venmo, Zelle, Cash App, PayPal, Wise, Revolut, Bank Transfer, or Custom.",
        "INVALID_PROVIDER",
      );
    }
    nextProvider = normalized as SettlementHandleProvider;
  }

  let nextHandle = existing.handle;
  if (request.handle !== undefined) {
    const handleCheck = normalizeHandleTag(request.handle);
    if (!handleCheck.ok) {
      throw new BadRequestError(handleCheck.message, "INVALID_HANDLE");
    }
    nextHandle = handleCheck.value;
  }

  let nextDisplayNote = existing.display_note;
  if (request.displayNote !== undefined) {
    const noteCheck = normalizeDisplayNote(request.displayNote);
    if (!noteCheck.ok) {
      throw new BadRequestError(noteCheck.message, "INVALID_DISPLAY_NOTE");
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
      throw new InternalServerError(
        clearRes.error.message || "Unable to update existing default handle.",
        "SERVER_ERROR",
      );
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
    throw new InternalServerError(
      updateErr?.message || "Failed to update settlement handle.",
      "SERVER_ERROR",
    );
  }

  const listRes = await listSettlementHandles();
  return {
    handle: updated,
    handles: listRes.handles,
  };
}

export async function deleteSettlementHandle(
  request: DeleteSettlementHandleRequest,
): Promise<DeleteSettlementHandleOutput> {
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

  const handleId = request.handleId?.trim();
  if (!handleId) {
    throw new BadRequestError(
      "Settlement handle ID is required.",
      "INVALID_HANDLE_ID",
    );
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("settlement_handles")
    .select("id")
    .eq("id", handleId)
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchErr) {
    throw new InternalServerError(
      fetchErr.message || "Unable to verify settlement handle.",
      "SERVER_ERROR",
    );
  }

  if (!existing) {
    throw new NotFoundError(
      "Settlement handle not found.",
      "HANDLE_NOT_FOUND",
    );
  }

  const { error: deleteErr } = await supabase
    .from("settlement_handles")
    .delete()
    .eq("id", handleId)
    .eq("user_id", userId);

  if (deleteErr) {
    throw new InternalServerError(
      deleteErr.message || "Failed to delete settlement handle.",
      "SERVER_ERROR",
    );
  }

  const listRes = await listSettlementHandles();
  return {
    deletedHandleId: handleId,
    handles: listRes.handles,
  };
}

export async function getSecuritySessions(
  meta: RequestDeviceMeta = {},
): Promise<GetSecuritySessionsOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SERVICE_UNAVAILABLE",
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new UnauthorizedError("Authentication required.", "UNAUTHORIZED");
  }

  const sessionRes =
    (await supabase.auth.getSession?.()) ?? { data: { session: null } };
  const currentSessionId = extractSessionIdFromJwt(
    sessionRes?.data?.session?.access_token,
  );

  return {
    sso: extractSsoStatus(user),
    passkeys: [],
    sessions: [buildCurrentDeviceSession(user.id, meta, currentSessionId)],
  };
}

export async function revokeSessions(
  request: RevokeSessionsRequest,
  meta: RequestDeviceMeta = {},
): Promise<RevokeSessionsOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SERVICE_UNAVAILABLE",
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new UnauthorizedError("Authentication required.", "UNAUTHORIZED");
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
    throw new InternalServerError(
      error.message ||
        (resolvedScope === "local"
          ? "Failed to sign out current device."
          : "Failed to sign out other devices."),
      "SERVER_ERROR",
    );
  }

  if (resolvedScope === "local") {
    return {
      scope: "local",
      signedOutLocal: true,
      sessions: [],
      message: "Signed out current device.",
    };
  }

  return {
    scope: "others",
    signedOutLocal: false,
    sessions: [buildCurrentDeviceSession(user.id, meta, currentSessionId)],
    message: "Signed out all other devices.",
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

export async function listPasskeys(): Promise<ListPasskeysOutput> {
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

  const passkeyApi = (supabase.auth as unknown as { passkey?: PasskeyApi })
    .passkey;
  if (typeof passkeyApi?.list !== "function") {
    return { passkeys: [], managedBy: "supabase_auth" };
  }

  try {
    const { data, error } = await passkeyApi.list();
    if (error || !Array.isArray(data)) {
      return { passkeys: [], managedBy: "supabase_auth" };
    }

    return {
      passkeys: data.map((item) => ({
        id: item.id,
        credentialId: item.id,
        name: item.friendly_name?.trim() || "Passkey",
        createdAt: item.created_at,
        lastUsedAt: item.last_used_at ?? null,
        provider: "supabase",
      })),
      managedBy: "supabase_auth",
    };
  } catch {
    return { passkeys: [], managedBy: "supabase_auth" };
  }
}

export async function deletePasskey(
  request: DeletePasskeyRequest,
): Promise<DeletePasskeyOutput> {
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

  const passkeyId = request.passkeyId?.trim();
  if (!passkeyId) {
    throw new BadRequestError(
      "Passkey ID is required.",
      "INVALID_PASSKEY_ID",
    );
  }

  const passkeyApi = (supabase.auth as unknown as { passkey?: PasskeyApi })
    .passkey;
  if (typeof passkeyApi?.delete !== "function") {
    throw new AppError(
      "Passkey deletion is managed via Supabase Auth (supabase.auth.passkey.delete).",
      501,
      "PASSKEY_UNSUPPORTED",
    );
  }

  const { error: deleteErr } = await passkeyApi.delete({ passkeyId });
  if (deleteErr) {
    throw new BadRequestError(
      deleteErr.message || "Failed to remove passkey.",
      "PASSKEY_DELETE_FAILED",
    );
  }

  const listRes = await listPasskeys();
  return {
    removedPasskeyId: passkeyId,
    passkeys: listRes.passkeys,
    managedBy: "supabase_auth",
  };
}

export async function getSettingsReport(
  request: SettingsReportRequest = {},
): Promise<SettingsReportOutput> {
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

  const rl = await checkRateLimit({
    key: `report-settings:${userId}`,
    limit: 10,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    throw new RateLimitError(
      "Too many report requests. Please try again shortly.",
      rl.retryAfterSeconds,
      "RATE_LIMITED",
    );
  }

  const targetGroupId = request.groupId?.trim();
  const { data: memberships, error: memErr } = await supabase
    .from("group_members")
    .select("group_id")
    .eq("user_id", userId);

  if (memErr) {
    throw new InternalServerError(
      memErr.message || "Unable to verify group memberships for report.",
      "SERVER_ERROR",
    );
  }

  const memberGroupIds = Array.from(
    new Set((memberships ?? []).map((m) => m.group_id)),
  );

  if (targetGroupId && !memberGroupIds.includes(targetGroupId)) {
    throw new ForbiddenError(
      "You do not have access to this group.",
      "FORBIDDEN",
    );
  }

  const scopedGroupIds = targetGroupId ? [targetGroupId] : memberGroupIds;
  if (scopedGroupIds.length === 0) {
    return {
      expenses: [],
      totalCount: 0,
      truncated: false,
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
    throw new InternalServerError(
      expErr.message || "Unable to load ledger report.",
      "SERVER_ERROR",
    );
  }

  const rawList: Expense[] = rows ?? [];
  const truncated = rawList.length > SETTINGS_REPORT_MAX_ROWS;
  const expenses = truncated
    ? rawList.slice(0, SETTINGS_REPORT_MAX_ROWS)
    : rawList;
  const totalCount = typeof count === "number" ? count : rawList.length;

  return {
    expenses,
    totalCount,
    truncated,
  };
}
