import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshData } from "../../server";

const sent: { endpoint: string; body: { title: string; body: string } }[] = [];
let gone = new Set<string>();

vi.mock("web-push", () => {
  class WebPushError extends Error {
    constructor(
      message: string,
      public statusCode: number,
    ) {
      super(message);
    }
  }
  const sendNotification = vi.fn(async (device: { endpoint: string }, payload: string) => {
    if (gone.has(device.endpoint)) throw new WebPushError("gone", 410);
    sent.push({ endpoint: device.endpoint, body: JSON.parse(payload) });
  });
  const generateVAPIDKeys = () => ({ publicKey: "public", privateKey: "private" });
  return { sendNotification, generateVAPIDKeys, WebPushError };
});

type Push = typeof import("@/lib/server/push");
let push: Push;

const device = (endpoint: string) => ({ endpoint, keys: { p256dh: "p", auth: "a" } });
/** A time in Berlin in winter, as a moment. */
const berlin = (hours: number, minutes = 0) => new Date(Date.UTC(2026, 11, 17, hours - 1, minutes));

beforeEach(async () => {
  sent.length = 0;
  gone = new Set();
  await freshData();
  push = await import("@/lib/server/push");
});

afterEach(() => vi.restoreAllMocks());

describe("realityCheckTick", () => {
  it("does nothing without a device", async () => {
    expect(await push.realityCheckTick(berlin(12))).toBe("nobody");
  });

  it("sends exactly three checks over a day, each once", async () => {
    await push.addDevice(device("https://push.test/a"));
    for (let minutes = 9 * 60; minutes < 21 * 60; minutes += 15) {
      await push.realityCheckTick(berlin(0, minutes));
      await push.realityCheckTick(berlin(0, minutes)); // delivered twice
    }
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((message) => message.body.body)).size).toBeGreaterThan(1);
    expect(sent.every((message) => message.body.title === "Realitätscheck")).toBe(true);
  });

  it("sends once when the same run arrives twice at the same time", async () => {
    await push.addDevice(device("https://push.test/a"));
    for (let minutes = 9 * 60; minutes < 21 * 60; minutes += 15) {
      await Promise.all([push.realityCheckTick(berlin(0, minutes)), push.realityCheckTick(berlin(0, minutes))]);
    }
    expect(sent).toHaveLength(3);
  });

  it("keeps every device that signs up at the same time", async () => {
    await Promise.all(["a", "b", "c"].map((name) => push.addDevice(device(`https://push.test/${name}`))));
    expect(await push.notify({ title: "T", body: "B" })).toBe(3);
  });

  it("plans the next day afresh", async () => {
    await push.addDevice(device("https://push.test/a"));
    for (let minutes = 9 * 60; minutes < 21 * 60; minutes += 15) await push.realityCheckTick(berlin(0, minutes));
    for (let minutes = 9 * 60; minutes < 21 * 60; minutes += 15) {
      await push.realityCheckTick(new Date(berlin(0, minutes).getTime() + 24 * 3600 * 1000));
    }
    expect(sent).toHaveLength(6);
  });
});

describe("devices", () => {
  it("sends to every device and forgets one its push service no longer knows", async () => {
    await push.addDevice(device("https://push.test/a"));
    await push.addDevice(device("https://push.test/b"));
    gone.add("https://push.test/b");

    expect(await push.notify({ title: "T", body: "B" })).toBe(1);
    gone.clear();
    expect(await push.notify({ title: "T", body: "B" })).toBe(1);
    expect(sent.map((message) => message.endpoint)).toEqual(["https://push.test/a", "https://push.test/a"]);
  });

  it("keeps a device once when it signs up again", async () => {
    await push.addDevice(device("https://push.test/a"));
    await push.addDevice(device("https://push.test/a"));
    expect(await push.notify({ title: "T", body: "B" })).toBe(1);
  });

  it("sends a test to one device only, and can sign it off", async () => {
    await push.addDevice(device("https://push.test/a"));
    await push.addDevice(device("https://push.test/b"));
    expect(await push.notify({ title: "T", body: "B" }, "https://push.test/b")).toBe(1);
    await push.removeDevice("https://push.test/b");
    expect(await push.notify({ title: "T", body: "B" }, "https://push.test/b")).toBe(0);
  });

  it("makes the signing keys once and keeps them", async () => {
    expect(await push.publicKey()).toBe("public");
    expect(await push.publicKey()).toBe("public");
  });
});
