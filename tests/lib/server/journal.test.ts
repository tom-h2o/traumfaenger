import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dream } from "../../factories";
import { freshData } from "../../server";

type Journal = typeof import("@/lib/server/journal");

const DATE = "2026-12-17";
let journal: Journal;

beforeEach(async () => {
  await freshData();
  journal = await import("@/lib/server/journal");
});

afterEach(() => vi.restoreAllMocks());

const told = (overrides = {}) =>
  dream({
    id: "a",
    date: DATE,
    createdAt: "2026-12-17T06:50:00.000Z",
    title: "Vogel",
    summary: "Ein Vogel.",
    transcript: "Da war ein Vogel.",
    ...overrides,
  });

describe("saveDream", () => {
  it("updates instead of duplicating when the same save is retried", async () => {
    await journal.saveDream(told());
    await journal.saveDream(told());
    expect(await journal.listDreams()).toHaveLength(1);
  });

  it("keeps an interpretation and picture saved in between", async () => {
    await journal.saveDream(told());
    await journal.updateDream("a", { interpretation: "D", imageUrl: "/api/image?id=x" });
    await journal.saveDream(told());

    const [stored] = await journal.listDreams();
    expect(stored.interpretation).toBe("D");
    expect(stored.imageUrl).toBe("/api/image?id=x");
  });

  it("completes that night's whispered note instead of adding a row", async () => {
    await journal.addNightNote({ id: "note", date: DATE, text: "Boot" });
    await journal.saveDream(told({ id: "b" }), { takeNightNote: true });

    const dreams = await journal.listDreams();
    expect(dreams).toHaveLength(1);
    expect(dreams[0]).toMatchObject({ id: "b", nightNote: "Boot", title: "Vogel" });
  });

  it("leaves the night note alone without takeNightNote", async () => {
    await journal.addNightNote({ id: "note", date: DATE, text: "Boot" });
    await journal.saveDream(told({ id: "b" }));
    expect(await journal.listDreams()).toHaveLength(2);
  });
});

describe("addNightNote", () => {
  it("keeps the same words once and adds new ones on a new line", async () => {
    await journal.addNightNote({ id: "n1", date: DATE, text: "Boot" });
    await journal.addNightNote({ id: "n2", date: DATE, text: "Boot" });
    expect((await journal.listDreams())[0].nightNote).toBe("Boot");

    await journal.addNightNote({ id: "n3", date: DATE, text: "Sturm" });
    const dreams = await journal.listDreams();
    expect(dreams).toHaveLength(1);
    expect(dreams[0].nightNote).toBe("Boot\nSturm");
  });

  it("does not add the note again when a whisper is sent after the morning took it over", async () => {
    await journal.addNightNote({ id: "n1", date: DATE, text: "Boot" });
    await journal.saveDream(told({ id: "b" }), { takeNightNote: true });

    await journal.addNightNote({ id: "n1", date: DATE, text: "Boot" });

    const dreams = await journal.listDreams();
    expect(dreams).toHaveLength(1);
    expect(dreams[0]).toMatchObject({ id: "b", nightNote: "Boot" });
  });

  it("still keeps a new whisper after the morning", async () => {
    await journal.addNightNote({ id: "n1", date: DATE, text: "Boot" });
    await journal.saveDream(told({ id: "b" }), { takeNightNote: true });

    await journal.addNightNote({ id: "n2", date: DATE, text: "Sturm" });

    const notes = (await journal.listDreams()).map((dream) => dream.nightNote).sort();
    expect(notes).toEqual(["Boot", "Sturm"]);
  });

  it("keeps a short note that is part of a longer one", async () => {
    await journal.addNightNote({ id: "n1", date: DATE, text: "Hundehütte" });
    await journal.addNightNote({ id: "n2", date: DATE, text: "Hund" });
    await journal.saveDream(told({ id: "b" }), { takeNightNote: true });

    await journal.addNightNote({ id: "n3", date: DATE, text: "Hütte" });

    const notes = (await journal.listDreams()).map((dream) => dream.nightNote).sort();
    expect(notes).toEqual(["Hundehütte\nHund", "Hütte"]);
  });

});

describe("nights", () => {
  it("never turns a remembered night into a forgotten one", async () => {
    await journal.setNight(DATE, { remembered: true });
    await journal.setNight(DATE, { remembered: false });
    expect((await journal.listNights())[0].remembered).toBe(true);
  });

  it("removes the night once its only dream is deleted", async () => {
    await journal.saveDream(told());
    await journal.setNight(DATE, { remembered: true });

    await journal.deleteDream("a");

    expect(await journal.listDreams()).toEqual([]);
    expect(await journal.listNights()).toEqual([]);
  });

  it("keeps the night as remembered while another dream of it remains", async () => {
    await journal.saveDream(told());
    await journal.saveDream(told({ id: "b" }));
    await journal.setNight(DATE, { remembered: true });

    await journal.deleteDream("a");

    expect((await journal.listNights())[0].remembered).toBe(true);
  });

  it("clears the evening but keeps the night practice", async () => {
    await journal.setNight(DATE, { intention: "Fliegen", dayNote: "Tag", exercise: "MILD" });

    expect(await journal.clearNight(DATE, "abend")).toBe(true);

    expect(await journal.listNights()).toEqual([
      { date: DATE, remembered: null, intention: "", dayNote: "", exercise: "MILD", backAsleepQuickly: null },
    ]);
  });

  it("says so when the night is unknown", async () => {
    expect(await journal.clearNight(DATE, "abend")).toBe(false);
  });
});

describe("two requests at the same moment", () => {
  it("store a dream once", async () => {
    await Promise.all([journal.saveDream(told()), journal.saveDream(told())]);
    expect(await journal.listDreams()).toHaveLength(1);
  });

  it("keep the same whisper once", async () => {
    const whisper = { id: "n", date: DATE, text: "Boot" };
    await Promise.all([journal.addNightNote(whisper), journal.addNightNote(whisper)]);
    expect((await journal.listDreams()).map((dream) => dream.nightNote)).toEqual(["Boot"]);
  });

  it("note a night once, with what both know about it", async () => {
    await Promise.all([journal.setNight(DATE, { remembered: true }), journal.setNight(DATE, { exercise: "MILD" })]);
    expect(await journal.listNights()).toMatchObject([{ date: DATE, remembered: true, exercise: "MILD" }]);
  });

  it("still store the dream when the turn cannot be taken", async () => {
    const store = await import("@/lib/server/store");
    vi.spyOn(store, "claim").mockRejectedValue(new Error("Speicher nicht erreichbar"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await journal.saveDream(told());
    expect(await journal.listDreams()).toHaveLength(1);
  });
});
