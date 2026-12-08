import type {
  GoogleOAuthRequest,
  GoogleOAuthResponse,
  SendMagicLinkRequest,
  SendMagicLinkResponse,
} from "@/dto/auth";
import type { ActionResult } from "@/dto/common";
import {
  type AuthCallbackOutput,
  type AuthCallbackRequest,
  type SignOutOutput,
  type SignOutRequest,
  handleAuthCallback,
  handlePasskeyProxy,
  initiateGoogleOAuth,
  sendMagicLink,
  signOutUser,
} from "@/services/auth.service";

export async function sendMagicLinkController(
  request: SendMagicLinkRequest,
  origin: string,
): Promise<ActionResult<SendMagicLinkResponse>> {
  const result = await sendMagicLink(request, origin);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        sent: result.data.sent,
      },
    },
  };
}

export async function initiateGoogleOAuthController(
  request: GoogleOAuthRequest,
  origin: string,
): Promise<ActionResult<GoogleOAuthResponse>> {
  const result = await initiateGoogleOAuth(request, origin);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        url: result.data.url,
      },
    },
  };
}

export async function handleAuthCallbackController(
  request: AuthCallbackRequest,
): Promise<ActionResult<AuthCallbackOutput>> {
  return handleAuthCallback(request);
}

export async function signOutUserController(
  request: SignOutRequest,
): Promise<ActionResult<SignOutOutput>> {
  return signOutUser(request);
}

export async function handlePasskeyProxyController(): Promise<
  ActionResult<never>
> {
  return handlePasskeyProxy();
}
