import { RecordNotFoundError } from "@/lib/errors";

export async function loadOptionalRecord<T>(
  loader: () => PromiseLike<T>,
): Promise<T | null> {
  try {
    return await loader();
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return null;
    }
    throw err;
  }
}
