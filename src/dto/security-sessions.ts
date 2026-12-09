import { createTransformer } from "@/lib/transform";
import type { ApiResponse, IsoDateString } from "./common";

export interface RevokeSessionsRequest {
  scope?: "others" | "local";
  sessionId?: string;
}

export interface SsoProviderStatusOutput {
  googleConnected: boolean;
  email: string;
  providerLabel: string;
  statusLabel: string;
  twoFactorEnforced: boolean;
}

interface EnrolledPasskeyOutput {
  id: string;
  credentialId: string;
  name: string;
  createdAt: IsoDateString;
  lastUsedAt: IsoDateString | null;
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
  createdAt: IsoDateString;
  lastActiveAt: IsoDateString;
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
}

export interface SsoProviderStatusResource {
  googleConnected: boolean;
  email: string;
  providerLabel: string;
  statusLabel: string;
  twoFactorEnforced: boolean;
}

const SsoProviderStatusResource = createTransformer<
  SsoProviderStatusOutput,
  SsoProviderStatusResource
>("SsoProviderStatusResource", {
  googleConnected: "googleConnected",
  email: "email",
  providerLabel: "providerLabel",
  statusLabel: "statusLabel",
  twoFactorEnforced: "twoFactorEnforced",
});

export interface SecuritySessionPasskeyResource {
  id: string;
  credentialId: string;
  name: string;
  createdAt: IsoDateString;
  lastUsedAt: IsoDateString | null;
  provider: "supabase";
}

const SecuritySessionPasskeyResource = createTransformer<
  EnrolledPasskeyOutput,
  SecuritySessionPasskeyResource
>("SecuritySessionPasskeyResource", {
  id: "id",
  credentialId: "credentialId",
  name: "name",
  createdAt: "createdAt",
  lastUsedAt: "lastUsedAt",
  provider: "provider",
});

export interface SecuritySessionDeviceResource {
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

const SecuritySessionDeviceResource = createTransformer<
  ActiveDeviceSessionOutput,
  SecuritySessionDeviceResource
>("SecuritySessionDeviceResource", {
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
  passkeys: SecuritySessionPasskeyResource[];
  sessions: SecuritySessionDeviceResource[];
}

export const SecuritySessionsResource = createTransformer<
  GetSecuritySessionsOutput,
  SecuritySessionsResource
>("SecuritySessionsResource", {
  sso: (src) => SsoProviderStatusResource.from(src.sso),
  passkeys: (src) => SecuritySessionPasskeyResource.fromMany(src.passkeys),
  sessions: (src) => SecuritySessionDeviceResource.fromMany(src.sessions),
});

export interface RevokeSessionsResource {
  scope: "others" | "local";
  signedOutLocal: boolean;
  sessions: SecuritySessionDeviceResource[];
}

export const RevokeSessionsResource = createTransformer<
  RevokeSessionsOutput,
  RevokeSessionsResource
>("RevokeSessionsResource", {
  scope: "scope",
  signedOutLocal: "signedOutLocal",
  sessions: (src) => SecuritySessionDeviceResource.fromMany(src.sessions),
});

export type GetSecuritySessionsResponse =
  ApiResponse<SecuritySessionsResource>;

export type RevokeSessionsResponse = ApiResponse<RevokeSessionsResource>;
