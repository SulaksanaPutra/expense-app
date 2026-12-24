import { randomUUID } from "node:crypto";
import { REALTIME_SSE_EVENT, type RealtimeEventOutput } from "@/dto/realtime";
import { authSession } from "@/lib/auth/session";
import { isE2EMockSupabaseEnabled } from "@/lib/supabase/mock";
import { subscribeMockRealtimeEvents } from "@/lib/supabase/mock-state";
import {
  REALTIME_OPERATION,
  REALTIME_PG_CONFIG,
  REALTIME_TABLE,
  type RealtimeTableName,
} from "@/types/realtime";

const WATCHED_TABLES: readonly RealtimeTableName[] = [
  REALTIME_TABLE.EXPENSES,
  REALTIME_TABLE.SETTLEMENTS,
  REALTIME_TABLE.BILLING_CYCLES,
  REALTIME_TABLE.EXPENSE_ADJUSTMENTS,
  REALTIME_TABLE.NOTIFICATIONS,
];

function extractStringField(
  row: Record<string, unknown> | null | undefined,
  key: string,
): string | null {
  if (!row) return null;
  const val = row[key];
  return typeof val === "string" && val.length > 0 ? val : null;
}

function isAuthorizedEvent(
  event: RealtimeEventOutput,
  userId: string,
  allowedGroupIds: ReadonlySet<string>,
): boolean {
  if (event.table === REALTIME_TABLE.NOTIFICATIONS) {
    return event.userId === userId;
  }
  if (!event.groupId) {
    return false;
  }
  return allowedGroupIds.has(event.groupId);
}

async function subscribeToEvents(
  userId: string,
  allowedGroupIds: ReadonlySet<string>,
  onEvent: (event: RealtimeEventOutput) => void,
): Promise<() => void> {
  if (isE2EMockSupabaseEnabled()) {
    return subscribeMockRealtimeEvents((event) => {
      if (isAuthorizedEvent(event, userId, allowedGroupIds)) {
        onEvent(event);
      }
    });
  }

  const client = await authSession.getClient();
  const rawClient = client as unknown as {
    channel?: (name: string) => {
      on: (
        type: string,
        filter: { event: string; schema: string; table: string },
        cb: (payload: {
          eventType?: string;
          new?: Record<string, unknown>;
          old?: Record<string, unknown>;
        }) => void,
      ) => unknown;
      subscribe: () => unknown;
    };
    removeChannel?: (ch: unknown) => Promise<unknown>;
  };

  if (typeof rawClient.channel !== "function") {
    return () => {};
  }

  const channel = rawClient.channel(randomUUID());

  for (const table of WATCHED_TABLES) {
    channel.on(
      REALTIME_PG_CONFIG.CHANNEL_EVENT,
      {
        event: REALTIME_PG_CONFIG.ALL_EVENTS,
        schema: REALTIME_PG_CONFIG.SCHEMA,
        table,
      },
      (payload) => {
        const nextRow = payload.new ?? null;
        const prevRow = payload.old ?? null;
        const rawOp = String(payload.eventType ?? REALTIME_OPERATION.UPDATE);
        const eventType =
          rawOp === REALTIME_OPERATION.INSERT
            ? REALTIME_OPERATION.INSERT
            : rawOp === REALTIME_OPERATION.DELETE
              ? REALTIME_OPERATION.DELETE
              : REALTIME_OPERATION.UPDATE;
        const streamEvent: RealtimeEventOutput = {
          id: randomUUID(),
          event:
            table === REALTIME_TABLE.NOTIFICATIONS
              ? REALTIME_SSE_EVENT.NOTIFICATION
              : REALTIME_SSE_EVENT.LEDGER_CHANGE,
          table,
          eventType,
          groupId:
            extractStringField(nextRow, REALTIME_PG_CONFIG.GROUP_ID_COL) ??
            extractStringField(prevRow, REALTIME_PG_CONFIG.GROUP_ID_COL),
          userId:
            extractStringField(nextRow, REALTIME_PG_CONFIG.USER_ID_COL) ??
            extractStringField(prevRow, REALTIME_PG_CONFIG.USER_ID_COL),
          recordId:
            extractStringField(nextRow, REALTIME_PG_CONFIG.ID_COL) ??
            extractStringField(prevRow, REALTIME_PG_CONFIG.ID_COL),
          deletedAt: extractStringField(
            nextRow,
            REALTIME_PG_CONFIG.DELETED_AT_COL,
          ),
          createdAt: new Date().toISOString(),
        };

        if (isAuthorizedEvent(streamEvent, userId, allowedGroupIds)) {
          onEvent(streamEvent);
        }
      },
    );
  }

  channel.subscribe();

  return () => {
    if (typeof rawClient.removeChannel === "function") {
      void rawClient.removeChannel(channel);
    }
  };
}

export const realtimeService = {
  subscribeToEvents,
};
