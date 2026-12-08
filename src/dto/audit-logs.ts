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

export type ListGroupAuditLogsResponse = ApiResponse<
  GroupAuditLogResource[],
  { groupId: Uuid }
>;
