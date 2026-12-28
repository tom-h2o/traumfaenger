import { describe, expect, it } from "vitest";
import { compareNights, monthLines, monthName, outcomeLine, progressByMonth } from "@/lib/progress";
import { dream, night } from "../factories";

const dreams = [
  dream({ date: "2026-12-09", title: "a", clarity: 3, lucid: false }),
  dream({ date: "2026-12-13", title: "b", clarity: 2, lucid: true }),
  dream({ date: "2026-12-13", title: "c", clarity: null, lucid: true }),
  // A night note alone is not a dream.
  dream({ date: "2026-12-14", nightNote: "nur geflüstert" }),
  dream({ date: "2027-01-02", title: "d", clarity: 3 }),
  dream({ date: "", title: "ohne Datum" }),
];
const nights = [
  night({ date: "2026-12-13", remembered: true, intention: "Heute Nacht fliege ich.", exercise: "MILD" }),
  night({ date: "2026-12-14", remembered: false, exercise: "keine" }),
  night({ date: "2026-12-15", remembered: null, exercise: "SSILD" }),
  night({ date: "2027-01-02", remembered: true }),
  night({ date: "kaputt", remembered: true }),
];

describe("progressByMonth", () => {
  it("counts dreams, lucid dreams, known nights and clarity per month, newest first", () => {
    expect(progressByMonth(dreams, nights)).toEqual([
      { month: "2027-01", dreams: 1, lucid: 0, nights: 1, remembered: 1, clarity: 3 },
      { month: "2026-12", dreams: 3, lucid: 2, nights: 2, remembered: 1, clarity: 2.5 },
    ]);
  });

  it("shows no month that only has a night note", () => {
    expect(progressByMonth([dream({ date: "2026-11-03", nightNote: "x" })], [])).toEqual([]);
  });

  it("shows a month that only has a known night", () => {
    expect(progressByMonth([], [night({ date: "2026-11-03", remembered: false })])).toEqual([
      { month: "2026-11", dreams: 0, lucid: 0, nights: 1, remembered: 0, clarity: null },
    ]);
  });
});

describe("compareNights", () => {
  it("compares known nights by practice and by intention, a lucid night counted once", () => {
    expect(compareNights(dreams, nights)).toEqual({
      exercise: {
        none: { nights: 2, remembered: 1, lucid: 0 },
        MILD: { nights: 1, remembered: 1, lucid: 1 },
        SSILD: { nights: 0, remembered: 0, lucid: 0 },
      },
      intention: {
        with: { nights: 1, remembered: 1, lucid: 1 },
        without: { nights: 2, remembered: 1, lucid: 0 },
      },
    });
  });
});

describe("monthName", () => {
  it("names the month in German", () => {
    expect(monthName("2026-12")).toBe("Dezember 2026");
  });
});

describe("monthLines", () => {
  it("writes dreams, recall and clarity", () => {
    expect(monthLines({ month: "2026-12", dreams: 8, lucid: 0, nights: 8, remembered: 6, clarity: 2.6667 })).toEqual([
      "8 Träume · 0 luzid",
      "Erinnert in 6 von 8 Nächten",
      "Klarheit im Schnitt 2,7 von 5",
    ]);
  });

  it("leaves out what is not known", () => {
    expect(monthLines({ month: "2026-12", dreams: 1, lucid: 1, nights: 0, remembered: 0, clarity: null })).toEqual([
      "1 Traum · 1 luzid",
    ]);
    expect(monthLines({ month: "2026-12", dreams: 0, lucid: 0, nights: 1, remembered: 1, clarity: null })).toEqual([
      "0 Träume · 0 luzid",
      "Erinnert in 1 von 1 Nacht",
    ]);
  });

  it("keeps a whole number's decimal place", () => {
    expect(monthLines({ month: "2026-12", dreams: 1, lucid: 0, nights: 0, remembered: 0, clarity: 3 })[1]).toBe(
      "Klarheit im Schnitt 3,0 von 5",
    );
  });
});

describe("outcomeLine", () => {
  it("says so when there is no such night", () => {
    expect(outcomeLine({ nights: 0, remembered: 0, lucid: 0 })).toBe("noch keine Nacht");
  });

  it("only counts below five nights", () => {
    expect(outcomeLine({ nights: 1, remembered: 1, lucid: 0 })).toBe("1 Nacht · 1 erinnert · 0 luzid");
    expect(outcomeLine({ nights: 4, remembered: 2, lucid: 0 })).toBe("4 Nächte · 2 erinnert · 0 luzid");
  });

  it("adds the share from five nights on", () => {
    expect(outcomeLine({ nights: 5, remembered: 5, lucid: 0 })).toBe("5 Nächte · 5 erinnert (100\u00a0%) · 0 luzid (0\u00a0%)");
    expect(outcomeLine({ nights: 8, remembered: 6, lucid: 1 })).toBe("8 Nächte · 6 erinnert (75\u00a0%) · 1 luzid (13\u00a0%)");
  });
});
