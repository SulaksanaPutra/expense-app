interface InMemoryStoredObject {
  bytes: Uint8Array;
  size: number;
  contentType: string;
}

interface StorageError {
  message: string;
  code: string;
}

interface StorageListEntry {
  name: string;
  metadata: { size: number } | null;
}

interface InMemoryStorageBucket {
  list(
    prefix?: string,
    options?: { limit?: number },
  ): Promise<{ data: StorageListEntry[]; error: null }>;
  upload(
    path: string,
    body: Uint8Array | Buffer,
    options?: { contentType?: string; upsert?: boolean },
  ): Promise<{ data: { path: string } | null; error: StorageError | null }>;
  createSignedUrl(
    path: string,
    expiresIn: number,
  ): Promise<{
    data: { signedUrl: string } | null;
    error: StorageError | null;
  }>;
  remove(paths: string[]): Promise<{ data: []; error: null }>;
}

interface InMemoryStorage {
  from(bucket: string): InMemoryStorageBucket;
}

const GLOBAL_STORAGE_KEY = "__ledgersplitE2EMockStorage";

export function createInMemoryStorage(): InMemoryStorage {
  return {
    from(bucket: string): InMemoryStorageBucket {
      const g = globalThis as Record<string, unknown>;
      if (!g[GLOBAL_STORAGE_KEY]) {
        g[GLOBAL_STORAGE_KEY] = new Map<
          string,
          Map<string, InMemoryStoredObject>
        >();
      }
      const root = g[GLOBAL_STORAGE_KEY] as Map<
        string,
        Map<string, InMemoryStoredObject>
      >;
      let store = root.get(bucket);
      if (!store) {
        store = new Map<string, InMemoryStoredObject>();
        root.set(bucket, store);
      }
      return {
        async list(
          prefix = "",
          options?: { limit?: number },
        ): Promise<{ data: StorageListEntry[]; error: null }> {
          const normalized = prefix.replace(/^\/+|\/+$/g, "");
          const seenFolders = new Set<string>();
          const entries: StorageListEntry[] = [];
          for (const [key, obj] of store.entries()) {
            if (normalized && !key.startsWith(`${normalized}/`)) continue;
            const rest = normalized ? key.slice(normalized.length + 1) : key;
            const slashIdx = rest.indexOf("/");
            if (slashIdx !== -1) {
              const folder = rest.slice(0, slashIdx);
              if (!seenFolders.has(folder)) {
                seenFolders.add(folder);
                entries.push({ name: folder, metadata: null });
              }
            } else if (rest) {
              entries.push({ name: rest, metadata: { size: obj.size } });
            }
          }
          const limited =
            options?.limit !== undefined && options.limit >= 0
              ? entries.slice(0, options.limit)
              : entries;
          return { data: limited, error: null };
        },
        async upload(
          path: string,
          body: Uint8Array | Buffer,
          options?: { contentType?: string; upsert?: boolean },
        ): Promise<{
          data: { path: string } | null;
          error: StorageError | null;
        }> {
          const cleanPath = path.replace(/^\/+/, "");
          if (!options?.upsert && store.has(cleanPath)) {
            return {
              data: null,
              error: { message: "Object already exists", code: "409" },
            };
          }
          const bytes = new Uint8Array(body);
          store.set(cleanPath, {
            bytes,
            size: bytes.byteLength,
            contentType: options?.contentType || "application/octet-stream",
          });
          return { data: { path: cleanPath }, error: null };
        },
        async createSignedUrl(
          path: string,
          expiresIn: number,
        ): Promise<{
          data: { signedUrl: string } | null;
          error: StorageError | null;
        }> {
          const cleanPath = path.replace(/^\/+/, "");
          if (!store.has(cleanPath)) {
            return {
              data: null,
              error: { message: "Object not found", code: "404" },
            };
          }
          const encoded = cleanPath
            .split("/")
            .map((segment) => encodeURIComponent(segment))
            .join("/");
          return {
            data: {
              signedUrl: `https://mock-storage.local/${encodeURIComponent(bucket)}/${encoded}?token=mock&expires=${expiresIn}`,
            },
            error: null,
          };
        },
        async remove(paths: string[]): Promise<{ data: []; error: null }> {
          for (const p of paths) {
            store.delete(p.replace(/^\/+/, ""));
          }
          return { data: [], error: null };
        },
      };
    },
  };
}
