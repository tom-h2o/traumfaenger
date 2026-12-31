import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshData } from "../../server";

/** What the fake model does when asked to write an entry; counted in `written`. */
let write: () => Promise<Record<string, unknown>>;
let written = 0;

vi.mock("@/lib/server/ai", () => ({
  writeEntry: vi.fn(() => {
    written += 1;
    return write();
  }),
}));

type Dreams = typeof import("@/lib/server/dreams");
type Journal = typeof import("@/lib/server/journal");

const entry = {
  title: "Vogel",
  summary: "Ein Vogel flog.",
  people: [],
  places: [],
  feelings: [],
  oddities: [],
  clarity: 3,
  lucid: false,
  imagePrompt: "Ein Vogel",
  relation: "",
};
const told = (more = {}) => ({
  id: "a",
  date: "2026-12-17",
  transcript: "Da war ein Vogel.",
  followUps: [],
  source: "morgen" as const,
  ...more,
});

let dreams: Dreams;
let journal: Journal;

beforeEach(async () => {
  written = 0;
  write = async () => entry;
  await freshData();
  journal = await import("@/lib/server/journal");
  dreams = await import("@/lib/server/dreams");
});

afterEach(() => vi.restoreAllMocks());

describe("keepDream", () => {
  it("writes the entry once when the app sends the same dream twice at the same moment", async () => {
    // Slow enough that the second request arrives while the first is still writing.
    write = () => new Promise((resolve) => setTimeout(() => resolve(entry), 300));

    const both = await Promise.all([dreams.keepDream(told()), dreams.keepDream(told())]);

    expect(written).toBe(1);
    expect(await journal.listDreams()).toHaveLength(1);
    expect(both.map((kept) => kept.fresh).sort()).toEqual([false, true]);
    expect(both.map((kept) => kept.dream.summary)).toEqual(["Ein Vogel flog.", "Ein Vogel flog."]);
    expect(both.every((kept) => kept.complete)).toBe(true);
  });

  it("gives back the stored entry when the same dream arrives again later", async () => {
    await dreams.keepDream(told());
    // The speech recognition may set a comma differently the second time.
    const again = await dreams.keepDream(told({ transcript: "Da war, ein Vogel" }));

    expect(written).toBe(1);
    expect(again).toMatchObject({ fresh: false, complete: true, dream: { transcript: "Da war ein Vogel." } });
  });

  it("writes the entry anew when something else was told under the same ID", async () => {
    await dreams.keepDream(told());
    const again = await dreams.keepDream(told({ transcript: "Da war ein Vogel. Und ein Boot." }));

    expect(written).toBe(2);
    expect(again).toMatchObject({ fresh: true, dream: { transcript: "Da war ein Vogel. Und ein Boot." } });
    expect(await journal.listDreams()).toHaveLength(1);
  });

  it("stores what was said when the entry cannot be written, and tries again the next time", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    write = () => Promise.reject(new Error("überlastet"));
    const first = await dreams.keepDream(told());
    expect(first).toMatchObject({ fresh: true, complete: false, dream: { summary: "", transcript: "Da war ein Vogel." } });

    write = async () => entry;
    const second = await dreams.keepDream(told());

    expect(second).toMatchObject({ fresh: true, complete: true, dream: { summary: "Ein Vogel flog." } });
    expect(await journal.listDreams()).toHaveLength(1);
  });

  it("marks the night as remembered", async () => {
    await dreams.keepDream(told());
    expect(await journal.listNights()).toMatchObject([{ date: "2026-12-17", remembered: true }]);
  });

  it("marks the night when the dream arrives again after a save that was cut off half way", async () => {
    await dreams.keepDream(told());
    // As if the first request had ended right after the dream's row was written.
    await journal.clearNight("2026-12-17", "erinnert");
    expect(await journal.listNights()).toEqual([]);

    await dreams.keepDream(told());

    expect(written).toBe(1);
    expect(await journal.listNights()).toMatchObject([{ date: "2026-12-17", remembered: true }]);
  });

  it("says that the dream is being written when the other request takes too long", async () => {
    const store = await import("@/lib/server/store");
    await store.claim("traum-a", 200);

    await expect(dreams.keepDream(told(), { patience: 0 })).rejects.toMatchObject({ status: 409 });

    expect(written).toBe(0);
  });

  it("stores the dream all the same when the turn cannot be checked", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const store = await import("@/lib/server/store");
    vi.spyOn(store, "claim").mockRejectedValue(new Error("Speicher nicht erreichbar"));

    expect(await dreams.keepDream(told())).toMatchObject({ fresh: true, complete: true });
  });
});
