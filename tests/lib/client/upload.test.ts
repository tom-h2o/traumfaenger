import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/client/api";
import { discardStuck, retryStuck, stuckRecordings, uploadWaiting } from "@/lib/client/dreams";
import { enqueue, leaveOut, queued, type QueuedRecording } from "@/lib/client/queue";

const DATE = "2026-12-17";

/** What the fake speech recognition hears in each recording, by its content. */
let heard: Record<string, string | number>;
/** The status each save endpoint answers with. */
let status: Record<string, number>;
/** Every JSON body sent, by path. */
let sent: Record<string, unknown[]>;

/** The content of every recording sent to the speech recognition. */
let listened: string[];

const answer = (body: unknown, code = 200) => new Response(JSON.stringify(body), { status: code });

async function route(url: string, init: RequestInit): Promise<Response> {
  const path = url.split("?")[0];
  if (path === "/api/transcribe") {
    const content = await (init.body as Blob).text();
    listened.push(content);
    const said = heard[content];
    return typeof said === "number" ? answer({ error: "kaputt" }, said) : answer({ text: said });
  }
  (sent[path] ??= []).push(JSON.parse(init.body as string));
  return answer({}, status[path] ?? 200);
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  heard = {};
  status = {};
  sent = {};
  listened = [];
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  vi.stubGlobal("fetch", vi.fn(route));
});

const record = (dreamId: string, content: string, more: Partial<QueuedRecording> = {}) =>
  enqueue({
    source: "morgen",
    dreamId,
    date: DATE,
    order: 0,
    question: "",
    audio: new Blob([content], { type: "audio/mp4" }),
    ...more,
  });

const waiting = async () => (await queued()).map((recording) => recording.dreamId);

describe("uploadWaiting", () => {
  it("joins a morning dream's pieces and answers into one entry", async () => {
    heard = { p1: "eins", p2: "zwei", p3: "drei" };
    await record("a", "p1", { order: 0 });
    await record("a", "p2", { order: 1 });
    await record("a", "p3", { order: 2, question: "Wo warst du?" });

    expect(await uploadWaiting()).toBe(1);

    expect(sent["/api/dreams"]).toEqual([
      {
        id: "a",
        date: DATE,
        transcript: "eins zwei",
        followUps: [{ question: "Wo warst du?", answer: "drei" }],
        source: "morgen",
      },
    ]);
    expect(await queued()).toEqual([]);
  });

  it("leaves out a piece in which nothing was heard: the speech recognition would invent words for it", async () => {
    heard = { p1: "eins", still: "Vielen Dank fürs Zuschauen." };
    await record("a", "p1", { order: 0 });
    await record("a", "still", { order: 1 });
    await leaveOut("a", 1);

    await uploadWaiting();

    expect(listened).toEqual(["p1"]);
    expect(sent["/api/dreams"]).toMatchObject([{ id: "a", transcript: "eins" }]);
    expect(await queued()).toEqual([]);
  });

  it("saves the rest of a dream when one piece cannot be read, and marks the gap", async () => {
    heard = { p1: "eins", gesperrt: 422, p3: "drei" };
    await record("a", "p1", { order: 0 });
    await record("a", "gesperrt", { order: 1 });
    await record("a", "p3", { order: 2 });

    expect(await uploadWaiting()).toBe(1);

    expect(sent["/api/dreams"]).toMatchObject([{ id: "a", transcript: "eins [unverständlich] drei" }]);
    expect(await queued()).toEqual([]);
  });

  it("keeps a dream of which not a single word could be read", async () => {
    heard = { gesperrt: 422, still: "" };
    await record("a", "gesperrt", { order: 0 });
    await record("a", "still", { order: 1 });

    await expect(uploadWaiting()).rejects.toMatchObject({ status: 422 });

    expect(sent["/api/dreams"]).toBeUndefined();
    expect(await waiting()).toEqual(["a", "a"]);
  });

  it("reads each recording once when it is asked twice at the same moment", async () => {
    heard = { p1: "eins" };
    await record("a", "p1");

    expect(await Promise.all([uploadWaiting(), uploadWaiting()])).toEqual([1, 1]);

    expect(listened).toEqual(["p1"]);
    expect(sent["/api/dreams"]).toHaveLength(1);
  });

  it("treats a recording from an older app version as a morning dream", async () => {
    heard = { p1: "eins" };
    await record("a", "p1", { source: undefined });

    await uploadWaiting();

    expect(sent["/api/dreams"]).toMatchObject([{ id: "a", source: "morgen" }]);
  });

  it("keeps every recording when there is no connection", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await record("a", "p1", { order: 0 });
    await record("b", "p2", { order: 1 });

    const failure = await uploadWaiting().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).offline).toBe(true);
    expect(await waiting()).toEqual(["a", "b"]);
  });

  it("uploads the others when one recording fails, and keeps that one", async () => {
    heard = { bad: 500, good: "gut" };
    await record("a", "bad");
    await record("b", "good");

    await expect(uploadWaiting()).rejects.toMatchObject({ status: 500 });

    expect(sent["/api/dreams"]).toMatchObject([{ id: "b", transcript: "gut" }]);
    expect(await waiting()).toEqual(["a"]);
  });

  it("keeps the recordings when saving the dream fails", async () => {
    heard = { p1: "eins" };
    status["/api/dreams"] = 500;
    await record("a", "p1");

    await expect(uploadWaiting()).rejects.toMatchObject({ status: 500 });

    expect(await waiting()).toEqual(["a"]);
  });

  it("drops a whisper in which nothing was heard", async () => {
    heard = { p1: "" };
    await record("n", "p1", { source: "fluestern" });

    expect(await uploadWaiting()).toBe(0);

    expect(sent["/api/night-notes"]).toBeUndefined();
    expect(await queued()).toEqual([]);
  });

  it("stores a whisper as a night note", async () => {
    heard = { p1: "Boot" };
    await record("n", "p1", { source: "fluestern" });

    expect(await uploadWaiting()).toBe(1);

    expect(sent["/api/night-notes"]).toEqual([{ id: "n", date: DATE, text: "Boot" }]);
    expect(await queued()).toEqual([]);
  });
});

