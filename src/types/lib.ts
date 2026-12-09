export interface ParsedUserAgentDevice {
  deviceLabel: string;
  browser: string;
  os: string;
  deviceType: "desktop" | "mobile";
}

export type DomainErrorDetails = Record<string, unknown>;

export type DomainErrorCode =
  | "SERVICE_NOT_CONFIGURED"
  | "ADMIN_SERVICE_NOT_CONFIGURED"
  | "UNAUTHENTICATED"
  | "RECORD_NOT_FOUND"
  | "DUPLICATE_RECORD"
  | "REFERENCE_CONFLICT"
  | "DOMAIN_CONFLICT"
  | "ACCESS_DENIED"
  | "DATABASE_OPERATION_ERROR"
  | "VALIDATION_ERROR"
  | "RATE_LIMIT_EXCEEDED";

export interface RateLimitExceededDetails extends DomainErrorDetails {
  retryAfterSeconds?: number;
}

export interface HttpErrorMapping {
  status: number;
  code: string;
  message: string;
  headers?: Record<string, string>;
  details?: DomainErrorDetails;
}

export interface HttpErrorEntry {
  status: number;
  code: string;
  message: string;
}

export interface PaginationOptions {
  defaultPageSize?: number;
  maxPageSize?: number;
}

export interface PaginationRange {
  page: number;
  pageSize: number;
  from: number;
  to: number;
}

export interface RateLimitParams {
  key: string;
  limit: number;
  windowSeconds: number;
  nowMs?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  backend: "supabase" | "memory";
}

export interface ConsumeRateLimit {
  allowed: boolean;
  remaining: number;
  retry_after_seconds: number;
}

export type RpcClient = {
  rpc: (
    fn: "consume_rate_limit",
    args: {
      p_bucket_key: string;
      p_limit: number;
      p_window_seconds: number;
    },
  ) => Promise<{
    data: ConsumeRateLimit[] | ConsumeRateLimit | null;
    error: unknown;
  }>;
};

export interface PostgresErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

export interface SupabaseResponseLike<T = unknown> {
  data: T;
  error: PostgresErrorLike | null;
  count?: number | null;
}

export interface SupabaseClientLike {
  from: (...args: never[]) => unknown;
  rpc: (...args: never[]) => unknown;
}

export interface QueryExecutionState {
  expectsData: boolean;
  hasCountOption: boolean;
  isRpc: boolean;
}

export type ExtractSuccessData<R> = [Extract<R, { error: null }>] extends [
  never,
]
  ? R extends { data: infer D }
    ? D
    : R
  : Extract<R, { error: null }> extends { data: infer D }
    ? D
    : R;

export type UnwrapSupabaseData<R, HasCount extends boolean = false> = [
  ExtractSuccessData<R>,
] extends [null]
  ? HasCount extends true
    ? { data: null; count: number | null }
    : null
  : HasCount extends true
    ? { data: NonNullable<ExtractSuccessData<R>>; count: number | null }
    : NonNullable<ExtractSuccessData<R>>;

export type WrappedQueryBuilder<
  TBuilder,
  HasCount extends boolean = false,
> = {
  [K in keyof TBuilder]: K extends "then"
    ? TBuilder extends PromiseLike<infer R>
      ? PromiseLike<UnwrapSupabaseData<R, HasCount>>["then"]
      : TBuilder[K]
    : K extends "select"
      ? TBuilder[K] extends (...args: infer A) => infer Ret
        ? <
            Opts extends
              | {
                  count?: "exact" | "planned" | "estimated";
                  head?: boolean;
                }
              | undefined = undefined,
          >(
            columns?: A[0],
            options?: Opts,
          ) => WrappedQueryBuilder<
            Ret,
            Opts extends { count: "exact" | "planned" | "estimated" }
              ? true
              : HasCount
          >
        : TBuilder[K]
      : TBuilder[K] extends (...args: infer A) => infer Ret
        ? Ret extends PromiseLike<unknown>
          ? (...args: A) => WrappedQueryBuilder<Ret, HasCount>
          : TBuilder[K]
        : TBuilder[K];
};

export type WrappedSupabaseClient<TClient extends SupabaseClientLike> = Omit<
  TClient,
  "from" | "rpc"
> & {
  from: <A extends unknown[]>(
    ...args: A
  ) => TClient["from"] extends (...params: A) => infer R
    ? WrappedQueryBuilder<R>
    : ReturnType<TClient["from"]> extends infer R
      ? WrappedQueryBuilder<R>
      : never;
  rpc: <A extends unknown[]>(
    ...args: A
  ) => TClient["rpc"] extends (...params: A) => infer R
    ? WrappedQueryBuilder<R>
    : ReturnType<TClient["rpc"]> extends infer R
      ? WrappedQueryBuilder<R>
      : never;
};

export type FieldTransform<TSource, TValue> =
  | keyof TSource
  | ((source: TSource) => TValue);

export type TransformSpec<TSource, TTarget> = {
  [K in keyof TTarget]: FieldTransform<TSource, TTarget[K]>;
};

export interface StrictTransformer<TSource extends object, TTarget> {
  from(source: TSource): TTarget;
  fromMany(sources: readonly TSource[]): TTarget[];
}
