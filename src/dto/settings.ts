import { createTransformer } from "@/lib/transform";
import type {
  Expense,
  NotificationPrefs,
  SettlementHandle,
  SettlementHandleProvider,
  User,
} from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";
import type { ExpenseResource } from "./expenses";

export interface GetSettingsRequest {
  includeHandles?: boolean;
}

export interface UpdateSettingsRequest {
  fullName?: string;
  phoneNumber?: string | null;
  avatarUrl?: string | null;
  timezone?: string;
  displayCurrency?: CurrencyCode;
  personalShareCapCents?: number | null;
  autoIncludeInExpenses?: boolean;
  notificationPrefs?: Partial<SettingsNotificationPrefsResource>;
}

export interface CreateSettlementHandleRequest {
  provider: SettlementHandleProvider;
  handle: string;
  displayNote?: string | null;
  isDefault?: boolean;
}

export interface UpdateSettlementHandleRequest {
  handleId: Uuid;
  provider?: SettlementHandleProvider;
  handle?: string;
  displayNote?: string | null;
  isDefault?: boolean;
}

export interface DeleteSettlementHandleRequest {
  handleId: Uuid;
}

export interface RevokeSessionsRequest {
  scope?: "others" | "local";
  sessionId?: string;
}

export interface DeletePasskeyRequest {
  passkeyId: string;
}

export interface SettingsReportRequest {
  groupId?: Uuid;
}

export interface GetSettingsOutput {
  user: User;
  groupCount: number;
  handles: SettlementHandle[];
}

export interface UpdateSettingsOutput {
  user: User;
}

export interface ListSettlementHandlesOutput {
  handles: SettlementHandle[];
}

export interface MutateSettlementHandleOutput {
  handle: SettlementHandle;
  handles: SettlementHandle[];
}

export interface DeleteSettlementHandleOutput {
  deletedHandleId: Uuid;
  handles: SettlementHandle[];
}

