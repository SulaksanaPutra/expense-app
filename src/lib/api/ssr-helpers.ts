import { RecordNotFoundError } from "@/lib/errors";

export async function loadOrFallback<T>(
  loader: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await loader();
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return fallback;
    }
    throw err;
  }
}

export async function loadOrEmptyList<T, M = undefined>(
  loader: () => Promise<{ data: T[]; meta?: M }>,
): Promise<{ data: T[]; meta?: M }> {
  try {
    return await loader();
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return { data: [] };
    }
    throw err;
  }
}
