import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listenForSpeech, speechDetector, whenQuiet, type Verdict } from "@/lib/client/quiet";

/** Plays loudness readings to the watch, one reading per 100 ms tick. */
function play(readings: number[]) {
  let index = 0;
  const level = () => readings[Math.min(index, readings.length - 1)];
  const verdicts: Verdict[] = [];
  const stop = whenQuiet(level, { quiet: 2, unheard: 10, limit: 60 }, (verdict) => verdicts.push(verdict));
  for (let i = 0; i < readings.length; i++) {
    vi.advanceTimersByTime(100);
    index += 1;
  }
  stop();
  return verdicts;
}

const ticks = (seconds: number, loudness: number) => Array<number>(seconds * 10).fill(loudness);

describe("whenQuiet", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ends quietly after clear speech followed by silence", () => {
    const verdicts = play([...ticks(1, 0.02), ...ticks(2, 0.5), ...ticks(3, 0.02)]);
    expect(verdicts).toEqual([{ heard: true, reason: "quiet" }]);
  });

  it("is unsure when only the room is heard", () => {
    const verdicts = play(ticks(11, 0.05));
    expect(verdicts).toEqual([{ heard: false, reason: "unsure" }]);
  });

  it("ends after plain silence when speech is known from before", () => {
    const verdicts: Verdict[] = [];
    whenQuiet(() => 0.02, { quiet: 2, unheard: 10, limit: 60, heard: 0 }, (verdict) => verdicts.push(verdict));
    vi.advanceTimersByTime(2100);
    expect(verdicts).toEqual([{ heard: true, reason: "quiet" }]);
  });

  it("does not take a single click for speech", () => {
    const verdicts = play([...ticks(1, 0.02), 0.6, ...ticks(10, 0.02)]);
    expect(verdicts).toEqual([{ heard: false, reason: "unsure" }]);
  });
});

describe("speechDetector", () => {
  it("hears speech that rises above the room and holds", () => {
    const speaking = speechDetector();
    const heard = [...ticks(1, 0.03), ...ticks(1, 0.4)].map(speaking);
    expect(heard.slice(0, 10).some(Boolean)).toBe(false);
    expect(heard.slice(10).some(Boolean)).toBe(true);
  });

  it("hears nothing in steady room noise or breathing below the floor", () => {
    const speaking = speechDetector();
    expect([...ticks(3, 0.08), ...ticks(2, 0.1)].map(speaking).some(Boolean)).toBe(false);
  });

  it("hears nothing in a single click", () => {
    const speaking = speechDetector();
    expect([...ticks(1, 0.02), 0.7, ...ticks(1, 0.02)].map(speaking).some(Boolean)).toBe(false);
  });
});

describe("listenForSpeech", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Whether speech was noticed while these readings came in. */
  function during(readings: number[]): boolean {
    let index = 0;
    const spoke = listenForSpeech(() => readings[Math.min(index, readings.length - 1)]);
    for (; index < readings.length; index++) vi.advanceTimersByTime(100);
    return spoke();
  }

  it("notices somebody who goes on speaking", () => {
    expect(during([...ticks(1, 0.02), ...ticks(1, 0.5), ...ticks(1, 0.02)])).toBe(true);
  });

  it("notices nothing in silence or a single click", () => {
    expect(during(ticks(2, 0.02))).toBe(false);
    expect(during([...ticks(1, 0.02), 0.6, ...ticks(1, 0.02)])).toBe(false);
  });

  it("stops listening once asked", () => {
    const level = vi.fn(() => 0.02);
    listenForSpeech(level)();
    vi.advanceTimersByTime(1000);
    expect(level).not.toHaveBeenCalled();
  });
});
