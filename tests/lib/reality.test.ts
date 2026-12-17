import { describe, expect, it } from "vitest";
import { berlinClock, due, FROM, GAP, LATE, pickText, planDay, REMINDERS, UNTIL, type DayPlan } from "@/lib/reality";

/** A repeatable source of chance. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    return state / 2 ** 31;
  };
}

describe("planDay", () => {
  it("plans three times inside the window, apart from each other", () => {
    for (let seed = 1; seed < 300; seed++) {
      const times = planDay(seeded(seed));
      expect(times).toHaveLength(3);
      expect(Math.min(...times)).toBeGreaterThanOrEqual(FROM);
      expect(Math.max(...times)).toBeLessThanOrEqual(UNTIL);
      expect(times[1] - times[0]).toBeGreaterThanOrEqual(GAP);
      expect(times[2] - times[1]).toBeGreaterThanOrEqual(GAP);
    }
  });

  it("does not plan the same day twice", () => {
    const plans = new Set(Array.from({ length: 50 }, (_, seed) => planDay(seeded(seed + 1)).join()));
    expect(plans.size).toBeGreaterThan(40);
  });

  it("still plans evenly when chance never fits", () => {
    expect(planDay(() => 0)).toHaveLength(3);
  });
});

describe("due", () => {
  const plan: DayPlan = { date: "2026-12-17", times: [600, 800, 1000], done: [], last: -1 };

  it("sends nothing before the first time", () => {
    expect(due(plan, 599)).toEqual({ send: false, done: [] });
  });

  it("sends once a time has come", () => {
    expect(due(plan, 610)).toEqual({ send: true, done: [600] });
  });

  it("does not send a time twice", () => {
    expect(due({ ...plan, done: [600] }, 640)).toEqual({ send: false, done: [600] });
  });

  it("sends one check, not a burst, when several are due", () => {
    expect(due(plan, 820)).toEqual({ send: true, done: [600, 800] });
  });

  it("drops a check found too late", () => {
    expect(due(plan, 600 + LATE + 1)).toEqual({ send: false, done: [600] });
  });
});

describe("pickText", () => {
  it("never repeats the last text", () => {
    for (let last = 0; last < REMINDERS.length; last++) {
      for (const chance of [0, 0.3, 0.999]) {
        const next = pickText(last, () => chance);
        expect(next).not.toBe(last);
        expect(next).toBeGreaterThanOrEqual(0);
        expect(next).toBeLessThan(REMINDERS.length);
      }
    }
  });

  it("can pick any text at first", () => {
    expect(pickText(-1, () => 0)).toBe(0);
    expect(pickText(-1, () => 0.999)).toBe(REMINDERS.length - 1);
  });
});

describe("berlinClock", () => {
  it("follows Berlin, summer and winter", () => {
    expect(berlinClock(new Date("2026-12-17T08:30:00Z"))).toEqual({ date: "2026-12-17", minutes: 9 * 60 + 30 });
    expect(berlinClock(new Date("2026-07-01T07:00:00Z"))).toEqual({ date: "2026-07-01", minutes: 9 * 60 });
    expect(berlinClock(new Date("2026-12-31T23:30:00Z"))).toEqual({ date: "2027-01-01", minutes: 30 });
  });
});
