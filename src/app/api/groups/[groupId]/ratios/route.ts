import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse, ApiResponse } from "@/dto/common";
import type { GroupAuditLogResource } from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { updateGroupSplitRatios } from "@/services/groups";
import type { GroupStatus, SplitMode } from "@/dto/groups";

interface RouteContext {
  params: Promise<{ groupId: string }>;
}

interface UpdateRatiosResource {
  groupId: string;
  groupStatus: GroupStatus;
  defaultSplitMode: SplitMode;
  memberShares: Array<{ userId: string; sharePercentage: number }>;
  auditEntry?: GroupAuditLogResource;
}

const VALID_SPLIT_MODES = new Set<SplitMode>([
  "EQUAL",
  "PERCENTAGE",
  "CUSTOM",
  "SHARES",
  "CUSTOM_RATIOS",
]);

export async function PATCH(request: NextRequest, context: RouteContext) {
  if (!hasSupabaseEnv()) {
    return NextResponse.json(
      {
        error: "Supabase environment is not configured.",
        code: "SERVICE_UNAVAILABLE",
      } satisfies ApiErrorResponse,
      { status: 503 },
    );
  }

  const { groupId } = await context.params;
  if (!groupId || !groupId.trim()) {
    return NextResponse.json(
      {
        error: "Group ID is required.",
        code: "MISSING_GROUP_ID",
      } satisfies ApiErrorResponse,
      { status: 400 },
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

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      {
        error: "Invalid request payload.",
        code: "INVALID_PAYLOAD",
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  const record = body as Record<string, unknown>;
  const rawModeCandidate =
    typeof record.defaultSplitMode === "string"
      ? record.defaultSplitMode
      : typeof record.default_split_mode === "string"
        ? record.default_split_mode
        : "";
  const rawMode = rawModeCandidate.trim();

  if (!VALID_SPLIT_MODES.has(rawMode as SplitMode)) {
    return NextResponse.json(
      {
        error:
          "default_split_mode must be EQUAL, PERCENTAGE, CUSTOM, SHARES, or CUSTOM_RATIOS.",
        code: "INVALID_SPLIT_MODE",
      } satisfies ApiErrorResponse,
      { status: 400 },
    );
  }

  const rawAllocations = Array.isArray(record.allocations)
    ? record.allocations
    : [];
  const allocations = rawAllocations.map((item) => {
    const obj = (item && typeof item === "object" ? item : {}) as Record<
      string,
      unknown
    >;
    const userId =
      typeof obj.userId === "string"
        ? obj.userId
        : typeof obj.user_id === "string"
          ? obj.user_id
          : "";
    const shareRaw =
      obj.sharePercentage !== undefined
        ? obj.sharePercentage
        : obj.share_percentage;
    return {
      userId,
      sharePercentage:
        typeof shareRaw === "number" ? shareRaw : Number(shareRaw),
    };
  });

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

  const result = await updateGroupSplitRatios(
    supabase,
    user.id,
    groupId.trim(),
    {
      defaultSplitMode: rawMode as SplitMode,
      allocations,
    },
  );

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: "UPDATE_RATIOS_FAILED",
      } satisfies ApiErrorResponse,
      { status: result.status },
    );
  }

  const payload: ApiResponse<UpdateRatiosResource> = {
    data: {
      groupId: result.groupId,
      groupStatus: result.groupStatus,
      defaultSplitMode: result.defaultSplitMode,
      memberShares: result.memberShares,
      auditEntry: result.auditEntry,
    },
  };

  return NextResponse.json(payload, { status: 200 });
}
