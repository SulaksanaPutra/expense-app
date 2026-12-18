import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AccessDeniedError,
  DatabaseOperationError,
  DomainConflictError,
  type DomainError,
  DuplicateRecordError,
  QueryTimeoutError,
  RecordNotFoundError,
  ReferenceConflictError,
} from "@/lib/errors";
import type { Database } from "@/types/database";

declare class WrappedFilterBuilder<
  TRow,
  TResult = TRow[],
  THasCount extends boolean = false,
> {
  eq(column: string, value: unknown): this;
  neq(column: string, value: unknown): this;
  gt(column: string, value: unknown): this;
  gte(column: string, value: unknown): this;
  lt(column: string, value: unknown): this;
  lte(column: string, value: unknown): this;
  like(column: string, pattern: string): this;
  ilike(column: string, pattern: string): this;
  is(column: string, value: unknown): this;
  in(column: string, values: readonly unknown[]): this;
  contains(column: string, value: unknown): this;
  or(filters: string, options?: Record<string, unknown>): this;
  not(column: string, operator: string, value: unknown): this;
  match(query: Record<string, unknown>): this;
  filter(column: string, operator: string, value: unknown): this;
  order(
    column: string,
    options?: {
      ascending?: boolean;
      nullsFirst?: boolean;
      referencedTable?: string;
    },
  ): this;
  limit(count: number, options?: { referencedTable?: string }): this;
  range(from: number, to: number, options?: { referencedTable?: string }): this;
  select<
    Opts extends
      | {
          count?: "exact" | "planned" | "estimated";
          head?: boolean;
        }
      | undefined = undefined,
  >(
    columns?: string,
    options?: Opts,
  ): WrappedFilterBuilder<
    TRow,
    Opts extends { head: true } ? null : TRow[],
    Opts extends { count: "exact" | "planned" | "estimated" } ? true : THasCount
  >;
  single(): WrappedFilterBuilder<
    TRow,
    TResult extends readonly (infer U)[] ? U : TResult,
    THasCount
  >;
  maybeSingle(): WrappedFilterBuilder<
    TRow,
    (TResult extends readonly (infer U)[] ? U : TResult) | null,
    THasCount
  >;
  csv(): WrappedFilterBuilder<TRow, string, THasCount>;
  then: PromiseLike<
    THasCount extends true ? { data: TResult; count: number | null } : TResult
  >["then"];
  catch: Promise<
    THasCount extends true ? { data: TResult; count: number | null } : TResult
  >["catch"];
  finally: Promise<
    THasCount extends true ? { data: TResult; count: number | null } : TResult
  >["finally"];
}

declare class WrappedTableBuilder<TRow, TInsert, TUpdate> {
  select<
    Opts extends
      | {
          count?: "exact" | "planned" | "estimated";
          head?: boolean;
        }
      | undefined = undefined,
  >(
    columns?: string,
    options?: Opts,
  ): WrappedFilterBuilder<
    TRow,
    Opts extends { head: true } ? null : TRow[],
    Opts extends { count: "exact" | "planned" | "estimated" } ? true : false
  >;
  insert(
    values: TInsert | readonly TInsert[],
    options?: Record<string, unknown>,
  ): WrappedFilterBuilder<TRow, null, false>;
  upsert(
    values: TInsert | readonly TInsert[],
    options?: Record<string, unknown>,
  ): WrappedFilterBuilder<TRow, null, false>;
  update(
    values: TUpdate,
    options?: Record<string, unknown>,
  ): WrappedFilterBuilder<TRow, null, false>;
  delete(
    options?: Record<string, unknown>,
  ): WrappedFilterBuilder<TRow, null, false>;
}

export function translatePostgresError(error: {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}): DomainError {
  const details: Record<string, unknown> = {};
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
    case "57014":
      return new QueryTimeoutError(details);
    default:
      return new DatabaseOperationError(details);
  }
}

