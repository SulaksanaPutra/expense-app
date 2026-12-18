import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  AdminServiceNotConfiguredError,
  DatabaseOperationError,
  DomainConflictError,
  DuplicateRecordError,
  QueryTimeoutError,
  RecordNotFoundError,
  ReferenceConflictError,
  ServiceNotConfiguredError,
} from "@/lib/errors";
import {
  createAdminClient,
  createWrappedAdminClient,
} from "@/lib/supabase/admin";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createWrappedClient } from "@/lib/supabase/server";
import {
  translatePostgresError,
  wrapSupabaseClient,
} from "@/lib/supabase/wrapper";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    getAll: () => [],
    set: vi.fn(),
  })),
}));

interface MockQueryResult {
  data: unknown;
  error: {
    code?: string;
    message?: string;
    details?: string;
    hint?: string;
  } | null;
  count?: number | null;
}

interface MockQueryBuilder {
  select: (...args: unknown[]) => MockQueryBuilder;
  insert: (...args: unknown[]) => MockQueryBuilder;
  update: (...args: unknown[]) => MockQueryBuilder;
  upsert: (...args: unknown[]) => MockQueryBuilder;
  delete: (...args: unknown[]) => MockQueryBuilder;
  eq: (...args: unknown[]) => MockQueryBuilder;
  neq: (...args: unknown[]) => MockQueryBuilder;
  in: (...args: unknown[]) => MockQueryBuilder;
  order: (...args: unknown[]) => MockQueryBuilder;
  limit: (...args: unknown[]) => MockQueryBuilder;
  range: (...args: unknown[]) => MockQueryBuilder;
  single: (...args: unknown[]) => MockQueryBuilder;
  maybeSingle: (...args: unknown[]) => MockQueryBuilder;
  then: PromiseLike<MockQueryResult>["then"];
}

function createMockQueryBuilder(result: MockQueryResult): MockQueryBuilder {
  const builder: MockQueryBuilder = {
    select: vi.fn(() => builder),
    insert: vi.fn(() => builder),
    update: vi.fn(() => builder),
    upsert: vi.fn(() => builder),
    delete: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    neq: vi.fn(() => builder),
    in: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    range: vi.fn(() => builder),
    single: vi.fn(() => builder),
    maybeSingle: vi.fn(() => builder),
    then: (onFulfilled, onRejected) =>
      Promise.resolve(result).then(onFulfilled, onRejected),
  };
  return builder;
}

function createMockSupabaseClient(result: MockQueryResult) {
  const builder = createMockQueryBuilder(result);
  const auth = {
    getUser: vi.fn(async () => ({
      data: { user: { id: "user-1" } },
      error: null,
    })),
  };
  const storageBucket = {
    createSignedUrl: vi.fn<
      (
        path: string,
        expiresIn: number,
      ) => Promise<{ data: { signedUrl: string }; error: null }>
    >(async () => ({
      data: { signedUrl: "https://example.com/signed" },
      error: null,
    })),
  };
  const storage = {
    from: vi.fn<(bucket: string) => typeof storageBucket>(() => storageBucket),
  };

  return {
    client: {
      from: vi.fn(() => builder),
      rpc: vi.fn(() => builder),
      auth,
      storage,
    },
    builder,
    auth,
    storage,
    storageBucket,
  };
}

