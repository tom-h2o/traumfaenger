import { describe, expect, it } from "vitest";
import { HeardLog } from "@/lib/client/heard";

const ticks = (seconds: number, loudness: number) => Array<number>(seconds * 10).fill(loudness);

/** Records one piece with the given loudness readings and files it. */
function piece(log: HeardLog, readings: number[]): Blob {
  const open = log.begin();
  readings.forEach((loudness) => log.listen(loudness));
  const audio = new Blob([String(Math.random())], { type: "audio/mp4" });
  log.file(open, audio);
  return audio;
}

describe("HeardLog", () => {
  it("never calls a piece silent while the microphone has not proved it hears speech", () => {
    const log = new HeardLog();
    expect(log.silent(piece(log, ticks(5, 0.02)))).toBe(false);
  });

  it("calls a piece of room noise silent once speech was heard before it", () => {
    const log = new HeardLog();
    // As in the app: the piece is cut only after the silence watch has heard seconds of quiet.
    const told = piece(log, [...ticks(1, 0.02), ...ticks(3, 0.5), ...ticks(6, 0.02)]);
    const tail = piece(log, ticks(4, 0.02));
    expect(log.silent(told)).toBe(false);
    expect(log.silent(tail)).toBe(true);
  });

  it("keeps the next piece when speech runs on across the cut", () => {
    const log = new HeardLog();
    piece(log, [...ticks(1, 0.02), ...ticks(3, 0.5)]);
    expect(log.silent(piece(log, ticks(4, 0.02)))).toBe(false);
  });

  it("keeps a piece with soft murmuring that the silence watch would not count as speech", () => {
    const log = new HeardLog();
    piece(log, [...ticks(1, 0.02), ...ticks(3, 0.5)]);
    const murmur = piece(log, [...ticks(1, 0.02), ...ticks(1, 0.09), ...ticks(1, 0.02)]);
    expect(log.silent(murmur)).toBe(false);
  });

  it("does not call a piece silent when speech is only heard after it", () => {
    const log = new HeardLog();
    const before = piece(log, ticks(2, 0.02));
    piece(log, ticks(2, 0.5));
    expect(log.silent(before)).toBe(false);
  });

  it("knows nothing about a recording it did not file", () => {
    expect(new HeardLog().silent(new Blob(["x"]))).toBe(false);
  });
});
