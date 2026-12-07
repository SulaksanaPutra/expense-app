import type { User } from "@supabase/supabase-js";
import type {
  SecuritySessionsResource,
  SettlementHandleResource,
  UserProfileEntity,
  UserProfileResource,
} from "@/dto/settings";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import {
  getUserGroupBalances,
  type UserGroupBalanceSummary,
} from "@/services/groups/departure";
import { createClient } from "@/lib/supabase/server";
import { isValidCurrencyCode } from "@/utils/money";
import {
  buildSecuritySessionsData,
  extractSessionIdFromJwt,
  type RequestDeviceMeta,
} from "./security";
import {
  listSettlementHandles,
  type SettingsSupabaseClient,
} from "./settlement-handles";

export { buildFullLedgerExport } from "./export";

export interface SettingsAuthUser {
  id: string;
  email?: string | null;
  fullName?: string | null;
  avatarUrl?: string | null;
}

export interface SettingsNotificationPrefs {
  new_expense_added: boolean;
  settlement_recorded: boolean;
  cycle_close_reminder: boolean;
  monthly_summary_digest: boolean;
}

export interface SettingsUserProfile
  extends Omit<UserProfileResource, "notificationPrefs"> {
  notificationPrefs: SettingsNotificationPrefs;
}

export interface SettingsPageData {
  profile: SettingsUserProfile;
  groupCount: number;
  settlementHandles: SettlementHandleResource[];
  loadError: string | null;
}

export interface SettingsPageContext extends SettingsPageData {
  balances: UserGroupBalanceSummary[];
  security: SecuritySessionsResource;
}

export const DEFAULT_USER_PREFS: SettingsNotificationPrefs = {
  new_expense_added: true,
  settlement_recorded: true,
  cycle_close_reminder: true,
  monthly_summary_digest: false,
};

export const DEFAULT_TIMEZONE = "America/Los_Angeles";

type SettingsUserRow = Pick<
  UserProfileEntity,
  | "id"
  | "full_name"
  | "email"
  | "phone_number"
  | "timezone"
  | "base_currency"
  | "display_currency"
  | "personal_share_cap_cents"
  | "auto_include_in_expenses"
  | "notification_prefs"
  | "created_at"
>;

function isMissingColumnError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  const msg = (error.message ?? "").toLowerCase();
  return msg.includes("schema cache") || msg.includes("does not exist");
}

function readLegacyTimezone(rawPrefs: unknown): string {
  if (rawPrefs && typeof rawPrefs === "object") {
    const tz = (rawPrefs as Record<string, unknown>).timezone;
    if (typeof tz === "string" && tz.trim()) return tz.trim();
  }
  return DEFAULT_TIMEZONE;
}

function readLegacyAutoInclude(rawPrefs: unknown): boolean {
  if (rawPrefs && typeof rawPrefs === "object") {
    const val = (rawPrefs as Record<string, unknown>).auto_include_in_expenses;
    if (typeof val === "boolean") return val;
  }
  return true;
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
  raw: unknown,
): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof raw !== "string") {
    return {
      ok: false,
      message: "Timezone must be a valid IANA timezone identifier.",
    };
  }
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

export function normalizeNotificationPrefs(
  raw: unknown,
): SettingsNotificationPrefs {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;

  const newExpenseAdded =
    typeof obj.new_expense_added === "boolean"
      ? obj.new_expense_added
      : typeof obj.new_expense === "boolean"
        ? obj.new_expense
        : DEFAULT_USER_PREFS.new_expense_added;

  const settlementRecorded =
    typeof obj.settlement_recorded === "boolean"
      ? obj.settlement_recorded
      : typeof obj.settlement_confirmation === "boolean"
        ? obj.settlement_confirmation
        : DEFAULT_USER_PREFS.settlement_recorded;

  const cycleCloseReminder =
    typeof obj.cycle_close_reminder === "boolean"
      ? obj.cycle_close_reminder
      : typeof obj.auto_settlement_reminders === "boolean"
        ? obj.auto_settlement_reminders
        : DEFAULT_USER_PREFS.cycle_close_reminder;

  const monthlySummaryDigest =
    typeof obj.monthly_summary_digest === "boolean"
      ? obj.monthly_summary_digest
      : typeof obj.monthly_recap === "boolean"
        ? obj.monthly_recap
        : DEFAULT_USER_PREFS.monthly_summary_digest;

  return {
    new_expense_added: newExpenseAdded,
    settlement_recorded: settlementRecorded,
    cycle_close_reminder: cycleCloseReminder,
    monthly_summary_digest: monthlySummaryDigest,
  };
}