describe("Supabase wrapper", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe("SQLSTATE error translation", () => {
    it("translates canonical Postgres and PostgREST error codes", () => {
      expect(translatePostgresError({ code: "PGRST116" })).toBeInstanceOf(
        RecordNotFoundError,
      );
      expect(translatePostgresError({ code: "P0002" })).toBeInstanceOf(
        RecordNotFoundError,
      );
      expect(translatePostgresError({ code: "23505" })).toBeInstanceOf(
        DuplicateRecordError,
      );
      expect(translatePostgresError({ code: "23503" })).toBeInstanceOf(
        ReferenceConflictError,
      );
      expect(translatePostgresError({ code: "P0001" })).toBeInstanceOf(
        DomainConflictError,
      );
      expect(translatePostgresError({ code: "42501" })).toBeInstanceOf(
        AccessDeniedError,
      );
      expect(translatePostgresError({ code: "57014" })).toBeInstanceOf(
        QueryTimeoutError,
      );
      expect(translatePostgresError({ code: "42P01" })).toBeInstanceOf(
        DatabaseOperationError,
      );
      expect(
        translatePostgresError({ message: "connection lost" }),
      ).toBeInstanceOf(DatabaseOperationError);
    });

    it("throws translated domain errors from .from() queries", async () => {
      const { client } = createMockSupabaseClient({
        data: null,
        error: { code: "23505", message: "duplicate key value" },
      });
      const wrapped = wrapSupabaseClient(client);

      await expect(
        wrapped.from("groups").insert({ name: "Test" }).select("*").single(),
      ).rejects.toBeInstanceOf(DuplicateRecordError);
    });
  });

  describe("data unwrapping and RecordNotFoundError", () => {
    it("unwraps data directly on non-empty .select() queries", async () => {
      const rows = [{ id: "g-1", name: "Apartment" }];
      const { client } = createMockSupabaseClient({ data: rows, error: null });
      const wrapped = wrapSupabaseClient(client);

      const result = await wrapped.from("groups").select("*").eq("id", "g-1");
      expect(result).toEqual(rows);
    });

    it("unwraps a single row on .single()", async () => {
      const row = { id: "g-1", name: "Apartment" };
      const { client } = createMockSupabaseClient({ data: row, error: null });
      const wrapped = wrapSupabaseClient(client);

      const result = await wrapped
        .from("groups")
        .select("*")
        .eq("id", "g-1")
        .single();
      expect(result).toEqual(row);
    });

    it("throws RecordNotFoundError when .select() returns null or empty array", async () => {
      const emptyArrayClient = createMockSupabaseClient({
        data: [],
        error: null,
      }).client;
      await expect(
        wrapSupabaseClient(emptyArrayClient).from("groups").select("*"),
      ).rejects.toBeInstanceOf(RecordNotFoundError);

      const nullClient = createMockSupabaseClient({
        data: null,
        error: null,
      }).client;
      await expect(
        wrapSupabaseClient(nullClient).from("groups").select("*").maybeSingle(),
      ).rejects.toBeInstanceOf(RecordNotFoundError);
    });

    it("does not throw RecordNotFoundError for write queries without .select()", async () => {
      const { client } = createMockSupabaseClient({ data: null, error: null });
      const wrapped = wrapSupabaseClient(client);

      await expect(
        wrapped.from("groups").delete().eq("id", "g-1"),
      ).resolves.toBeNull();
      await expect(
        wrapped.from("groups").update({ name: "Updated" }).eq("id", "g-1"),
      ).resolves.toBeNull();
    });

    it("throws translated error for write queries without .select() when error is present", async () => {
      const { client } = createMockSupabaseClient({
        data: null,
        error: { code: "23503", message: "foreign key violation" },
      });
      const wrapped = wrapSupabaseClient(client);

      await expect(
        wrapped.from("groups").delete().eq("id", "g-1"),
      ).rejects.toBeInstanceOf(ReferenceConflictError);
    });
  });

  describe("paginated count unwrapping", () => {
    it("returns { data, count } when count option is passed to .select()", async () => {
      const rows = [{ id: "e-1" }, { id: "e-2" }];
      const { client } = createMockSupabaseClient({
        data: rows,
        error: null,
        count: 42,
      });
      const wrapped = wrapSupabaseClient(client);

      const result = await wrapped
        .from("expenses")
        .select("*", { count: "exact" })
        .range(0, 1);
      expect(result).toEqual({ data: rows, count: 42 });
    });

    it("throws RecordNotFoundError when paginated .select() returns empty array", async () => {
      const { client } = createMockSupabaseClient({
        data: [],
        error: null,
        count: 0,
      });
      const wrapped = wrapSupabaseClient(client);

      await expect(
        wrapped.from("expenses").select("*", { count: "exact" }),
      ).rejects.toBeInstanceOf(RecordNotFoundError);
    });

    it("returns { data: null, count } for head: true count queries", async () => {
      const { client } = createMockSupabaseClient({
        data: null,
        error: null,
        count: 15,
      });
      const wrapped = wrapSupabaseClient(client);

      const result = await wrapped
        .from("expenses")
        .select("*", { count: "exact", head: true });
      expect(result).toEqual({ data: null, count: 15 });
    });
  });

  describe(".rpc() wrapping", () => {
    it("translates SQLSTATE errors from .rpc()", async () => {
      const { client } = createMockSupabaseClient({
        data: null,
        error: { code: "P0001", message: "cannot remove last admin" },
      });
      const wrapped = wrapSupabaseClient(client);

      await expect(
        wrapped.rpc("remove_group_member", { p_member_id: "m-1" }),
      ).rejects.toBeInstanceOf(DomainConflictError);
    });

    it("allows void RPCs returning null data", async () => {
      const { client } = createMockSupabaseClient({ data: null, error: null });
      const wrapped = wrapSupabaseClient(client);

      await expect(
        wrapped.rpc("recompute_group_read_models", { p_group_id: "g-1" }),
      ).resolves.toBeNull();
    });

    it("throws RecordNotFoundError when set-returning RPC returns empty array", async () => {
      const { client } = createMockSupabaseClient({ data: [], error: null });
      const wrapped = wrapSupabaseClient(client);

      await expect(
        wrapped.rpc("list_group_balances", { p_group_id: "g-1" }),
      ).rejects.toBeInstanceOf(RecordNotFoundError);
    });

    it("throws RecordNotFoundError when .rpc().single() returns null", async () => {
      const { client } = createMockSupabaseClient({ data: null, error: null });
      const wrapped = wrapSupabaseClient(client);

      await expect(
        wrapped.rpc("get_group_summary", { p_group_id: "g-1" }).single(),
      ).rejects.toBeInstanceOf(RecordNotFoundError);
    });
  });

  describe("auth and storage passthrough", () => {
    it("forwards auth and storage calls cleanly", async () => {
      const { client, auth, storage, storageBucket } = createMockSupabaseClient(
        {
          data: [],
          error: null,
        },
      );
      const wrapped = wrapSupabaseClient(client);

      const userRes = await wrapped.auth.getUser();
      expect(auth.getUser).toHaveBeenCalledTimes(1);
      expect(userRes.data.user?.id).toBe("user-1");

      const signedRes = await wrapped.storage
        .from("receipts")
        .createSignedUrl("path/to/file.png", 60);
      expect(storage.from).toHaveBeenCalledWith("receipts");
      expect(storageBucket.createSignedUrl).toHaveBeenCalledWith(
        "path/to/file.png",
        60,
      );
      expect(signedRes.data?.signedUrl).toBe("https://example.com/signed");
    });
  });

  describe("environment configuration errors and client factories", () => {
    it("throws ServiceNotConfiguredError when public Supabase env is missing", () => {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

      expect(() => getSupabaseEnv()).toThrow(ServiceNotConfiguredError);
    });

    it("throws AdminServiceNotConfiguredError when admin Supabase env is missing", () => {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;

      expect(() => createAdminClient()).toThrow(AdminServiceNotConfiguredError);
      expect(() => createWrappedAdminClient()).toThrow(
        AdminServiceNotConfiguredError,
      );
    });

    it("creates wrapped admin and server clients when env vars are set", async () => {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
      process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";

      const adminClient = createWrappedAdminClient();
      expect(typeof adminClient.from).toBe("function");
      expect(typeof adminClient.rpc).toBe("function");
      expect(adminClient.auth).toBeDefined();
      expect(adminClient.storage).toBeDefined();

      const serverClient = await createWrappedClient();
      expect(typeof serverClient.from).toBe("function");
      expect(typeof serverClient.rpc).toBe("function");
      expect(serverClient.auth).toBeDefined();
      expect(serverClient.storage).toBeDefined();
    });
  });
});
