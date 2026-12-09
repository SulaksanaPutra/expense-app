import {
  AccessDeniedError,
  DatabaseOperationError,
  DomainConflictError,
  type DomainError,
  type DomainErrorDetails,
  DuplicateRecordError,
  RecordNotFoundError,
  ReferenceConflictError,
} from "@/lib/errors";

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

interface QueryExecutionState {
  expectsData: boolean;
  hasCountOption: boolean;
  isRpc: boolean;
}

type ExtractSuccessData<R> = [Extract<R, { error: null }>] extends [never]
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

function buildErrorDetails(error: PostgresErrorLike): DomainErrorDetails {
  const details: DomainErrorDetails = {};
  if (error.code) {
    details.code = error.code;
  }
  if (error.details) {
    details.detail = error.details;
  }
  if (error.hint) {
    details.hint = error.hint;
  }
  if (error.message) {
    details.supabaseMessage = error.message;
  }
  return details;
}

export function translatePostgresError(error: PostgresErrorLike): DomainError {
  const details = buildErrorDetails(error);
  const code = error.code ?? undefined;

  switch (code) {
    case "PGRST116":
    case "P0002":
      return new RecordNotFoundError(details);
    case "23505":
      return new DuplicateRecordError(details);
    case "23503":
      return new ReferenceConflictError(details);
    case "P0001":
      return new DomainConflictError(details);
    case "42501":
      return new AccessDeniedError(details);
    default:
      return new DatabaseOperationError(details);
  }
}

function unwrapSupabaseResult(
  result: unknown,
  state: QueryExecutionState,
): unknown {
  if (!result || typeof result !== "object") {
    return result;
  }

  const response = result as SupabaseResponseLike;
  if (response.error) {
    throw translatePostgresError(response.error);
  }

  if (state.expectsData) {
    if (
      response.data === null ||
      response.data === undefined ||
      (Array.isArray(response.data) && response.data.length === 0)
    ) {
      throw new RecordNotFoundError();
    }

    if (state.hasCountOption) {
      return {
        data: response.data,
        count: response.count ?? null,
      };
    }

    return response.data;
  }

  if (state.isRpc) {
    if (Array.isArray(response.data) && response.data.length === 0) {
      throw new RecordNotFoundError();
    }

    if (state.hasCountOption) {
      return {
        data: response.data,
        count: response.count ?? null,
      };
    }

    return response.data;
  }

  if (state.hasCountOption) {
    return {
      data: response.data ?? null,
      count: response.count ?? null,
    };
  }

  return response.data;
}

function wrapQueryBuilder<T extends object>(
  builder: T,
  state: QueryExecutionState,
): T {
  return new Proxy(builder, {
    get(target, prop): unknown {
      if (prop === "then") {
        return (
          onFulfilled?: (value: unknown) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) =>
          Promise.resolve(target)
            .then((res) => unwrapSupabaseResult(res, state))
            .then(onFulfilled, onRejected);
      }

      if (prop === "catch") {
        return (onRejected?: (reason: unknown) => unknown) =>
          Promise.resolve(target)
            .then((res) => unwrapSupabaseResult(res, state))
            .catch(onRejected);
      }

      if (prop === "finally") {
        return (onFinally?: () => void) =>
          Promise.resolve(target)
            .then((res) => unwrapSupabaseResult(res, state))
            .finally(onFinally);
      }

      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") {
        return value;
      }

      if (prop === "select") {
        return (...args: unknown[]) => {
          const options = args[1] as
            | { count?: unknown; head?: boolean }
            | undefined;
          const isHead = Boolean(options && options.head === true);
          const hasCount = Boolean(options && options.count !== undefined);
          const nextState: QueryExecutionState = {
            ...state,
            expectsData: isHead ? false : true,
            hasCountOption: state.hasCountOption || hasCount,
          };
          const next = Reflect.apply(value, target, args);
          return next && typeof next === "object"
            ? wrapQueryBuilder(next as object, nextState)
            : next;
        };
      }

      if (prop === "single" || prop === "maybeSingle" || prop === "csv") {
        return (...args: unknown[]) => {
          const nextState: QueryExecutionState = {
            ...state,
            expectsData: true,
          };
          const next = Reflect.apply(value, target, args);
          return next && typeof next === "object"
            ? wrapQueryBuilder(next as object, nextState)
            : next;
        };
      }

      return (...args: unknown[]) => {
        const next = Reflect.apply(value, target, args);
        if (next === target) {
          return wrapQueryBuilder(target, state);
        }
        if (
          next &&
          typeof next === "object" &&
          (typeof (next as PromiseLike<unknown>).then === "function" ||
            typeof (next as Record<string, unknown>).select === "function")
        ) {
          return wrapQueryBuilder(next as object, state);
        }
        return next;
      };
    },
  });
}

export function wrapSupabaseClient<TClient extends SupabaseClientLike>(
  client: TClient,
): WrappedSupabaseClient<TClient> {
  return new Proxy(client, {
    get(target, prop): unknown {
      if (prop === "from") {
        return (...args: unknown[]) => {
          const builder = Reflect.apply(target.from, target, args);
          return wrapQueryBuilder(builder as object, {
            expectsData: false,
            hasCountOption: false,
            isRpc: false,
          });
        };
      }

      if (prop === "rpc") {
        return (...args: unknown[]) => {
          const options = args[2] as { count?: unknown } | undefined;
          const hasCount = Boolean(options && options.count !== undefined);
          const builder = Reflect.apply(target.rpc, target, args);
          return wrapQueryBuilder(builder as object, {
            expectsData: false,
            hasCountOption: hasCount,
            isRpc: true,
          });
        };
      }

      const value = Reflect.get(target, prop, target);
      if (typeof value === "function") {
        return value.bind(target);
      }
      return value;
    },
  }) as unknown as WrappedSupabaseClient<TClient>;
}
