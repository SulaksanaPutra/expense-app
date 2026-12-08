import { createTransformer } from "@/lib/transform";
import type { ApiResponse } from "./common";

export interface SendMagicLinkRequest {
  email: string;
  redirectTo?: string;
}

export interface GoogleOAuthRequest {
  redirectTo?: string;
}

export interface AuthCallbackRequest {
  code?: string | null;
  oauthError?: string | null;
  next?: string | null;
  origin: string;
}

export interface SignOutRequest {
  redirectTo?: string | null;
  origin: string;
}

export interface SendMagicLinkOutput {
  sent: boolean;
}

export interface GoogleOAuthOutput {
  url: string;
}

export interface AuthCallbackOutput {
  redirectUrl: string;
  userId?: string;
  userProfile?: {
    id: string;
    email: string;
    fullName: string;
  };
}

export interface SignOutOutput {
  redirectUrl: string;
  clearSupabaseCookies: boolean;
}

export interface AuthRedirectResource {
  url: string;
}

export const AuthRedirectResource = createTransformer<
  GoogleOAuthOutput,
  AuthRedirectResource
>("AuthRedirectResource", {
  url: "url",
});

export interface MagicLinkSentResource {
  sent: boolean;
}

export const MagicLinkSentResource = createTransformer<
  SendMagicLinkOutput,
  MagicLinkSentResource
>("MagicLinkSentResource", {
  sent: "sent",
});

export interface AuthCallbackResource {
  redirectUrl: string;
}

export const AuthCallbackResource = createTransformer<
  { redirectUrl: string },
  AuthCallbackResource
>("AuthCallbackResource", {
  redirectUrl: "redirectUrl",
});

export interface SignOutResource {
  redirectUrl: string;
  clearSupabaseCookies: boolean;
}

export const SignOutResource = createTransformer<
  SignOutOutput,
  SignOutResource
>("SignOutResource", {
  redirectUrl: "redirectUrl",
  clearSupabaseCookies: "clearSupabaseCookies",
});

export type SendMagicLinkResponse = ApiResponse<MagicLinkSentResource>;

export type GoogleOAuthResponse = ApiResponse<AuthRedirectResource>;