function unwrapSupabaseResult(
  result: unknown,
  state: { expectsData: boolean; hasCountOption: boolean; isRpc: boolean },
): unknown {
  if (!result || typeof result !== "object") {
    return result;
  }

  const response = result as {
    data: unknown;
    error: {
      code?: string | null;
      message?: string | null;
      details?: string | null;
      hint?: string | null;
    } | null;
    count?: number | null;
  };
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
  state: { expectsData: boolean; hasCountOption: boolean; isRpc: boolean },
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
            { count?: unknown; head?: boolean } | undefined;
          const isHead = Boolean(options && options.head === true);
          const hasCount = Boolean(options && options.count !== undefined);
          const nextState: {
            expectsData: boolean;
            hasCountOption: boolean;
            isRpc: boolean;
          } = {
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
          const nextState: {
            expectsData: boolean;
            hasCountOption: boolean;
            isRpc: boolean;
          } = {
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

export function wrapSupabaseClient<
  TClient extends {
    from: (...args: never[]) => unknown;
    rpc: (...args: never[]) => unknown;
  },
>(
  client: TClient,
): Omit<TClient, "from" | "rpc"> &
  (TClient extends SupabaseClient<Database>
    ? {
        from<
          TName extends
            | keyof Database["public"]["Tables"]
            | keyof Database["public"]["Views"],
        >(
          relation: TName,
        ): TName extends keyof Database["public"]["Tables"]
          ? WrappedTableBuilder<
              Database["public"]["Tables"][TName]["Row"],
              Database["public"]["Tables"][TName]["Insert"],
              Database["public"]["Tables"][TName]["Update"]
            >
          : TName extends keyof Database["public"]["Views"]
            ? WrappedTableBuilder<
                Database["public"]["Views"][TName]["Row"],
                never,
                never
              >
            : never;
        rpc<TFn extends keyof Database["public"]["Functions"]>(
          fn: TFn,
          args?: Database["public"]["Functions"][TFn]["Args"],
          options?: {
            count?: "exact" | "planned" | "estimated";
            head?: boolean;
          },
        ): WrappedFilterBuilder<
          Database["public"]["Functions"][TFn]["Returns"],
          Database["public"]["Functions"][TFn]["Returns"],
          false
        >;
      }
    : {
        from(
          relation: string,
        ): WrappedTableBuilder<
          Record<string, unknown>,
          Record<string, unknown>,
          Record<string, unknown>
        >;
        rpc(
          fn: string,
          args?: Record<string, unknown>,
          options?: {
            count?: "exact" | "planned" | "estimated";
            head?: boolean;
          },
        ): WrappedFilterBuilder<unknown, unknown, false>;
      }) {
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
  }) as unknown as Omit<TClient, "from" | "rpc"> &
    (TClient extends SupabaseClient<Database>
      ? {
          from<
            TName extends
              | keyof Database["public"]["Tables"]
              | keyof Database["public"]["Views"],
          >(
            relation: TName,
          ): TName extends keyof Database["public"]["Tables"]
            ? WrappedTableBuilder<
                Database["public"]["Tables"][TName]["Row"],
                Database["public"]["Tables"][TName]["Insert"],
                Database["public"]["Tables"][TName]["Update"]
              >
            : TName extends keyof Database["public"]["Views"]
              ? WrappedTableBuilder<
                  Database["public"]["Views"][TName]["Row"],
                  never,
                  never
                >
              : never;
          rpc<TFn extends keyof Database["public"]["Functions"]>(
            fn: TFn,
            args?: Database["public"]["Functions"][TFn]["Args"],
            options?: {
              count?: "exact" | "planned" | "estimated";
              head?: boolean;
            },
          ): WrappedFilterBuilder<
            Database["public"]["Functions"][TFn]["Returns"],
            Database["public"]["Functions"][TFn]["Returns"],
            false
          >;
        }
      : {
          from(
            relation: string,
          ): WrappedTableBuilder<
            Record<string, unknown>,
            Record<string, unknown>,
            Record<string, unknown>
          >;
          rpc(
            fn: string,
            args?: Record<string, unknown>,
            options?: {
              count?: "exact" | "planned" | "estimated";
              head?: boolean;
            },
          ): WrappedFilterBuilder<unknown, unknown, false>;
        });
}
