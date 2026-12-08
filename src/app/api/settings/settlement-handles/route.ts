import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type {
  CreateSettlementHandleResponse,
  ListSettlementHandlesResponse,
} from "@/dto/settings";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  createSettlementHandle,
  listSettlementHandles,
} from "@/services/settings";

export async function GET() {
  if (!hasSupabaseEnv()) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const result = await listSettlementHandles(supabase, user.id);
  if (!result.ok) {
    return NextResponse.json<ApiErrorResponse>(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json<ListSettlementHandlesResponse>(
    { data: result.handles },
    { status: 200 },
  );
}

export async function POST(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Supabase environment is not configured." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const result = await createSettlementHandle(supabase, user.id, body);
  if (!result.ok) {
    return NextResponse.json<ApiErrorResponse>(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json<CreateSettlementHandleResponse>(
    {
      data: result.handle,
      meta: { handles: result.handles },
    },
    { status: 201 },
  );
}
