import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const DEMO_EMAIL = "demo@ledgersplit.test";
const DEMO_PASSWORD = "LedgerSplitDemo!2026";

function resolveRequestOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = forwardedHost || request.headers.get("host");
  if (host) {
    const forwardedProto = request.headers.get("x-forwarded-proto");
    const proto =
      forwardedProto ||
      (request.nextUrl.protocol ? request.nextUrl.protocol.replace(/:$/, "") : "http");
    return `${proto}://${host}`;
  }
  return request.nextUrl.origin;
}

export async function GET(request: NextRequest) {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.LEDGERSPLIT_DEMO_MODE !== "true"
  ) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
  });

  if (error) {
    return NextResponse.json(
      {
        error:
          "Failed to sign in to demo account. Ensure `npm run seed:demo` has been run.",
      },
      { status: 500 },
    );
  }

  return NextResponse.redirect(
    new URL("/dashboard", resolveRequestOrigin(request)),
    {
      status: 307,
    },
  );
}
