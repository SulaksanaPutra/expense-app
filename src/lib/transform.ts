import { InternalServerError } from "./errors";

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

export function assertPresentKey<T extends object, K extends keyof T>(
  targetName: string,
  source: T,
  key: K,
): T[K] {
  if (!(key in source) || source[key] === undefined) {
    throw new InternalServerError(
      `Transform to ${targetName} failed: missing required key "${String(key)}"`,
      "TRANSFORM_MISSING_KEY",
      { target: targetName, missingKey: String(key) },
    );
  }
  return source[key];
}

export function createTransformer<
  TSource extends object,
  TTarget extends object,
>(
  targetName: string,
  spec: TransformSpec<TSource, TTarget>,
): StrictTransformer<TSource, TTarget> {
  const keys = Object.keys(spec) as Array<keyof TTarget>;

  const from = (source: TSource): TTarget => {
    const out: Partial<TTarget> = {};
    for (const targetKey of keys) {
      const mapper = spec[targetKey];
      const value =
        typeof mapper === "function"
          ? (mapper as (s: TSource) => TTarget[typeof targetKey])(source)
          : assertPresentKey(targetName, source, mapper as keyof TSource);

      if (value === undefined) {
        throw new InternalServerError(
          `Transform to ${targetName} failed: missing required key "${String(targetKey)}"`,
          "TRANSFORM_MISSING_KEY",
          { target: targetName, missingKey: String(targetKey) },
        );
      }

      out[targetKey] = value as TTarget[typeof targetKey];
    }
    return out as TTarget;
  };

  return {
    from,
    fromMany(sources: readonly TSource[]): TTarget[] {
      return sources.map((item) => from(item));
    },
  };
}
