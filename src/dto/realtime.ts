import {
  REALTIME_EVENT_TYPE,
  type RealtimeEventType,
  type RealtimeOperation,
  type RealtimeTableName,
} from "@/types/realtime";

export const REALTIME_SSE_EVENT = REALTIME_EVENT_TYPE;

export interface RealtimeEventOutput {
  id: string;
  event: RealtimeEventType;
  table: RealtimeTableName;
  eventType: RealtimeOperation;
  groupId: string | null;
  userId: string | null;
  recordId: string | null;
  deletedAt: string | null;
  createdAt: string;
}

export interface RealtimeEventResource {
  id: string;
  event: RealtimeEventType;
  table: RealtimeTableName;
  eventType: RealtimeOperation;
  groupId: string | null;
  recordId: string | null;
  deletedAt: string | null;
  createdAt: string;
}

export const RealtimeEventResource = {
  from(src: RealtimeEventOutput): RealtimeEventResource {
    return {
      id: src.id,
      event: src.event,
      table: src.table,
      eventType: src.eventType,
      groupId: src.groupId,
      recordId: src.recordId,
      deletedAt: src.deletedAt,
      createdAt: src.createdAt,
    };
  },
};
