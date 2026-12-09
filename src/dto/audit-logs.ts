import { createTransformer } from "@/lib/transform";
import type { GroupAuditEventType, GroupAuditLog } from "@/types";
import type {
  ApiResponse,
  IsoDateString,
  PaginationMeta,
  Uuid,
} from "./common";
import type { UserResource } from "./users";

export interface ListGroupAuditLogsRequest {
  groupId: Uuid;
  filter?: "ALL" | "EXPENSES" | "RULES" | "SETTLEMENTS";
  searchQuery?: string;
}

export interface ListGroupAuditLogsOutput {
  groupId: Uuid;
  entries: GroupAuditLog[];
}

export interface GroupAuditLogResource {
  id: Uuid;
  groupId: Uuid;
  category: "RATIOS" | "GOVERNANCE" | "LEDGER";
  eventType:
    | GroupAuditEventType
    | "EXPENSE_ADDED"
    | "EXPENSE_REVISION"
    | "SETTLEMENT_RECORDED";
  actorId: Uuid | null;
  actor: UserResource | null;
  summary: string;
  details: string[];
  createdAt: IsoDateString;
}

export type GroupAuditLogSource = GroupAuditLog & {
  category: GroupAuditLogResource["category"];
  actor: UserResource | null;
  details: string[];
};

export const GroupAuditLogResource = createTransformer<
  GroupAuditLogSource,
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
  { pagination?: PaginationMeta; groupId: Uuid; totalCount?: number }
>;
