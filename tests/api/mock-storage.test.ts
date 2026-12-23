import { afterEach, describe, expect, it } from "vitest";
import { createInMemoryStorage } from "@/lib/supabase/mock-storage";

const GLOBAL_STORAGE_KEY = "__ledgersplitE2EMockStorage";

function clearMockStorage(): void {
  const g = globalThis as Record<string, unknown>;
  delete g[GLOBAL_STORAGE_KEY];
}

describe("createInMemoryStorage", () => {
  afterEach(() => {
    clearMockStorage();
  });

  it("uploads objects, strips leading slashes, prevents duplicates without upsert, and allows upsert", async () => {
    const storage = createInMemoryStorage();
    const bucket = storage.from("receipts");

    const first = await bucket.upload("/user-1/receipt.png", new Uint8Array([1, 2, 3]), {
      contentType: "image/png",
    });
    expect(first).toEqual({ data: { path: "user-1/receipt.png" }, error: null });

    const duplicate = await bucket.upload("user-1/receipt.png", new Uint8Array([4, 5]));
    expect(duplicate).toEqual({
      data: null,
      error: { message: "Object already exists", code: "409" },
    });

    const overwritten = await bucket.upload(
      "user-1/receipt.png",
      new Uint8Array([9, 8, 7, 6]),
      { upsert: true },
    );
    expect(overwritten).toEqual({ data: { path: "user-1/receipt.png" }, error: null });

    const listed = await bucket.list("user-1");
    expect(listed.error).toBeNull();
    expect(listed.data).toEqual([
      { name: "receipt.png", metadata: { size: 4 } },
    ]);
  });

  it("lists root files, deduplicates nested folders, normalizes slashes, and isolates buckets", async () => {
    const storage = createInMemoryStorage();
    const receipts = storage.from("receipts");
    const avatars = storage.from("avatars");

    await receipts.upload("root.txt", new Uint8Array([1]));
    await receipts.upload("org-a/2026/a.png", new Uint8Array([1, 2]));
    await receipts.upload("org-a/2026/b.png", new Uint8Array([1, 2, 3]));
    await receipts.upload("org-b/c.png", new Uint8Array([1, 2, 3, 4]));
    await avatars.upload("user.png", new Uint8Array([7]));

    const rootEntries = await receipts.list();
    expect(rootEntries.error).toBeNull();
    expect(rootEntries.data).toEqual([
      { name: "root.txt", metadata: { size: 1 } },
      { name: "org-a", metadata: null },
      { name: "org-b", metadata: null },
    ]);

    const orgAEntries = await receipts.list("/org-a/");
    expect(orgAEntries.data).toEqual([{ name: "2026", metadata: null }]);

    const yearEntries = await receipts.list("org-a/2026");
    expect(yearEntries.data).toEqual([
      { name: "a.png", metadata: { size: 2 } },
      { name: "b.png", metadata: { size: 3 } },
    ]);

    const missingPrefix = await receipts.list("org-z");
    expect(missingPrefix).toEqual({ data: [], error: null });

    const avatarEntries = await avatars.list();
    expect(avatarEntries.data).toEqual([
      { name: "user.png", metadata: { size: 1 } },
    ]);
  });

  it("creates signed URLs with encoded segments and returns 404 for missing objects", async () => {
    const storage = createInMemoryStorage();
    const bucket = storage.from("my receipts");

    const missing = await bucket.createSignedUrl("missing/file.png", 60);
    expect(missing).toEqual({
      data: null,
      error: { message: "Object not found", code: "404" },
    });

    await bucket.upload("folder name/my file.png", new Uint8Array([1, 2]));
    const signed = await bucket.createSignedUrl("/folder name/my file.png", 300);
    expect(signed).toEqual({
      data: {
        signedUrl:
          "https://mock-storage.local/my%20receipts/folder%20name/my%20file.png?token=mock&expires=300",
      },
      error: null,
    });
  });

  it("removes stored objects with or without leading slashes", async () => {
    const storage = createInMemoryStorage();
    const bucket = storage.from("receipts");

    await bucket.upload("a/one.png", new Uint8Array([1]));
    await bucket.upload("a/two.png", new Uint8Array([2]));

    const removed = await bucket.remove(["/a/one.png", "a/missing.png"]);
    expect(removed).toEqual({ data: [], error: null });

    const remaining = await bucket.list("a");
    expect(remaining.data).toEqual([{ name: "two.png", metadata: { size: 1 } }]);
  });
});
