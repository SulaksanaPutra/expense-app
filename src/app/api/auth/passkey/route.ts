import { errorResponse } from "@/lib/api/envelope";

const PASSKEY_UNSUPPORTED_MESSAGE =
  "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.";

function passkeyUnsupportedResponse() {
  return errorResponse(PASSKEY_UNSUPPORTED_MESSAGE, 501, {
    code: "PASSKEY_UNSUPPORTED",
  });
}

export async function GET() {
  return passkeyUnsupportedResponse();
}

export async function POST() {
  return passkeyUnsupportedResponse();
}

export async function PUT() {
  return passkeyUnsupportedResponse();
}

export async function DELETE() {
  return passkeyUnsupportedResponse();
}
