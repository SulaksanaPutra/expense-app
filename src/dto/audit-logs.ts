import { createTransformer } from "@/lib/transform";
import type { GroupAuditEventType, GroupAuditLog } from "@/types";
import type { ApiResponse, PaginationResponse } from "./common";
import type { UserResource } from "./users";

export interface ListGroupAuditLogsRequest {
  groupId: string;
  filter?: "ALL" | "EXPENSES" | "RULES" | "SETTLEMENTS";
  searchQuery?: string;
}

export interface ListGroupAuditLogsOutput {
  groupId: string;
  entries: GroupAuditLog[];
}

export interface GroupAuditLogResource {
  id: string;
  groupId: string;
  category: "RATIOS" | "GOVERNANCE" | "LEDGER";
  eventType:
    | GroupAuditEventType
    | "EXPENSE_ADDED"
    | "EXPENSE_REVISION"
    | "SETTLEMENT_RECORDED";
  actorId: string | null;
  actor: UserResource | null;
  summary: string;
  details: string[];
  createdAt: string;
}

export const GroupAuditLogResource = createTransformer<
  GroupAuditLog & {
    category: GroupAuditLogResource["category"];
    actor: UserResource | null;
    details: string[];
  },
  GroupAuditLogResource
>("GroupAuditLogResource", {
  id: "id",
  groupId: "group_id",
  category: "category",
  eventType: "event_type",
  actorId: "actor_id",
  actor: "actor",
  summary: "summary",
  details: "details",
  createdAt: "created_at",
});

export type ListGroupAuditLogsResponse = ApiResponse<
  GroupAuditLogResource[],
  { pagination?: PaginationResponse; groupId: string; totalCount?: number }
>;
