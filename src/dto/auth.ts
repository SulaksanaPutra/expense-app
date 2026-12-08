import type { ApiResponse } from "./common";

export interface SendMagicLinkRequest {
  email: string;
  redirectTo?: string;
}

export interface GoogleOAuthRequest {
  redirectTo?: string;
}

export interface AuthRedirectResource {
  url: string;
}

export interface MagicLinkSentResource {
  sent: boolean;
}

export type SendMagicLinkResponse = ApiResponse<MagicLinkSentResource>;

export type GoogleOAuthResponse = ApiResponse<AuthRedirectResource>;
