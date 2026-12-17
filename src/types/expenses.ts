export const SPLIT_METHOD = {
  EQUAL: "EQUAL",
  PERCENTAGE: "PERCENTAGE",
  EXACT: "EXACT",
  SHARES: "SHARES",
} as const;

export type SplitMethod = (typeof SPLIT_METHOD)[keyof typeof SPLIT_METHOD];

export const EXPENSE_CATEGORY = {
  GROCERIES: "Groceries",
  HOUSING_UTILITIES: "Housing & Utilities",
  DINING_SOCIAL: "Dining & Social",
  TRAVEL_FUEL: "Travel & Fuel",
  SUPPLIES_MISC: "Supplies & Misc",
  ENTERTAINMENT: "Entertainment",
  GENERAL: "General",
} as const;

export type ExpenseCategory =
  (typeof EXPENSE_CATEGORY)[keyof typeof EXPENSE_CATEGORY];

export const EXPENSE_OWNERSHIP_FILTER = {
  ALL: "all",
  PAID_BY_ME: "paid-by-me",
  SPLIT_WITH_ME: "split-with-me",
} as const;

export type ExpenseOwnershipFilter =
  (typeof EXPENSE_OWNERSHIP_FILTER)[keyof typeof EXPENSE_OWNERSHIP_FILTER];

export const EXPENSE_STATUS_FILTER = {
  ALL: "all",
  SETTLED: "settled",
  PENDING: "pending",
} as const;

export type ExpenseStatusFilter =
  (typeof EXPENSE_STATUS_FILTER)[keyof typeof EXPENSE_STATUS_FILTER];

export const EXPENSE_SORT_BY = {
  DATE_DESC: "date-desc",
  DATE_ASC: "date-asc",
  AMOUNT_DESC: "amount-desc",
  AMOUNT_ASC: "amount-asc",
  SHARE_DESC: "share-desc",
} as const;

export type ExpenseSortBy =
  (typeof EXPENSE_SORT_BY)[keyof typeof EXPENSE_SORT_BY];

export const EXPENSE_DEFAULTS = {
  FALLBACK_GROUP_NAME: "Group",
} as const;

export const EXPENSE_TABLE = {
  EXPENSES: "expenses",
} as const;

export const RECEIPT_CONSTANTS = {
  BUCKET: "receipts",
  URL_SCHEME: "receipts://",
  DEFAULT_MIME_TYPE: "application/octet-stream",
  FALLBACK_FILE_NAME: "receipt",
  DEFAULT_GROUP_FOLDER: "general",
} as const;

export const RECEIPT_ERROR_CODES = {
  INVALID_RECEIPT_PATH: "INVALID_RECEIPT_PATH",
  FORBIDDEN: "FORBIDDEN",
  EXPENSE_CREATION_RESTRICTED: "EXPENSE_CREATION_RESTRICTED",
  RECEIPT_NOT_FOUND: "RECEIPT_NOT_FOUND",
  INVALID_RECEIPT_FILE: "INVALID_RECEIPT_FILE",
  INVALID_RECEIPT_TYPE: "INVALID_RECEIPT_TYPE",
  RECEIPT_TOO_LARGE: "RECEIPT_TOO_LARGE",
  INVALID_RECEIPT_MAGIC_BYTES: "INVALID_RECEIPT_MAGIC_BYTES",
  RECEIPT_STORAGE_LIST_FAILED: "RECEIPT_STORAGE_LIST_FAILED",
  STORAGE_QUOTA_EXCEEDED: "STORAGE_QUOTA_EXCEEDED",
  RECEIPT_UPLOAD_UNAVAILABLE: "RECEIPT_UPLOAD_UNAVAILABLE",
} as const;

export const RECEIPT_ALLOWED_MIME_TYPES = {
  JPEG: "image/jpeg",
  PNG: "image/png",
  WEBP: "image/webp",
  GIF: "image/gif",
  HEIC: "image/heic",
  HEIF: "image/heif",
  PDF: "application/pdf",
} as const;

