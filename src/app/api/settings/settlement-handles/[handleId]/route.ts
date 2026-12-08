import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type {
  DeleteSettlementHandleResponse,
  UpdateSettlementHandleResponse,
} from "@/dto/settings";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import {
  deleteSettlementHandle,
  updateSettlementHandle,
} from "@/services/settings";

interface RouteContext {
  params: Promise<{ handleId: string }>;
}

export async function PATCH(request: NextRequest, context: RouteContext) {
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

  const { handleId } = await context.params;
  const result = await updateSettlementHandle(supabase, user.id, handleId, body);
  if (!result.ok) {
    return NextResponse.json<ApiErrorResponse>(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json<UpdateSettlementHandleResponse>(
    {
      data: result.handle,
      meta: { handles: result.handles },
    },
    { status: 200 },
  );
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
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

  const { handleId } = await context.params;
  const result = await deleteSettlementHandle(supabase, user.id, handleId);
  if (!result.ok) {
    return NextResponse.json<ApiErrorResponse>(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return NextResponse.json<DeleteSettlementHandleResponse>(
    {
      data: {
        deletedHandleId: result.deletedId,
        handles: result.handles,
      },
    },
    { status: 200 },
  );
}
