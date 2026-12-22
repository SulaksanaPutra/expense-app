import { loadOptionalRecord } from "@/lib/errors/optional-record";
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

export async function hydrateCoMemberUsers<
  M extends { group_id: string; user_id: string; status: string },
  U extends { id: string },
>(
  userId: string,
  activeStatus: string,
  getMemberships: () => Promise<M[]>,
  listMembersByGroups: (groupIds: string[]) => Promise<M[]>,
  listUsersByIds: (ids: string[]) => Promise<U[]>,
): Promise<Map<string, U>> {
  const memberships = await getMemberships();
  const accessibleGroupIds = memberships.map((m) => m.group_id);
  let coMembers: M[] = [];
  if (accessibleGroupIds.length > 0) {
    try {
      coMembers = (await listMembersByGroups(accessibleGroupIds)).filter(
        (m) => m.status === activeStatus,
      );
    } catch (err) {
      if (!(err instanceof RecordNotFoundError)) {
        throw err;
      }
    }
  }
  return hydrateMapById(
    Array.from(new Set([userId, ...coMembers.map((m) => m.user_id)])),
    listUsersByIds,
  );
}

export function createActiveMembershipLoader<
  M extends { status: string },
>(
  userId: string,
  activeStatus: string,
  listByUser: (uid: string) => Promise<M[]>,
): () => Promise<M[]> {
  let membershipsPromise: Promise<M[]> | null = null;
  return () => {
    if (!membershipsPromise) {
      membershipsPromise = loadOptionalRecord(() => listByUser(userId)).then(
        (rows) => (rows ?? []).filter((m) => m.status === activeStatus),
      );
    }
    return membershipsPromise;
  };
}

export function createReportEntityResolver<
  M extends { group_id: string; user_id: string; status: string },
  U extends { id: string; full_name: string },
>(
  userId: string,
  activeStatus: string,
  groupEntityType: string,
  maxCandidates: number,
  clientGroups: ReadonlyArray<{ id: string; name: string }> | undefined,
  getMemberships: () => Promise<M[]>,
  listMembersByGroups: (groupIds: string[]) => Promise<M[]>,
  listUsersByIds: (ids: string[]) => Promise<U[]>,
): (input: {
  entityType: string;
  query: string;
}) => Promise<Array<{ id: string; name: string }>> {
  let usersPromise: Promise<Map<string, U>> | null = null;
  return async ({ entityType, query }) => {
    const needle = query.trim().toLowerCase();
    if (entityType === groupEntityType) {
      const memberships = await getMemberships();
      const allowedIds = new Set(memberships.map((m) => m.group_id));
      const seen = new Set<string>();
      return (clientGroups ?? [])
        .filter((g) => {
          if (!allowedIds.has(g.id) || seen.has(g.id)) return false;
          if (needle.length > 0 && !g.name.toLowerCase().includes(needle)) {
            return false;
          }
          seen.add(g.id);
          return true;
        })
        .slice(0, maxCandidates)
        .map((g) => ({ id: g.id, name: g.name }));
    }
    if (!usersPromise) {
      usersPromise = hydrateCoMemberUsers(
        userId,
        activeStatus,
        getMemberships,
        listMembersByGroups,
        listUsersByIds,
      );
    }
    const userMap = await usersPromise;
    return Array.from(userMap.values())
      .filter(
        (u) =>
          needle.length === 0 || u.full_name.toLowerCase().includes(needle),
      )
      .slice(0, maxCandidates)
      .map((u) => ({ id: u.id, name: u.full_name }));
  };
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
