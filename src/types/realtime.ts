export const REALTIME_EVENT_TYPE = {
  LEDGER_CHANGE: "ledger_change",
  NOTIFICATION: "notification",
  RECONNECT: "reconnect",
} as const;

export type RealtimeEventType =
  (typeof REALTIME_EVENT_TYPE)[keyof typeof REALTIME_EVENT_TYPE];

export const REALTIME_TABLE = {
  EXPENSES: "expenses",
  SETTLEMENTS: "settlements",
  BILLING_CYCLES: "billing_cycles",
  EXPENSE_ADJUSTMENTS: "expense_adjustments",
  NOTIFICATIONS: "notifications",
} as const;

export type RealtimeTableName =
  (typeof REALTIME_TABLE)[keyof typeof REALTIME_TABLE];

export const REALTIME_OPERATION = {
  INSERT: "INSERT",
  UPDATE: "UPDATE",
  DELETE: "DELETE",
} as const;

export type RealtimeOperation =
  (typeof REALTIME_OPERATION)[keyof typeof REALTIME_OPERATION];

export const REALTIME_PG_CONFIG = {
  CHANNEL_EVENT: "postgres_changes",
  SCHEMA: "public",
  ALL_EVENTS: "*",
  GROUP_ID_COL: "group_id",
  USER_ID_COL: "user_id",
  ID_COL: "id",
  DELETED_AT_COL: "deleted_at",
} as const;

export const SSE_WIRE = {
  RETRY_CONNECTED: "retry: 3000\n: connected\n\n",
  PING: ": ping\n\n",
  ABORT_EVENT: "abort",
  ID_PREFIX: "id: ",
  EVENT_PREFIX: "event: ",
  DATA_PREFIX: "data: ",
  NEWLINE: "\n",
  FRAME_END: "\n\n",
  EMPTY_JSON: "{}",
} as const;
