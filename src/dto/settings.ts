import type {
  Expense,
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

export interface SettingsNotificationPrefsResource {
  newExpenseAdded: boolean;
  settlementRecorded: boolean;
  cycleCloseReminder: boolean;
  monthlySummaryDigest: boolean;
}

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

export interface SsoProviderStatusResource {
  googleConnected: boolean;
  email: string;
  providerLabel: string;
  statusLabel: string;
  twoFactorEnforced: boolean;
}

export interface EnrolledPasskeyResource {
  id: string;
  credentialId: string;
  name: string;
  createdAt: IsoDateString;
  lastUsedAt: IsoDateString | null;
  provider: "supabase";
}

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

export interface SecuritySessionsResource {
  sso: SsoProviderStatusResource;
  passkeys: EnrolledPasskeyResource[];
  sessions: ActiveDeviceSessionResource[];
}

export interface SettingsResource {
  profile: UserProfileResource;
  groupCount: number;
  settlementHandles: SettlementHandleResource[];
}

export interface RevokeSessionsResource {
  scope: "others" | "local";
  signedOutLocal: boolean;
  sessions: ActiveDeviceSessionResource[];
}

export interface DeletePasskeyResource {
  removedPasskeyId: string;
  passkeys: EnrolledPasskeyResource[];
  managedBy: "supabase_auth";
}

export interface SettingsReportResource {
  expenses: ExpenseResource[];
}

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
