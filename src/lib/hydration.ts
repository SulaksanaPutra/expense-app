import { RecordNotFoundError } from "@/lib/errors";

export const HYDRATION_BATCH_SIZE = 100;

export async function hydrateMapById<
  T extends { id: string },
  R extends { id: string } = T,
>(
  ids: string[],
  loader: (uniqueIds: string[]) => Promise<T[]>,
  transformMany?: (items: T[]) => R[],
): Promise<Map<string, R>> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return new Map<string, R>();
  }

  const batches: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += HYDRATION_BATCH_SIZE) {
    batches.push(uniqueIds.slice(i, i + HYDRATION_BATCH_SIZE));
  }

  const batchResults = await Promise.all(
    batches.map(async (batch): Promise<T[]> => {
      try {
        return await loader(batch);
      } catch (err) {
        if (err instanceof RecordNotFoundError) {
          return [];
        }
        throw err;
      }
    }),
  );

  const items = batchResults.flat();

  const transformed: R[] = transformMany
    ? transformMany(items)
    : (items as unknown as R[]);

  return new Map<string, R>(
    transformed.map((item): [string, R] => [item.id, item]),
  );
}

export function buildFallbackUserResource(userId: string): {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: null;
} {
  return {
    id: userId,
    fullName: "Unknown User",
    email: "",
    avatarUrl: null,
  };
}
