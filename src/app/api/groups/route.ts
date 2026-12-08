import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type { CreateGroupResponse, ListGroupsResponse } from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { withIdempotency } from "@/lib/security/idempotency";
import { createClient } from "@/lib/supabase/server";
import {
  createSplitGroup,
  getSplitGroupsPageData,
  toShellGroupSummary,
  validateCreateGroupPayload,
} from "@/services/groups";

export async function GET(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      {
        error: "Supabase environment is not configured.",
        code: "SERVICE_UNAVAILABLE",
      } satisfies ApiErrorResponse,
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      {
        error: "Authentication required.",
        code: "UNAUTHORIZED",
      } satisfies ApiErrorResponse,
      { status: 401 },
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const cycleSlug =
    searchParams.get("cycleSlug")?.trim() ||
    searchParams.get("cycle")?.trim() ||
    undefined;
  const includeArchivedParam = searchParams.get("includeArchived");
  const includeArchived =
    includeArchivedParam === null
      ? true
      : includeArchivedParam.toLowerCase() !== "false";

  const pageData = await getSplitGroupsPageData(supabase, user.id, cycleSlug);
  if (pageData.loadError) {
    return NextResponse.json(
      {
        error: pageData.loadError,
        code: "GROUPS_LOAD_FAILED",
      } satisfies ApiErrorResponse,
      { status: 500 },
    );
  }

  const payload: ListGroupsResponse = {
    data: pageData.activeGroups,
    meta: {
      archivedGroups: includeArchived ? pageData.archivedGroups : [],
      cycleSlug: pageData.cycleSlug,
      reminderCooldowns: pageData.reminderCooldowns,
    },
  };

  return NextResponse.json(payload, { status: 200 });
}

export async function POST(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      {
        error: "Supabase environment is not configured.",
        code: "SERVICE_UNAVAILABLE",
      } satisfies ApiErrorResponse,
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: "Invalid JSON request body.",
        code: "INVALID_JSON",
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  const validation = validateCreateGroupPayload(body);
  if (!validation.ok) {
    return NextResponse.json(
      {
        error: validation.message,
        code: "VALIDATION_ERROR",
        details: validation.errors,
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      {
        error: "Authentication required.",
        code: "UNAUTHORIZED",
      } satisfies ApiErrorResponse,
      { status: 401 },
    );
  }

  const metaName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : null;

  return withIdempotency(request, user.id, "POST:/api/groups", async () => {
    const result = await createSplitGroup(
      supabase,
      {
        id: user.id,
        email: user.email,
        fullName: metaName,
      },
      validation.data,
    );

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.message,
          code: "CREATE_GROUP_FAILED",
        } satisfies ApiErrorResponse,
        { status: result.status },
      );
    }

    const payload: CreateGroupResponse = {
      data: result.group,
      meta: {
        shellGroup: toShellGroupSummary(result.group),
      },
    };

    return NextResponse.json(payload, { status: 201 });
  });
}