function buildFallbackProfile(authUser: SettingsAuthUser): SettingsUserProfile {
  return {
    id: authUser.id,
    fullName:
      authUser.fullName?.trim() ||
      authUser.email?.split("@")[0] ||
      "LedgerSplit User",
    email: authUser.email ?? "",
    avatarUrl: authUser.avatarUrl ?? null,
    phoneNumber: null,
    timezone: DEFAULT_TIMEZONE,
    displayCurrency: "USD",
    personalShareCapCents: null,
    autoIncludeInExpenses: true,
    notificationPrefs: { ...DEFAULT_USER_PREFS },
    createdAt: new Date().toISOString(),
  };
}

export async function getSettingsPageData(
  supabase: SettingsSupabaseClient,
  authUser: SettingsAuthUser,
): Promise<SettingsPageData> {
  const fallbackProfile = buildFallbackProfile(authUser);

  try {
    const [
      { data: userRow, error: userErr },
      { data: membershipRows, error: memErr },
      handlesRes,
    ] = await Promise.all([
      supabase
        .from("users")
        .select(
          "id, full_name, email, phone_number, timezone, base_currency, display_currency, personal_share_cap_cents, auto_include_in_expenses, notification_prefs, created_at",
        )
        .eq("id", authUser.id)
        .maybeSingle(),
      supabase
        .from("group_members")
        .select("group_id")
        .eq("user_id", authUser.id)
        .eq("status", "ACTIVE"),
      Promise.resolve()
        .then(() => listSettlementHandles(supabase, authUser.id))
        .catch(() => ({
          ok: true as const,
          handles: [] as SettlementHandleResource[],
        })),
    ]);

    const settlementHandles = handlesRes.ok ? handlesRes.handles : [];

    let resolvedUserRow: SettingsUserRow | null =
      userRow as SettingsUserRow | null;
    if (userErr && isMissingColumnError(userErr)) {
      const fb = await supabase
        .from("users")
        .select(
          "id, full_name, email, phone_number, base_currency, personal_share_cap_cents, notification_prefs, created_at",
        )
        .eq("id", authUser.id)
        .maybeSingle();
      if (fb.error) {
        return {
          profile: fallbackProfile,
          groupCount: 0,
          settlementHandles: [],
          loadError: fb.error.message || "Unable to load profile settings.",
        };
      }
      resolvedUserRow = fb.data
        ? ({
            ...fb.data,
            timezone: readLegacyTimezone(fb.data.notification_prefs),
            display_currency: fb.data.base_currency || "USD",
            auto_include_in_expenses: readLegacyAutoInclude(
              fb.data.notification_prefs,
            ),
          } as SettingsUserRow)
        : null;
    } else if (userErr) {
      return {
        profile: fallbackProfile,
        groupCount: 0,
        settlementHandles: [],
        loadError: userErr.message || "Unable to load profile settings.",
      };
    }

    const resolvedDisplayCurrency =
      resolvedUserRow?.display_currency ||
      resolvedUserRow?.base_currency ||
      "USD";

    const profile: SettingsUserProfile = resolvedUserRow
      ? {
          id: resolvedUserRow.id,
          fullName: resolvedUserRow.full_name || fallbackProfile.fullName,
          email: resolvedUserRow.email || fallbackProfile.email,
          avatarUrl: authUser.avatarUrl ?? null,
          phoneNumber: resolvedUserRow.phone_number ?? null,
          timezone: resolvedUserRow.timezone || DEFAULT_TIMEZONE,
          displayCurrency: resolvedDisplayCurrency,
          personalShareCapCents:
            resolvedUserRow.personal_share_cap_cents !== null &&
            resolvedUserRow.personal_share_cap_cents !== undefined
              ? Number(resolvedUserRow.personal_share_cap_cents)
              : null,
          autoIncludeInExpenses:
            typeof resolvedUserRow.auto_include_in_expenses === "boolean"
              ? resolvedUserRow.auto_include_in_expenses
              : true,
          notificationPrefs: normalizeNotificationPrefs(
            resolvedUserRow.notification_prefs,
          ),
          createdAt: resolvedUserRow.created_at || fallbackProfile.createdAt,
        }
      : fallbackProfile;

    const groupCount = memErr
      ? 0
      : new Set((membershipRows ?? []).map((m) => m.group_id)).size;

    return {
      profile,
      groupCount,
      settlementHandles,
      loadError: memErr ? memErr.message : null,
    };
  } catch (err) {
    return {
      profile: fallbackProfile,
      groupCount: 0,
      settlementHandles: [],
      loadError:
        err instanceof Error ? err.message : "Unable to load settings.",
    };
  }
}

