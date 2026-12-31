import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dream } from "../../factories";
import { freshData } from "../../server";

/** How often the fake model was asked to open a review. */
let openings = 0;

vi.mock("@/lib/server/ai", () => ({
  weekOpening: vi.fn(async () => {
    openings += 1;
    return { summary: `Auftakt ${openings}`, exercise: "", question: `Frage ${openings}` };
  }),
  weekEnding: vi.fn(async () => ({ closing: "Schlusswort", nextSign: "" })),
}));

type Weeks = typeof import("@/lib/server/weeks");
type Journal = typeof import("@/lib/server/journal");

/** A Monday. */
const START = "2026-12-14";
let weeks: Weeks;
let journal: Journal;

beforeEach(async () => {
  openings = 0;
  await freshData();
  journal = await import("@/lib/server/journal");
  weeks = await import("@/lib/server/weeks");
  await journal.saveDream(dream({ id: "a", date: "2026-12-15", title: "Vogel", summary: "Ein Vogel.", transcript: "Vogel." }));
});

afterEach(() => vi.restoreAllMocks());

describe("startWeek", () => {
  it("keeps a finished review when it is begun again from a page that is out of date", async () => {
    await weeks.startWeek(START);
    const done = await weeks.finishWeek(START, "Der Vogel.");

    expect(await weeks.startWeek(START)).toEqual(done);

    const [stored] = await journal.listWeeks();
    expect(stored).toMatchObject({ answer: "Der Vogel.", closing: "Schlusswort" });
    expect(openings).toBe(1);
  });

  it("goes on with a review that was begun and not answered yet, without writing it anew", async () => {
    const begun = await weeks.startWeek(START);

    expect(await weeks.startWeek(START)).toEqual(begun);
    expect(openings).toBe(1);
  });
});