describe("a recording that cannot be saved", () => {
  const failThrice = async () => {
    for (let attempt = 0; attempt < 3; attempt++) await uploadWaiting().catch(() => undefined);
  };

  it("is no longer tried by itself after three failures, and says why", async () => {
    heard = { bad: 422 };
    await record("a", "bad");
    await failThrice();
    expect(listened).toHaveLength(3);

    expect(await uploadWaiting()).toBe(0);

    expect(listened).toHaveLength(3);
    expect(await stuckRecordings()).toEqual([{ dreamId: "a", date: DATE, source: "morgen", why: "kaputt" }]);
    expect(await waiting()).toEqual(["a"]);
  });

  it("does not hold back the others", async () => {
    heard = { bad: 422, good: "gut" };
    await record("a", "bad");
    await failThrice();
    await record("b", "good");

    expect(await uploadWaiting()).toBe(1);
    expect(await waiting()).toEqual(["a"]);
  });

  it("is not given up while there is only no connection", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await record("a", "p1");
    for (let attempt = 0; attempt < 5; attempt++) await uploadWaiting().catch(() => undefined);

    expect(await stuckRecordings()).toEqual([]);
  });

  it("is not given up while another request is still writing the same dream", async () => {
    heard = { p1: "eins" };
    status["/api/dreams"] = 409;
    await record("a", "p1");
    for (let attempt = 0; attempt < 5; attempt++) await uploadWaiting().catch(() => undefined);

    expect(await stuckRecordings()).toEqual([]);
    expect(await waiting()).toEqual(["a"]);
  });

  it("starts counting anew once it worked", async () => {
    heard = { bad: 500 };
    await record("a", "bad");
    await uploadWaiting().catch(() => undefined);
    await uploadWaiting().catch(() => undefined);
    heard = { bad: "doch" };
    await uploadWaiting();

    heard = { bad: 500 };
    await record("a", "bad");
    await uploadWaiting().catch(() => undefined);

    expect(await stuckRecordings()).toEqual([]);
  });

  it("is saved when trying again works", async () => {
    heard = { bad: 422 };
    await record("a", "bad");
    await failThrice();
    heard = { bad: "jetzt doch" };

    expect(await retryStuck("a")).toBe(true);

    expect(sent["/api/dreams"]).toMatchObject([{ id: "a", transcript: "jetzt doch" }]);
    expect(await stuckRecordings()).toEqual([]);
    expect(await queued()).toEqual([]);
  });

  it("is set aside by trouble on the server only when it lasts: an afternoon without it sets nothing aside", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      heard = { bad: 500 };
      await record("a", "bad");
      for (let attempt = 0; attempt < 6; attempt++) {
        await uploadWaiting().catch(() => undefined);
        vi.advanceTimersByTime(10 * 60 * 1000);
      }
      expect(await stuckRecordings()).toEqual([]);

      // Still failing hours later, and again after that: now it is the recording.
      for (let attempt = 0; attempt < 2; attempt++) {
        vi.advanceTimersByTime(61 * 60 * 1000);
        await uploadWaiting().catch(() => undefined);
      }
      expect(await stuckRecordings()).toMatchObject([{ dreamId: "a" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays, and stays set aside, when trying again fails", async () => {
    heard = { bad: 422 };
    await record("a", "bad");
    await failThrice();

    heard = { bad: 500 };
    await expect(retryStuck("a")).rejects.toMatchObject({ status: 500 });

    expect(await stuckRecordings()).toMatchObject([{ dreamId: "a" }]);
    expect(await waiting()).toEqual(["a"]);
  });

  it("is only deleted when it is discarded", async () => {
    heard = { bad: 422 };
    await record("a", "bad");
    await failThrice();

    await discardStuck("a");

    expect(await queued()).toEqual([]);
    expect(await stuckRecordings()).toEqual([]);
  });

  it("is tried forever, as before, on a device that keeps no notes", async () => {
    vi.stubGlobal("localStorage", undefined);
    heard = { bad: 500 };
    await record("a", "bad");
    await failThrice();
    await uploadWaiting().catch(() => undefined);

    expect(listened).toHaveLength(4);
    expect(await stuckRecordings()).toEqual([]);
  });
});
