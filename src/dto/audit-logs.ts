import { createTransformer } from "@/lib/transform";
import type { GroupAuditEventType, GroupAuditLog } from "@/types";
import type { ApiResponse, IsoDateString, Uuid } from "./common";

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
  actorName: string;
  summary: string;
  details: string[];
  createdAt: IsoDateString;
  metadata?: Record<string, unknown>;
}

export type GroupAuditLogSource = GroupAuditLog & {
  category: GroupAuditLogResource["category"];
  actorName: string;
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
  actorName: "actorName",
  summary: "summary",
  details: "details",
  createdAt: "created_at",
});

export const AuditLogResource = GroupAuditLogResource;

export type ListGroupAuditLogsResponse = ApiResponse<
  GroupAuditLogResource[],
  { groupId: Uuid }
>;
