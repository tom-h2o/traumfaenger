import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as me } from "@/app/api/me/route";
import { api, json } from "@/lib/server/api";

const APP = "http://localhost:3000";

let server: Server;
let pforte: string;
let keys: CryptoKeyPair;

beforeAll(async () => {
  keys = (await generateKeyPair("ES256")) as CryptoKeyPair;
  const jwks = { keys: [{ ...(await exportJWK(keys.publicKey)), kid: "test", alg: "ES256", use: "sig" }] };
  server = createServer((_, response) => {
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(jwks));
  });
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
  pforte = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(() => server.close());

beforeEach(() => {
  vi.stubEnv("PFORTE_URL", pforte);
  vi.stubEnv("APP_ORIGIN", "");
  vi.stubEnv("PORT", "3000");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Shape = { apps?: Record<string, string>; expires?: string; key?: CryptoKey };

/** A token as the Pforte issues it, unless told otherwise. */
const token = ({ apps = { traumfaenger: "admin" }, expires = "1h", key = keys.privateKey }: Shape = {}) =>
  new SignJWT({ name: "Test", apps })
    .setProtectedHeader({ alg: "ES256", kid: "test" })
    .setIssuer(pforte)
    .setAudience("040labs")
    .setSubject("test-1")
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key);

function request(cookie = "", init: { method?: string; origin?: string; host?: string } = {}) {
  const headers = new Headers({ host: init.host ?? "localhost:3000" });
  if (cookie) headers.set("cookie", `040labs_token=${cookie}`);
  if (init.origin) headers.set("origin", init.origin);
  // The address Next.js reports may be an internal one; only the checked host counts.
  return new Request("http://intern:9999/api/dreams", { method: init.method ?? "GET", headers });
}

const handler = vi.fn(async () => json({ dream: "geheim" }));
const guarded = api(handler);

async function ask(...args: Parameters<typeof request>) {
  handler.mockClear();
  const response = await guarded(request(...args));
  return { status: response.status, body: await response.json(), reached: handler.mock.calls.length > 0 };
}

const refused = (status: number, error: string) => ({ status, body: { error }, reached: false });

describe("api", () => {
  it("lets an admin of this app in", async () => {
    expect(await ask(await token())).toEqual({ status: 200, body: { dream: "geheim" }, reached: true });
  });

  it("turns away a request without a token", async () => {
    expect(await ask()).toEqual(refused(401, "no_token"));
  });

  it("turns away an expired token", async () => {
    expect(await ask(await token({ expires: "-1m" }))).toEqual(refused(401, "no_token"));
  });

  it("turns away a token somebody else signed", async () => {
    const { privateKey } = (await generateKeyPair("ES256")) as CryptoKeyPair;
    expect(await ask(await token({ key: privateKey }))).toEqual(refused(401, "no_token"));
  });

  it("turns away a person who may only use another app", async () => {
    expect(await ask(await token({ apps: { test: "admin" } }))).toEqual(refused(403, "no_access"));
  });

  it("turns away the role user: there is only one diary, and it is not theirs", async () => {
    expect(await ask(await token({ apps: { traumfaenger: "user" } }))).toEqual(refused(403, "no_access"));
  });

  it("says so when the token cannot be checked right now", async () => {
    vi.stubEnv("PFORTE_URL", "http://localhost:9");
    expect(await ask(await token())).toEqual(refused(503, "unreachable"));
  });

  it("refuses writes from elsewhere, also from a neighbouring app that gets the same cookie", async () => {
    const good = await token();
    expect((await ask(good, { method: "POST", origin: APP })).status).toBe(200);
    expect(await ask(good, { method: "POST", origin: "https://test.040labs.de" })).toMatchObject({ status: 403, reached: false });
    expect(await ask(good, { method: "POST" })).toMatchObject({ status: 403, reached: false });
  });

  it("refuses an unknown address", async () => {
    expect(await ask(await token(), { host: "boese.example" })).toMatchObject({ status: 400, reached: false });
  });
});

describe("the test user", () => {
  beforeEach(() => vi.stubEnv("PFORTE_TEST_USER", '{"id":"dev-1","name":"Test","role":"admin"}'));

  it("works on this computer with sample data", async () => {
    expect((await ask()).status).toBe(200);
    expect((await me(request())).status).toBe(200);
  });

  it.each(["GOOGLE_SERVICE_ACCOUNT_JSON", "BLOB_READ_WRITE_TOKEN", "BLOB_STORE_ID"])(
    "never gets at the real diary (%s)",
    async (name) => {
      vi.stubEnv(name, "echt");
      expect(await ask()).toMatchObject({ status: 500, reached: false });
      expect((await me(request())).status).toBe(500);
    },
  );
});

it("trusts another Pforte only with sample data", async () => {
  const good = await token();
  expect((await ask(good)).status).toBe(200);
  vi.stubEnv("BLOB_STORE_ID", "echt");
  expect(await ask(good)).toMatchObject({ status: 500, reached: false });
});

describe("/api/me", () => {
  const who = async (cookie?: string) => {
    const response = await me(request(cookie));
    return { status: response.status, body: await response.json() };
  };

  it("says who is signed in and with which role", async () => {
    const user = { id: "test-1", name: "Test", role: "user" };
    expect(await who(await token({ apps: { traumfaenger: "user" } }))).toEqual({
      status: 200,
      body: { user, pforteUrl: pforte },
    });
  });

  it("says where to sign in", async () => {
    expect(await who()).toEqual({ status: 401, body: { error: "no_token", pforteUrl: pforte } });
  });

  it("answers without a cookie check only for a known address", async () => {
    expect((await me(request("", { host: "boese.example" }))).status).toBe(400);
  });
});
