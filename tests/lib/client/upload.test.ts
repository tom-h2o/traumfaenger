import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/client/api";
import { uploadWaiting } from "@/lib/client/dreams";
import { enqueue, queued, type QueuedRecording } from "@/lib/client/queue";

const DATE = "2026-12-17";

/** What the fake speech recognition hears in each recording, by its content. */
let heard: Record<string, string | number>;
/** The status each save endpoint answers with. */
let status: Record<string, number>;
/** Every JSON body sent, by path. */
let sent: Record<string, unknown[]>;

const answer = (body: unknown, code = 200) => new Response(JSON.stringify(body), { status: code });

async function route(url: string, init: RequestInit): Promise<Response> {
  const path = url.split("?")[0];
  if (path === "/api/transcribe") {
    const said = heard[await (init.body as Blob).text()];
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
