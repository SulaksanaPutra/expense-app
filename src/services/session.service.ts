import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { UnauthenticatedError } from "@/lib/errors";
import { createWrappedAdminClient } from "@/lib/supabase/admin";
import { createWrappedClient } from "@/lib/supabase/server";
import { RATE_LIMIT_ACTOR } from "@/types";

const requestSessionStorage = new AsyncLocalStorage<{
  bearerToken?: string;
  supabaseClientPromise?: ReturnType<typeof createWrappedClient>;
  adminClientPromise?: Promise<ReturnType<typeof createWrappedAdminClient>>;
  userIdPromise?: Promise<string | null>;
}>();

function runWithRequestSessionCache<T>(
  fn: () => Promise<T>,
  bearerToken?: string,
): Promise<T> {
  return requestSessionStorage.run({ bearerToken }, fn);
}

async function resolveClientUncached(): ReturnType<typeof createWrappedClient> {
  const bearerToken = requestSessionStorage.getStore()?.bearerToken;
  return createWrappedClient(bearerToken);
}

const getClient = cache(async (): ReturnType<typeof createWrappedClient> => {
  const store = requestSessionStorage.getStore();
  if (store) {
    if (!store.supabaseClientPromise) {
      store.supabaseClientPromise = resolveClientUncached();
    }
    return store.supabaseClientPromise;
  }
  return resolveClientUncached();
});

async function resolveAdminClientUncached(): Promise<
  ReturnType<typeof createWrappedAdminClient>
> {
  return createWrappedAdminClient();
}

const getAdminClient = cache(
  async (): Promise<ReturnType<typeof createWrappedAdminClient>> => {
    const store = requestSessionStorage.getStore();
    if (store) {
      if (!store.adminClientPromise) {
        store.adminClientPromise = resolveAdminClientUncached();
      }
      return store.adminClientPromise;
    }
    return resolveAdminClientUncached();
  },
);

async function resolveOptionalUserIdUncached(): Promise<string | null> {
  const bearerToken = requestSessionStorage.getStore()?.bearerToken;
  const supabase = await getClient();
  const {
    data: { user },
    error,
  } = bearerToken
    ? await supabase.auth.getUser(bearerToken)
    : await supabase.auth.getUser();
  if (error || !user) {
    return null;
  }
  return user.id;
}

const getOptionalUserId = cache(async (): Promise<string | null> => {
  const store = requestSessionStorage.getStore();
  if (store) {
    if (!store.userIdPromise) {
      store.userIdPromise = resolveOptionalUserIdUncached();
    }
    return store.userIdPromise;
  }
  return resolveOptionalUserIdUncached();
});

async function getUserId(): Promise<string> {
  const userId = await getOptionalUserId();
  if (!userId) {
    throw new UnauthenticatedError();
  }
  return userId;
}

async function resolveRateLimitActorKey(): Promise<string> {
  const userId = await getOptionalUserId();
  return userId ?? RATE_LIMIT_ACTOR.ANONYMOUS;
}

export const sessionService = {
  getClient,
  getAdminClient,
  getUserId,
  getOptionalUserId,
  resolveRateLimitActorKey,
  runWithRequestSessionCache,
};