export async function loadSettingsPageContext(params: {
  user: User;
  requestMeta?: Omit<RequestDeviceMeta, "currentSessionId">;
}): Promise<SettingsPageContext> {
  const authUserSummary: SettingsAuthUser = {
    id: params.user.id,
    email: params.user.email ?? null,
    fullName:
      typeof params.user.user_metadata?.full_name === "string"
        ? params.user.user_metadata.full_name
        : null,
    avatarUrl:
      typeof params.user.user_metadata?.avatar_url === "string"
        ? params.user.user_metadata.avatar_url
        : null,
  };

  let settingsData: SettingsPageData = {
    profile: buildFallbackProfile(authUserSummary),
    groupCount: 0,
    settlementHandles: [],
    loadError: null,
  };

  let balances: UserGroupBalanceSummary[] = [];
  let currentSessionId: string | null = null;

  if (hasSupabaseEnv()) {
    const supabase = await createClient();
    const [loadedSettings, balanceRes, sessionRes] = await Promise.all([
      getSettingsPageData(supabase, authUserSummary),
      getUserGroupBalances(supabase, params.user.id),
      supabase.auth.getSession?.() ??
        Promise.resolve({ data: { session: null } }),
    ]);
    settingsData = loadedSettings;
    if (balanceRes.ok) {
      balances = balanceRes.balances;
    }
    currentSessionId = extractSessionIdFromJwt(
      sessionRes?.data?.session?.access_token,
    );
  }

  const security = buildSecuritySessionsData(params.user, {
    ...params.requestMeta,
    currentSessionId,
  });

  return {
    ...settingsData,
    balances,
    security,
  };
}

export interface UpdateSettingsPayload {
  full_name?: unknown;
  phone_number?: unknown;
  timezone?: unknown;
  display_currency?: unknown;
  personal_share_cap_cents?: unknown;
  auto_include_in_expenses?: unknown;
  avatar_url?: unknown;
  notification_prefs?: unknown;
}

export type UpdateSettingsResult =
  | {
      ok: true;
      profile: SettingsUserProfile;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
    };

