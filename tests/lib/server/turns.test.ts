import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshData } from "../../server";

type Turns = typeof import("@/lib/server/turns");
type Store = typeof import("@/lib/server/store");

let turns: Turns;
let store: Store;

beforeEach(async () => {
  await freshData();
  store = await import("@/lib/server/store");
  turns = await import("@/lib/server/turns");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("alone", () => {
  it("lets the second wait until the first is done", async () => {
    const order: string[] = [];
    const slow = turns.alone("x", async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      order.push("first");
    });
    const next = turns.alone("x", async () => void order.push("second"));
    await Promise.all([slow, next]);
    expect(order).toEqual(["first", "second"]);
  });

  it("does the work without a turn when the store does not answer, instead of waiting for it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(store, "claim").mockReturnValue(new Promise(() => undefined));
    vi.useFakeTimers();

    const done = turns.alone("x", async () => "gespeichert");
    await vi.advanceTimersByTimeAsync(6_000);

    expect(await done).toBe("gespeichert");
  });

  it("does not wait for a store that hangs while the turn is given back", async () => {
    vi.spyOn(store, "claim").mockResolvedValue(() => new Promise(() => undefined));
    vi.useFakeTimers();

    const done = turns.alone("x", async () => "gespeichert");
    await vi.advanceTimersByTimeAsync(6_000);

    expect(await done).toBe("gespeichert");
  });
});

describe("awaitTurn", () => {
  it("says so when someone else still holds the turn after the wait", async () => {
    await store.claim("x", 200);
    expect(await turns.awaitTurn("x", 200, 0)).toBeNull();
  });

  it("gives back a turn that arrives after the wait for the store was given up", async () => {
    const release = vi.fn(async () => undefined);
    let arrive: (value: typeof release) => void = () => undefined;
    vi.spyOn(store, "claim").mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    vi.useFakeTimers();

    const asked = turns.awaitTurn("x", 200, 0).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await asked).toBeInstanceOf(Error);

    arrive(release);
    await vi.advanceTimersByTimeAsync(0);
    expect(release).toHaveBeenCalled();
  });
});

describe("unlessRunning", () => {
  it("does the work once when two ask at the same moment", async () => {
    let done = 0;
    const work = async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      done += 1;
    };
    const ran = await Promise.all([turns.unlessRunning("bild-a", 60, work), turns.unlessRunning("bild-a", 60, work)]);
    expect(done).toBe(1);
    expect(ran.sort()).toEqual([false, true]);
  });

  it("is free again after work that failed", async () => {
    await turns.unlessRunning("bild-a", 60, () => Promise.reject(new Error("kaputt"))).catch(() => undefined);
    expect(await turns.unlessRunning("bild-a", 60, async () => undefined)).toBe(true);
  });
});
