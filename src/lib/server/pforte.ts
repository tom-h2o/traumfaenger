import "server-only";
import { authenticate, createMeHandler } from "pforte-auth/server";
import { ConfigError } from "./env";

/** The app's name in the Pforte, the shared sign-in of all 040labs apps. */
const APP = { app: "traumfaenger" };

/** Where the real diary lives. As soon as one of these is set, it is connected. */
const REAL_DATA = ["GOOGLE_SERVICE_ACCOUNT_JSON", "BLOB_READ_WRITE_TOKEN", "BLOB_STORE_ID"];

/**
 * A test user needs no passkey, and another Pforte lets in whom it likes, so
 * neither must ever get at the real diary. Previews are connected to it as well.
 */
function assertRealPforte() {
  const replaced = ["PFORTE_TEST_USER", "PFORTE_URL"].find((name) => process.env[name]);
  if (replaced && REAL_DATA.some((name) => process.env[name])) {
    throw new ConfigError(`${replaced} ist nur mit Beispieldaten erlaubt.`);
  }
}

/**
 * What the Pforte's package needs of a request: the address people see, which
 * Next.js does not always report, and the cookie. As it looks like a read,
 * the caller has to check where a write comes from.
 */
const seen = (request: Request, origin: string) =>
  new Request(new URL(new URL(request.url).pathname, origin), {
    headers: { cookie: request.headers.get("cookie") ?? "" },
  });

export type Refusal = { status: number; error: string };

/**
 * Why this request may not touch the diary, or null if it may. There is only
 * one diary, so whoever gets in sees and changes everything: the role "user"
 * is not enough.
 */
export async function refusal(request: Request, origin: string): Promise<Refusal | null> {
  assertRealPforte();
  const result = await authenticate(seen(request, origin), APP);
  if (!result.ok) return { status: result.status, error: result.error };
  return result.user.role === "admin" ? null : { status: 403, error: "no_access" };
}

/** Who is signed in, and where to sign in. */
export async function me(request: Request, origin: string): Promise<Response> {
  assertRealPforte();
  return createMeHandler(APP).fetch(seen(request, origin));
}
