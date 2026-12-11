import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { ConfigError, isProduction } from "./env";

const SESSION_COOKIE = "tf_session";
const CHALLENGE_COOKIE = "tf_challenge";
const SESSION_DAYS = 90;
const SESSION_SECONDS = SESSION_DAYS * 24 * 60 * 60;
const REFRESH_AFTER_SECONDS = 24 * 60 * 60;
const CHALLENGE_SECONDS = 5 * 60;

// Development only: a per-process secret, so nothing needs configuring locally.
let devSecret: string | null = null;

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (value && value.length >= 32) return value;
  if (isProduction) {
    throw new ConfigError("Einstellung SESSION_SECRET fehlt oder ist kürzer als 32 Zeichen.");
  }
  devSecret ??= randomBytes(32).toString("hex");
  return devSecret;
}

function sign(purpose: string, payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", secret()).update(`${purpose}.${body}`).digest("base64url");
  return `${body}.${mac}`;
}

function verify<T extends { exp: number }>(purpose: string, token: string | undefined): T | null {
  if (!token) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", secret()).update(`${purpose}.${body}`).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
    return payload.exp > nowSeconds() ? payload : null;
  } catch {
    return null;
  }
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

const cookieBase = {
  httpOnly: true,
  secure: isProduction,
  sameSite: "lax" as const,
  path: "/",
};

type SessionPayload = { iat: number; exp: number };

export async function startSession(): Promise<void> {
  const iat = nowSeconds();
  const jar = await cookies();
  jar.set(SESSION_COOKIE, sign("session", { iat, exp: iat + SESSION_SECONDS }), {
    ...cookieBase,
    maxAge: SESSION_SECONDS,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/**
 * True when the request carries a valid session. With `refresh`, a session
 * older than a day is reissued, so regular use never runs into the 90 days.
 */
export async function hasSession(options: { refresh?: boolean } = {}): Promise<boolean> {
  const jar = await cookies();
  const payload = verify<SessionPayload>("session", jar.get(SESSION_COOKIE)?.value);
  if (!payload) return false;
  if (options.refresh && nowSeconds() - payload.iat > REFRESH_AFTER_SECONDS) await startSession();
  return true;
}

export type ChallengeGrant = "login" | "setup" | "recovery" | "session";
type ChallengePayload = { challenge: string; grant: ChallengeGrant; exp: number };

/** Remembers a WebAuthn challenge and how the ceremony was authorised. */
export async function rememberChallenge(challenge: string, grant: ChallengeGrant): Promise<void> {
  const jar = await cookies();
  jar.set(
    CHALLENGE_COOKIE,
    sign("challenge", { challenge, grant, exp: nowSeconds() + CHALLENGE_SECONDS }),
    { ...cookieBase, maxAge: CHALLENGE_SECONDS },
  );
}

/** Reads the pending challenge and clears its cookie. */
export async function takeChallenge(): Promise<{ challenge: string; grant: ChallengeGrant } | null> {
  const jar = await cookies();
  const payload = verify<ChallengePayload>("challenge", jar.get(CHALLENGE_COOKIE)?.value);
  jar.delete(CHALLENGE_COOKIE);
  return payload ? { challenge: payload.challenge, grant: payload.grant } : null;
}
