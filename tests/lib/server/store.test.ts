import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A Blob store in memory that knows ETags the way the real one does. */
const blobs = new Map<string, { body: string; etag: string }>();
let version = 0;
/** Runs just before a write lands, to let "someone else" write in between. */
let beforeWrite: (() => void) | null = null;

vi.mock("@vercel/blob", () => {
  class BlobPreconditionFailedError extends Error {}
  class BlobAlreadyExistsError extends Error {}
  const store = (name: string, body: string) => blobs.set(name, { body, etag: `"${++version}"` });
  return {
    BlobPreconditionFailedError,
    del: vi.fn(async (name: string) => void blobs.delete(name)),
    get: vi.fn(async (name: string) => {
      const blob = blobs.get(name);
      if (!blob) return null;
      return { statusCode: 200, stream: new Response(blob.body).body, blob: { etag: blob.etag } };
    }),
    put: vi.fn(async (name: string, body: string, options: { allowOverwrite?: boolean; ifMatch?: string }) => {
      const interrupt = beforeWrite;
      beforeWrite = null;
      interrupt?.();
      const blob = blobs.get(name);
      if (options.ifMatch !== undefined && blob?.etag !== options.ifMatch) throw new BlobPreconditionFailedError();
      if (!options.allowOverwrite && blob) throw new BlobAlreadyExistsError();
      store(name, body);
      return {};
    }),
    store,
  };
});

type Store = typeof import("@/lib/server/store");
let store: Store;
let blob: { store: (name: string, body: string) => void };

beforeEach(async () => {
  blobs.clear();
  beforeWrite = null;
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "test");
  vi.resetModules();
  store = await import("@/lib/server/store");
  blob = (await import("@vercel/blob")) as unknown as typeof blob;
});

afterEach(() => vi.unstubAllEnvs());

describe("changeJson in the Blob store", () => {
  it("does not lose a change made in between: it reads again and applies its own on top", async () => {
    blob.store("list.json", JSON.stringify(["a"]));
    beforeWrite = () => blob.store("list.json", JSON.stringify(["a", "b"]));

    const after = await store.changeJson<string[]>("list.json", (list) => [...(list ?? []), "c"]);

    expect(after).toEqual(["a", "b", "c"]);
    expect(JSON.parse(blobs.get("list.json")!.body)).toEqual(["a", "b", "c"]);
  });

  it("does not overwrite a value someone else created first", async () => {
    beforeWrite = () => blob.store("keys.json", JSON.stringify({ key: "first" }));

    const after = await store.changeJson<{ key: string }>("keys.json", (keys) => keys ?? { key: "second" });

    expect(after).toEqual({ key: "first" });
    expect(JSON.parse(blobs.get("keys.json")!.body)).toEqual({ key: "first" });
  });

  it("writes nothing when the change leaves the value as it is", async () => {
    blob.store("plan.json", JSON.stringify({ done: 1 }));
    const etag = blobs.get("plan.json")!.etag;

    expect(await store.changeJson("plan.json", () => undefined)).toEqual({ done: 1 });
    expect(blobs.get("plan.json")!.etag).toBe(etag);
  });
});

describe("claim", () => {
  afterEach(() => vi.useRealTimers());

  it("gives a turn to one of two that ask at the same moment", async () => {
    const [first, second] = await Promise.all([store.claim("traum-a", 200), store.claim("traum-a", 200)]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
  });

  it("does not hold up another name", async () => {
    expect(await store.claim("traum-a", 200)).not.toBeNull();
    expect(await store.claim("traum-b", 200)).not.toBeNull();
  });

  it("is free again once it was given back", async () => {
    const release = await store.claim("traum-a", 200);
    expect(await store.claim("traum-a", 200)).toBeNull();
    await release!();
    expect(await store.claim("traum-a", 200)).not.toBeNull();
  });

  it("leaves nothing behind once every turn was given back", async () => {
    const first = await store.claim("traum-a", 200);
    const second = await store.claim("traum-b", 200);
    await first!();
    await second!();
    expect(JSON.parse(blobs.get("laeuft.json")!.body)).toEqual({});
  });

  it("passes on when its holder never gave it back: a request may be cut off half way", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const stale = await store.claim("traum-a", 200);
    vi.advanceTimersByTime(199_000);
    expect(await store.claim("traum-a", 200)).toBeNull();
    vi.advanceTimersByTime(2_000);
    expect(await store.claim("traum-a", 200)).not.toBeNull();
    // Given back late, it must not take the turn away from the one who holds it now.
    await stale!();
    expect(await store.claim("traum-a", 200)).toBeNull();
  });
});