export async function updateUserSettings(
  supabase: SettingsSupabaseClient,
  authUser: SettingsAuthUser,
  rawInput: unknown,
): Promise<UpdateSettingsResult> {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PAYLOAD",
      message: "Invalid settings request payload.",
    };
  }

  const input = rawInput as UpdateSettingsPayload;

  const existingRes = await supabase
    .from("users")
    .select(
      "id, full_name, email, phone_number, timezone, base_currency, display_currency, personal_share_cap_cents, auto_include_in_expenses, notification_prefs, created_at",
    )
    .eq("id", authUser.id)
    .maybeSingle();

  let existingRow: SettingsUserRow | null =
    existingRes.data as SettingsUserRow | null;
  let useLegacyUserColumns = false;

  if (existingRes.error && isMissingColumnError(existingRes.error)) {
    useLegacyUserColumns = true;
    const fb = await supabase
      .from("users")
      .select(
        "id, full_name, email, phone_number, base_currency, personal_share_cap_cents, notification_prefs, created_at",
      )
      .eq("id", authUser.id)
      .maybeSingle();
    if (fb.error) {
      return {
        ok: false,
        status: 500,
        code: "SERVER_ERROR",
        message: fb.error.message || "Unable to load user profile.",
      };
    }
    existingRow = fb.data
      ? ({
          ...fb.data,
          timezone: readLegacyTimezone(fb.data.notification_prefs),
          display_currency: fb.data.base_currency || "USD",
          auto_include_in_expenses: readLegacyAutoInclude(
            fb.data.notification_prefs,
          ),
        } as SettingsUserRow)
      : null;
  } else if (existingRes.error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      message: existingRes.error.message || "Unable to load user profile.",
    };
  }

  if (!existingRow) {
    return {
      ok: false,
      status: 404,
      code: "USER_NOT_FOUND",
      message: "User profile record was not found.",
    };
  }

  // Validate full_name
  let nextFullName = existingRow.full_name;
  if (input.full_name !== undefined) {
    if (typeof input.full_name !== "string") {
      return {
        ok: false,
        status: 400,
        code: "INVALID_FULL_NAME",
        message: "Full name must be a text value.",
      };
    }
    const trimmed = input.full_name.trim();
    if (trimmed.length < 2 || trimmed.length > 100) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_FULL_NAME",
        message: "Full name must be between 2 and 100 characters.",
      };
    }
    nextFullName = trimmed;
  }

  // Validate phone_number
  let nextPhoneNumber = existingRow.phone_number;
  if (input.phone_number !== undefined) {
    const phoneCheck = normalizePhoneNumber(
      input.phone_number === null ? null : String(input.phone_number),
    );
    if (!phoneCheck.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PHONE",
        message: phoneCheck.message,
      };
    }
    nextPhoneNumber = phoneCheck.value;
  }

  // Validate timezone
  let nextTimezone = existingRow.timezone || DEFAULT_TIMEZONE;
  if (input.timezone !== undefined) {
    const tzCheck = validateTimezone(input.timezone);
    if (!tzCheck.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_TIMEZONE",
        message: tzCheck.message,
      };
    }
    nextTimezone = tzCheck.value;
  }

  // Validate display_currency
  let nextDisplayCurrency =
    existingRow.display_currency || existingRow.base_currency || "USD";
  if (input.display_currency !== undefined) {
    const code =
      typeof input.display_currency === "string"
        ? input.display_currency.trim().toUpperCase()
        : "";
    if (!isValidCurrencyCode(code)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_CURRENCY",
        message: "Display currency must be a valid 3-letter ISO-4217 code.",
      };
    }
    nextDisplayCurrency = code;
  }

  // Validate personal_share_cap_cents (BIGINT integer minor units only)
  let nextCapCents: number | null =
    existingRow.personal_share_cap_cents !== null &&
    existingRow.personal_share_cap_cents !== undefined
      ? Number(existingRow.personal_share_cap_cents)
      : null;

  if (input.personal_share_cap_cents !== undefined) {
    if (
      input.personal_share_cap_cents === null ||
      input.personal_share_cap_cents === ""
    ) {
      nextCapCents = null;
    } else if (
      typeof input.personal_share_cap_cents !== "number" &&
      typeof input.personal_share_cap_cents !== "string"
    ) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PERSONAL_CAP",
        message:
          "Personal monthly share cap must be a non-negative integer in minor units.",
      };
    } else {
      const num = Number(input.personal_share_cap_cents);
      if (!Number.isSafeInteger(num) || num < 0) {
        return {
          ok: false,
          status: 400,
          code: "INVALID_PERSONAL_CAP",
          message:
            "Personal monthly share cap must be a non-negative integer in minor units.",
        };
      }
      nextCapCents = num;
    }
  }

  // Validate auto_include_in_expenses
  let nextAutoInclude =
    typeof existingRow.auto_include_in_expenses === "boolean"
      ? existingRow.auto_include_in_expenses
      : true;
  if (input.auto_include_in_expenses !== undefined) {
    if (typeof input.auto_include_in_expenses !== "boolean") {
      return {
        ok: false,
        status: 400,
        code: "INVALID_AUTO_INCLUDE",
        message: "auto_include_in_expenses must be a boolean.",
      };
    }
    nextAutoInclude = input.auto_include_in_expenses;
  }

  // Validate avatar_url (optional; stored on Supabase Auth metadata)
  let nextAvatarUrl = authUser.avatarUrl ?? null;
  let avatarChanged = false;
  if (input.avatar_url !== undefined) {
    const avatarCheck = validateAvatarUrl(
      input.avatar_url === null ? null : String(input.avatar_url),
    );
    if (!avatarCheck.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_AVATAR",
        message: avatarCheck.message,
      };
    }
    if (avatarCheck.value !== nextAvatarUrl) {
      nextAvatarUrl = avatarCheck.value;
      avatarChanged = true;
    }
  }

  // Validate & merge notification_prefs (4 v2 switches)
  const currentPrefs = normalizeNotificationPrefs(existingRow.notification_prefs);
  const nextPrefs: SettingsNotificationPrefs = { ...currentPrefs };

  if (input.notification_prefs !== undefined) {
    if (
      !input.notification_prefs ||
      typeof input.notification_prefs !== "object"
    ) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_NOTIFICATION_PREFS",
        message: "notification_prefs must be an object.",
      };
    }
    const rawPrefs = input.notification_prefs as Record<string, unknown>;

    const booleanKeys: Array<keyof SettingsNotificationPrefs> = [
      "new_expense_added",
      "settlement_recorded",
      "cycle_close_reminder",
      "monthly_summary_digest",
    ];

    for (const key of booleanKeys) {
      if (rawPrefs[key] !== undefined) {
        if (typeof rawPrefs[key] !== "boolean") {
          return {
            ok: false,
            status: 400,
            code: "INVALID_NOTIFICATION_PREFS",
            message: `${key} must be a boolean.`,
          };
        }
        nextPrefs[key] = rawPrefs[key] as boolean;
      }
    }
  }

  let updatedUser: SettingsUserRow | null = null;
  let updateErr: { message?: string } | null = null;

  if (!useLegacyUserColumns) {
    const v2Res = await supabase
      .from("users")
      .update({
        full_name: nextFullName,
        phone_number: nextPhoneNumber,
        timezone: nextTimezone,
        base_currency: nextDisplayCurrency,
        display_currency: nextDisplayCurrency,
        personal_share_cap_cents: nextCapCents,
        auto_include_in_expenses: nextAutoInclude,
        notification_prefs:
          nextPrefs as unknown as UserProfileEntity["notification_prefs"],
      })
      .eq("id", authUser.id)
      .select(
        "id, full_name, email, phone_number, timezone, base_currency, display_currency, personal_share_cap_cents, auto_include_in_expenses, notification_prefs, created_at",
      )
      .maybeSingle();

    if (v2Res.error && isMissingColumnError(v2Res.error)) {
      useLegacyUserColumns = true;
    } else {
      updatedUser = v2Res.data as SettingsUserRow | null;
      updateErr = v2Res.error;
    }
  }

  if (useLegacyUserColumns) {
    const legacyPrefs = {
      ...nextPrefs,
      timezone: nextTimezone,
      auto_include_in_expenses: nextAutoInclude,
    } as unknown as UserProfileEntity["notification_prefs"];

    const fbRes = await supabase
      .from("users")
      .update({
        full_name: nextFullName,
        phone_number: nextPhoneNumber,
        base_currency: nextDisplayCurrency,
        personal_share_cap_cents: nextCapCents,
        notification_prefs: legacyPrefs,
      })
      .eq("id", authUser.id)
      .select(
        "id, full_name, email, phone_number, base_currency, personal_share_cap_cents, notification_prefs, created_at",
      )
      .maybeSingle();

    updateErr = fbRes.error;
    updatedUser = fbRes.data
      ? ({
          ...fbRes.data,
          timezone: readLegacyTimezone(fbRes.data.notification_prefs),
          display_currency: fbRes.data.base_currency || nextDisplayCurrency,
          auto_include_in_expenses: readLegacyAutoInclude(
            fbRes.data.notification_prefs,
          ),
        } as SettingsUserRow)
      : null;
  }

  if (updateErr || !updatedUser) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      message: updateErr?.message || "Failed to persist user settings.",
    };
  }

  // Sync full_name and avatar_url to Supabase Auth user metadata when supported
  if (avatarChanged || nextFullName !== existingRow.full_name) {
    const authClient = supabase.auth as unknown as {
      updateUser?: (attrs: {
        data: Record<string, unknown>;
      }) => Promise<{ error?: { message?: string } | null } | unknown>;
    };
    if (typeof authClient?.updateUser === "function") {
      try {
        const authUpdateRes = (await authClient.updateUser({
          data: {
            full_name: nextFullName,
            avatar_url: nextAvatarUrl,
          },
        })) as { error?: { message?: string } | null } | undefined;
        if (authUpdateRes?.error) {
          console.warn(
            "[settings/service] Failed to sync user metadata to Supabase Auth:",
            authUpdateRes.error.message,
          );
        }
      } catch (err) {
        console.warn(
          "[settings/service] Unexpected error syncing user metadata to Supabase Auth:",
          err instanceof Error ? err.message : String(err),
        );
      }
    }
  }

  return {
    ok: true,
    profile: {
      id: updatedUser.id,
      fullName: updatedUser.full_name,
      email: updatedUser.email,
      avatarUrl: nextAvatarUrl,
      phoneNumber: updatedUser.phone_number ?? null,
      timezone: updatedUser.timezone || DEFAULT_TIMEZONE,
      displayCurrency:
        updatedUser.display_currency || updatedUser.base_currency || "USD",
      personalShareCapCents:
        updatedUser.personal_share_cap_cents !== null &&
        updatedUser.personal_share_cap_cents !== undefined
          ? Number(updatedUser.personal_share_cap_cents)
          : null,
      autoIncludeInExpenses:
        typeof updatedUser.auto_include_in_expenses === "boolean"
          ? updatedUser.auto_include_in_expenses
          : true,
      notificationPrefs: normalizeNotificationPrefs(
        updatedUser.notification_prefs,
      ),
      createdAt: updatedUser.created_at,
    },
  };
}