export const RECEIPT_ALLOWED_EXTENSIONS = {
  JPG: "jpg",
  JPEG: "jpeg",
  PNG: "png",
  WEBP: "webp",
  GIF: "gif",
  HEIC: "heic",
  HEIF: "heif",
  PDF: "pdf",
} as const;

export const RECEIPT_HEIF_BRANDS = {
  HEIC: "heic",
  HEIX: "heix",
  HEIF: "heif",
  HEVC: "hevc",
  HEVX: "hevx",
  HEIM: "heim",
  HEIS: "heis",
  HEVM: "hevm",
  HEVS: "hevs",
  MIF1: "mif1",
  MSF1: "msf1",
} as const;

export const TRANSACTION_RPC_NAME = {
  CREATE_EXPENSE_ATOMIC: "create_expense_atomic",
  UPDATE_EXPENSE_ATOMIC: "update_expense_atomic",
  DELETE_EXPENSE_ATOMIC: "delete_expense_atomic",
  CREATE_EXPENSE_ADJUSTMENT_ATOMIC: "create_expense_adjustment_atomic",
  CREATE_SETTLEMENT_ATOMIC: "create_settlement_atomic",
  CONFIRM_SETTLEMENT_ATOMIC: "confirm_settlement_atomic",
  DELETE_SETTLEMENT_ATOMIC: "delete_settlement_atomic",
  CLOSE_BILLING_CYCLE_ATOMIC: "close_billing_cycle_atomic",
  CREATE_GROUP_WITH_ADMIN: "create_group_with_admin",
  SET_DEFAULT_SETTLEMENT_HANDLE: "set_default_settlement_handle",
  ACCEPT_GROUP_INVITE_ATOMIC: "accept_group_invite_atomic",
  UPDATE_GROUP_SETTINGS_ATOMIC: "update_group_settings_atomic",
  PROCESS_REPORT_OUTBOX_BATCH_ATOMIC: "process_report_outbox_batch_atomic",
  CREATE_SETTLEMENT_HANDLE_ATOMIC: "create_settlement_handle_atomic",
  UPDATE_SETTLEMENT_HANDLE_ATOMIC: "update_settlement_handle_atomic",
  CLAIM_REPORT_OUTBOX_BATCH: "claim_report_outbox_batch",
  DELETE_ACCOUNT_ATOMIC: "delete_account_atomic",
  RUN_EXPENSE_REPORT_QUERY: "run_expense_report_query",
  VERIFY_RECEIPT_UPLOAD_ACCESS: "verify_receipt_upload_access",
  GET_GROUP_INVITE_CONTEXT_BY_SLUG: "get_group_invite_context_by_slug",
  CREATE_GROUP_INVITE_ATOMIC: "create_group_invite_atomic",
  CREATE_REMINDER_ATOMIC: "create_reminder_atomic",
  CREATE_REMINDERS_BATCH_ATOMIC: "create_reminders_batch_atomic",
} as const;

export const TRANSACTION_ERROR_CODES = {
  RPC_TRANSACTION_FAILED: "RPC_TRANSACTION_FAILED",
} as const;

export interface Expense {
  id: string;
  group_id: string;
  created_by: string;
  paid_by: string;
  description: string;
  category: string;
  expense_date: string;
  amount_cents: number;
  currency: string;
  split_method: SplitMethod;
  split_breakdown: Array<{
    user_id: string;
    share_cents: number;
    percentage?: number;
    shares?: number;
  }>;
  receipt_url: string | null;
  is_locked: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ExpenseInsert = Omit<
  Expense,
  | "id"
  | "expense_date"
  | "receipt_url"
  | "is_locked"
  | "deleted_at"
  | "created_at"
  | "updated_at"
> &
  Partial<
    Pick<
      Expense,
      | "id"
      | "expense_date"
      | "receipt_url"
      | "is_locked"
      | "deleted_at"
      | "created_at"
      | "updated_at"
    >
  >;

export type ExpenseUpdate = Partial<Expense>;
