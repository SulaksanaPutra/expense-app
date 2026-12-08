import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";
import type {
  Database,
  SettlementHandleProvider,
} from "@/types/database";

export type { SettlementHandleProvider };

/**
 * Settings 6-Tier Domain DTOs
 * Pure type-only module — zero runtime code.
 */

export type SessionRevocationScope = "others" | "local";

export type DeviceType = "desktop" | "mobile";

export type SettingsExportFormat = "csv" | "json";

// ---------------------------------------------------------------------------
// Tier 1: API Request (Client -> BFF)
// ---------------------------------------------------------------------------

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

export type UpdateSettlementHandleRequest =
  Partial<CreateSettlementHandleRequest>;

export interface DeleteSettlementHandleRequest {
  handleId: Uuid;
}

export interface RevokeSessionsRequest {
  scope?: SessionRevocationScope;
  sessionId?: string;
}

export interface DeletePasskeyRequest {
  passkeyId: string;
}

export interface ExportSettingsLedgerRequest {
  format?: SettingsExportFormat;
}

export interface DeleteAccountRequest {
  confirm?: boolean;
}

// ---------------------------------------------------------------------------
// Tier 2: Service Input (BFF -> Services)
// ---------------------------------------------------------------------------

export interface GetSettingsInput {
  actorUserId: Uuid;
  email?: string | null;
  fullName?: string | null;
  avatarUrl?: string | null;
}

export interface UpdateSettingsInput extends UpdateSettingsRequest {
  actorUserId: Uuid;
  email?: string | null;
  fallbackFullName?: string | null;
  fallbackAvatarUrl?: string | null;
}

export interface ListSettlementHandlesInput {
  actorUserId: Uuid;
}

export interface CreateSettlementHandleInput
  extends CreateSettlementHandleRequest {
  actorUserId: Uuid;
}

export interface UpdateSettlementHandleInput
  extends UpdateSettlementHandleRequest {
  actorUserId: Uuid;
  handleId: Uuid;
}

export interface DeleteSettlementHandleInput {
  actorUserId: Uuid;
  handleId: Uuid;
}

export interface GetSecuritySessionsInput {
  actorUserId: Uuid;
  userAgent?: string | null;
  ipAddress?: string | null;
  location?: string | null;
  currentSessionId?: string | null;
}

export interface RevokeSessionsInput {
  actorUserId: Uuid;
  scope: SessionRevocationScope;
  currentSessionId?: string | null;
}

export interface ListPasskeysInput {
  actorUserId: Uuid;
}

export interface DeletePasskeyInput {
  actorUserId: Uuid;
  passkeyId: string;
}

export interface ExportSettingsLedgerInput extends ExportSettingsLedgerRequest {
  actorUserId: Uuid;
}

export interface DeleteAccountInput {
  actorUserId: Uuid;
}

// ---------------------------------------------------------------------------
// Tier 3: DB Entities (Services only — 1:1 Supabase rows)
// ---------------------------------------------------------------------------

export type UserProfileEntity = Database["public"]["Tables"]["users"]["Row"];
export type UserProfile = UserProfileEntity;
export type UserProfileUpdate = Database["public"]["Tables"]["users"]["Update"];

export type SettlementHandleEntity =
  Database["public"]["Tables"]["settlement_handles"]["Row"];
export type SettlementHandle = SettlementHandleEntity;
export type SettlementHandleInsert =
  Database["public"]["Tables"]["settlement_handles"]["Insert"];
export type SettlementHandleUpdate =
  Database["public"]["Tables"]["settlement_handles"]["Update"];

// ---------------------------------------------------------------------------
// Tier 5: API Resources (BFF -> Client UI)
// ---------------------------------------------------------------------------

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
  deviceType: DeviceType;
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

export interface SettingsExportResource {
  csv: string;
  json: string;
}

// ---------------------------------------------------------------------------
// Tier 4: Service Output (Services -> SSR / BFF)
// ---------------------------------------------------------------------------

export type GetSettingsOutput = SettingsResource;

export interface UpdateSettingsOutput {
  profile: UserProfileResource;
}

export interface ListSettlementHandlesOutput {
  handles: SettlementHandleResource[];
}

export interface MutateSettlementHandleOutput {
  handle: SettlementHandleResource;
  handles: SettlementHandleResource[];
}

export interface DeleteSettlementHandleOutput {
  deletedHandleId: Uuid;
  handles: SettlementHandleResource[];
}

export type GetSecuritySessionsOutput = SecuritySessionsResource;

export interface RevokeSessionsOutput {
  scope: SessionRevocationScope;
  signedOutLocal: boolean;
  sessions: ActiveDeviceSessionResource[];
}

export interface ListPasskeysOutput {
  passkeys: EnrolledPasskeyResource[];
  managedBy: "supabase_auth";
}

export interface DeletePasskeyOutput {
  removedPasskeyId: string;
  passkeys: EnrolledPasskeyResource[];
  managedBy: "supabase_auth";
}

export type ExportSettingsLedgerOutput = SettingsExportResource;

export interface DeleteAccountOutput {
  deletedUserId: Uuid;
}

// ---------------------------------------------------------------------------
// Tier 6: API Response (BFF -> Client UI)
// ---------------------------------------------------------------------------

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

export type DeleteSettlementHandleResponse =
  ApiResponse<DeleteSettlementHandleOutput>;

export type GetSecuritySessionsResponse =
  ApiResponse<SecuritySessionsResource>;

export type RevokeSessionsResponse = ApiResponse<RevokeSessionsOutput>;

export type ListPasskeysResponse = ApiResponse<
  EnrolledPasskeyResource[],
  { managedBy: "supabase_auth" }
>;

export type DeletePasskeyResponse = ApiResponse<DeletePasskeyOutput>;

export type ExportSettingsLedgerResponse = ApiResponse<SettingsExportResource>;

export type DeleteAccountResponse = ApiResponse<DeleteAccountOutput>;
