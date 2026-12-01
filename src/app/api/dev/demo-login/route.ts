import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const DEMO_EMAIL = "demo@ledgersplit.test";
const DEMO_PASSWORD = "LedgerSplitDemo!2026";

function resolveRequestOrigin(request: NextRequest): string {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (siteUrl) {
    try {
      return new URL(siteUrl).origin;
    } catch {
      // Fall back to request.nextUrl.origin when NEXT_PUBLIC_SITE_URL is invalid.
    }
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
