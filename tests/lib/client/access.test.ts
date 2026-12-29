import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";

const PFORTE = "https://login.example";

type Answer = Response | Promise<Response>;
/** What each address answers with, in order; the last answer stays. */
let answers: Record<string, (() => Answer)[]>;
/** Every request that went out: method, address, and body as text. */
let sent: { path: string; body: string }[];

const json = (status: number, body: unknown = {}) => () => Response.json(body, { status });
const empty = (status: number) => () => new Response(null, { status });
const lost = () => Promise.reject(new TypeError("Failed to fetch"));
const never = () => new Promise<Response>(() => undefined);

const person = (role: string) => json(200, { user: { id: "1", name: "Test", role }, pforteUrl: PFORTE });
const EXPIRED = json(401, { error: "no_token" });
const TOKEN = `${PFORTE}/api/token`;

const times = (path: string) => sent.filter((request) => request.path === path).length;

beforeEach(() => {
  // Address of the Pforte and running renewals live in the module.
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  sent = [];
  answers = { "/api/me": [json(401, { error: "no_token", pforteUrl: PFORTE })], [TOKEN]: [empty(204)] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = url.split("?")[0];
      sent.push({ path, body: init.body instanceof Blob ? await init.body.text() : String(init.body ?? "") });
      const next = answers[path];
      return (next.length > 1 ? next.shift()! : next[0])();
    }),
  );
});

const api = () => import("@/lib/client/api");
const failure = (call: Promise<unknown>) => call.then(() => null, (error: unknown) => error);

describe("a call to the own API", () => {
  it("renews an expired access and sends the same recording once more", async () => {
    answers["/api/transcribe"] = [EXPIRED, json(200, { text: "Boot" })];
    const { postAudio } = await api();

    expect(await postAudio("/api/transcribe?art=traum", new Blob(["ton"]))).toEqual({ text: "Boot" });

    expect(sent.filter(({ path }) => path === "/api/transcribe").map(({ body }) => body)).toEqual(["ton", "ton"]);
    expect(times(TOKEN)).toBe(1);
  });

  it("shares one renewal between calls made at the same time", async () => {
    answers["/api/dreams"] = [EXPIRED, EXPIRED, json(200)];
    const { getJson } = await api();

    await Promise.all([getJson("/api/dreams"), getJson("/api/dreams")]);

    expect(times(TOKEN)).toBe(1);
  });

  it("asks to sign in when the session is over", async () => {
    answers["/api/dreams"] = [EXPIRED];
    answers[TOKEN] = [empty(401)];
    const { getJson } = await api();

    expect(await failure(getJson("/api/dreams"))).toMatchObject({ unauthenticated: true, offline: false });
    expect(times("/api/dreams")).toBe(1);
  });

  it("asks to sign in when there is no access even after renewing", async () => {
    answers["/api/dreams"] = [json(403, { error: "no_access" })];
    const { getJson } = await api();

    expect(await failure(getJson("/api/dreams"))).toMatchObject({ unauthenticated: true, offline: false });
    expect(times("/api/dreams")).toBe(2);
  });

  it.each([
    ["answers with an error", empty(503)],
    ["cannot be reached", lost],
  ])("counts as no connection when the Pforte %s", async (_, answer) => {
    answers["/api/dreams"] = [EXPIRED];
    answers[TOKEN] = [answer];
    const { getJson } = await api();

    expect(await failure(getJson("/api/dreams"))).toMatchObject({ unauthenticated: false, offline: true });
  });

  it("counts as no connection when the own server cannot check the access", async () => {
    answers["/api/dreams"] = [json(503, { error: "unreachable" })];
    const { getJson } = await api();

    expect(await failure(getJson("/api/dreams"))).toMatchObject({ offline: true });
    expect(times(TOKEN)).toBe(0);
  });

  it("leaves other refusals as they are", async () => {
    answers["/api/voices"] = [json(503, { error: "Keine Stimme eingerichtet." })];
    answers["/api/dreams"] = [json(403, { error: "Anfrage von fremder Herkunft abgelehnt." })];
    const { getJson } = await api();

    expect(await failure(getJson("/api/voices"))).toMatchObject({ status: 503, message: "Keine Stimme eingerichtet." });
    expect(await failure(getJson("/api/dreams"))).toMatchObject({ status: 403, unauthenticated: false });
    expect(times(TOKEN)).toBe(0);
  });

  it("does not wait for a Pforte that hangs longer than the call may take", async () => {
    answers["/api/speak"] = [EXPIRED];
    answers[TOKEN] = [never];
    const { ownFetch } = await import("@/lib/client/pforte");

    expect(await failure(ownFetch("/api/speak", { signal: AbortSignal.timeout(30) }))).toMatchObject({
      name: "TimeoutError",
    });
  }, 1000);
});

describe("accessStatus", () => {
  const status = async () => (await import("@/lib/client/pforte")).accessStatus({ role: "admin" });

  it("lets only an admin in", async () => {
    answers["/api/me"] = [person("admin")];
    expect(await status()).toMatchObject({ status: "ok" });
    expect(times(TOKEN)).toBe(0);
  });

  it("notices a role that was raised after the access was issued", async () => {
    answers["/api/me"] = [person("user"), person("admin")];
    expect(await status()).toMatchObject({ status: "ok" });
  });

  it("says no access for the role user, and asks only once", async () => {
    answers["/api/me"] = [person("user")];
    expect(await status()).toEqual({ status: "no-access" });
    expect(times(TOKEN)).toBe(1);
  });

  it("tells a session that is over from a Pforte that does not answer", async () => {
    answers[TOKEN] = [empty(401), empty(503)];
    expect(await status()).toEqual({ status: "signed-out" });
    expect(await status()).toEqual({ status: "unreachable" });
  });
});

describe("recordings that wait on the device", () => {
  it.each([
    ["the session is over", empty(401)],
    ["the Pforte is down", empty(503)],
  ])("stay when %s, and go up afterwards", async (_, answer) => {
    const { enqueue, queued } = await import("@/lib/client/queue");
    const { uploadWaiting } = await import("@/lib/client/dreams");
    const audio = new Blob(["ton"], { type: "audio/mp4" });
    const recording = { source: "morgen" as const, date: "2026-12-29", question: "", audio };
    await enqueue({ ...recording, dreamId: "a", order: 0 });
    await enqueue({ ...recording, dreamId: "b", order: 1 });
    answers["/api/transcribe"] = [EXPIRED];
    answers["/api/dreams"] = [json(200)];
    answers[TOKEN] = [answer];

    await failure(uploadWaiting());
    expect((await queued()).map(({ dreamId }) => dreamId)).toEqual(["a", "b"]);

    answers["/api/transcribe"] = [json(200, { text: "Boot" })];
    expect(await uploadWaiting()).toBe(2);
    expect(await queued()).toEqual([]);
  });
});