export interface SettingsReportOutput {
  expenses: Expense[];
  totalCount: number;
  truncated: boolean;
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

export interface SettingsNotificationPrefsResource {
  newExpenseAdded: boolean;
  settlementRecorded: boolean;
  cycleCloseReminder: boolean;
  monthlySummaryDigest: boolean;
}

export const SettingsNotificationPrefsResource = createTransformer<
  NotificationPrefs,
  SettingsNotificationPrefsResource
>("SettingsNotificationPrefsResource", {
  newExpenseAdded: (src) =>
    Boolean(src.new_expense_added ?? src.new_expense ?? true),
  settlementRecorded: (src) =>
    Boolean(src.settlement_recorded ?? src.settlement_confirmation ?? true),
  cycleCloseReminder: (src) =>
    Boolean(src.cycle_close_reminder ?? src.auto_settlement_reminders ?? true),
  monthlySummaryDigest: (src) =>
    Boolean(src.monthly_summary_digest ?? src.monthly_recap ?? false),
});

export interface UserProfileResource {
  id: Uuid;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  phoneNumber: string | null;
  timezone: string;
  displayCurrency: CurrencyCode;
  personalShareCapCents: number | null;
  autoIncludeInExpenses: boolean;
  notificationPrefs: SettingsNotificationPrefsResource;
  createdAt: IsoDateString;
}

export const UserProfileResource = createTransformer<
  User & { avatarUrl?: string | null },
  UserProfileResource
>("UserProfileResource", {
  id: "id",
  fullName: "full_name",
  email: "email",
  avatarUrl: (src) => src.avatarUrl ?? null,
  phoneNumber: "phone_number",
  timezone: "timezone",
  displayCurrency: (src) => src.display_currency || src.base_currency,
  personalShareCapCents: "personal_share_cap_cents",
  autoIncludeInExpenses: "auto_include_in_expenses",
  notificationPrefs: (src) =>
    SettingsNotificationPrefsResource.from(src.notification_prefs),
  createdAt: "created_at",
});

export interface SettlementHandleResource {
  id: Uuid;
  userId: Uuid;
  provider: SettlementHandleProvider;
  handle: string;
  displayNote: string | null;
  isDefault: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export const SettlementHandleResource = createTransformer<
  SettlementHandle,
  SettlementHandleResource
>("SettlementHandleResource", {
  id: "id",
  userId: "user_id",
  provider: "provider",
  handle: "handle",
  displayNote: "display_note",
  isDefault: (src) => Boolean(src.is_default),
  createdAt: "created_at",
  updatedAt: "updated_at",
});

export interface SsoProviderStatusResource {
  googleConnected: boolean;
  email: string;
  providerLabel: string;
  statusLabel: string;
  twoFactorEnforced: boolean;
}

export const SsoProviderStatusResource = createTransformer<
  SsoProviderStatusResource,
  SsoProviderStatusResource
>("SsoProviderStatusResource", {
  googleConnected: "googleConnected",
  email: "email",
  providerLabel: "providerLabel",
  statusLabel: "statusLabel",
  twoFactorEnforced: "twoFactorEnforced",
});

export interface EnrolledPasskeyResource {
  id: string;
  credentialId: string;
  name: string;
  createdAt: IsoDateString;
  lastUsedAt: IsoDateString | null;
  provider: "supabase";
}

export const EnrolledPasskeyResource = createTransformer<
  EnrolledPasskeyResource,
  EnrolledPasskeyResource
>("EnrolledPasskeyResource", {
  id: "id",
  credentialId: "credentialId",
  name: "name",
  createdAt: "createdAt",
  lastUsedAt: "lastUsedAt",
  provider: "provider",
});

export interface ActiveDeviceSessionResource {
  id: string;
  deviceLabel: string;
  browser: string;
  os: string;
  deviceType: "desktop" | "mobile";
  location: string;
  ipAddress: string;
  createdAt: IsoDateString;
  lastActiveAt: IsoDateString;
  isCurrent: boolean;
}

export const ActiveDeviceSessionResource = createTransformer<
  ActiveDeviceSessionResource,
  ActiveDeviceSessionResource
>("ActiveDeviceSessionResource", {
  id: "id",
  deviceLabel: "deviceLabel",
  browser: "browser",
  os: "os",
  deviceType: "deviceType",
  location: "location",
  ipAddress: "ipAddress",
  createdAt: "createdAt",
  lastActiveAt: "lastActiveAt",
  isCurrent: "isCurrent",
});

export interface SecuritySessionsResource {
  sso: SsoProviderStatusResource;
  passkeys: EnrolledPasskeyResource[];
  sessions: ActiveDeviceSessionResource[];
}

export const SecuritySessionsResource = createTransformer<
  SecuritySessionsResource,
  SecuritySessionsResource
>("SecuritySessionsResource", {
  sso: (src) => SsoProviderStatusResource.from(src.sso),
  passkeys: (src) => EnrolledPasskeyResource.fromMany(src.passkeys),
  sessions: (src) => ActiveDeviceSessionResource.fromMany(src.sessions),
});

export interface SettingsResource {
  profile: UserProfileResource;
  groupCount: number;
  settlementHandles: SettlementHandleResource[];
}

export const SettingsResource = createTransformer<
  {
    user: User & { avatarUrl?: string | null };
    groupCount: number;
    handles: SettlementHandle[];
  },
  SettingsResource
>("SettingsResource", {
  profile: (src) => UserProfileResource.from(src.user),
  groupCount: "groupCount",
  settlementHandles: (src) => SettlementHandleResource.fromMany(src.handles),
});

export interface RevokeSessionsResource {
  scope: "others" | "local";
  signedOutLocal: boolean;
  sessions: ActiveDeviceSessionResource[];
}

export const RevokeSessionsResource = createTransformer<
  RevokeSessionsResource,
  RevokeSessionsResource
>("RevokeSessionsResource", {
  scope: "scope",
  signedOutLocal: "signedOutLocal",
  sessions: (src) => ActiveDeviceSessionResource.fromMany(src.sessions),
});

export interface DeletePasskeyResource {
  removedPasskeyId: string;
  passkeys: EnrolledPasskeyResource[];
  managedBy: "supabase_auth";
}

export const DeletePasskeyResource = createTransformer<
  DeletePasskeyResource,
  DeletePasskeyResource
>("DeletePasskeyResource", {
  removedPasskeyId: "removedPasskeyId",
  passkeys: (src) => EnrolledPasskeyResource.fromMany(src.passkeys),
  managedBy: "managedBy",
});

export interface SettingsReportResource {
  expenses: ExpenseResource[];
}

export const SettingsReportResource = createTransformer<
  { expenses: ExpenseResource[] },
  SettingsReportResource
>("SettingsReportResource", {
  expenses: "expenses",
});

export interface SettingsReportMeta {
  truncated: boolean;
  totalCount: number;
  limit: number;
}

export type GetSettingsResponse = ApiResponse<SettingsResource>;

export type UpdateSettingsResponse = ApiResponse<UserProfileResource>;

export type ListSettlementHandlesResponse = ApiResponse<
  SettlementHandleResource[]
>;

export type CreateSettlementHandleResponse = ApiResponse<
  SettlementHandleResource,
  { handles: SettlementHandleResource[] }
>;

export type UpdateSettlementHandleResponse = ApiResponse<
  SettlementHandleResource,
  { handles: SettlementHandleResource[] }
>;

export type DeleteSettlementHandleResponse = ApiResponse<{
  deletedHandleId: Uuid;
  handles: SettlementHandleResource[];
}>;

export type GetSecuritySessionsResponse =
  ApiResponse<SecuritySessionsResource>;

export type RevokeSessionsResponse = ApiResponse<RevokeSessionsResource>;

export type ListPasskeysResponse = ApiResponse<
  EnrolledPasskeyResource[],
  { managedBy: "supabase_auth" }
>;

export type DeletePasskeyResponse = ApiResponse<DeletePasskeyResource>;

export type SettingsReportResponse = ApiResponse<
  SettingsReportResource,
  SettingsReportMeta
>;
