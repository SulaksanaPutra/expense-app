import { RecordNotFoundError } from "@/lib/errors";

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

  let items: T[];
  try {
    items = await loader(uniqueIds);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      items = [];
    } else {
      throw err;
    }
  }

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
