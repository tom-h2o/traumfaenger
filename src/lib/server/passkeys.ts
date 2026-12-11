import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { HttpError } from "./api";
import { readJson, writeJson } from "./store";

const STATE_FILE = "auth/state.json";
const MAX_FAILURES = 5;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const RP_NAME = "Traumfänger";
const USER_NAME = "Traumfänger";

type StoredPasskey = {
  id: string;
  publicKey: string;
  counter: number;
  transports?: WebAuthnCredential["transports"];
  createdAt: string;
};

type AuthState = {
  passkeys: StoredPasskey[];
  recoveryHash: string | null;
  failures: number[];
};

async function loadState(): Promise<AuthState> {
  return (await readJson<AuthState>(STATE_FILE)) ?? { passkeys: [], recoveryHash: null, failures: [] };
}

const saveState = (state: AuthState) => writeJson(STATE_FILE, state);

const sha256 = (value: string) => createHash("sha256").update(value).digest();

function sameSecret(given: string, expectedHash: Buffer): boolean {
  return timingSafeEqual(sha256(given), expectedHash);
}

/** Recovery codes are shown in groups of five; spacing and case do not matter. */
const normaliseCode = (code: string) => code.replace(/[\s-]/g, "").toLowerCase();

function newRecoveryCode(): { code: string; hash: string } {
  const raw = randomBytes(20).toString("hex");
  return {
    code: raw.match(/.{5}/g)!.join("-"),
    hash: sha256(raw).toString("hex"),
  };
}

function recentFailures(state: AuthState): number[] {
  const cutoff = Date.now() - FAILURE_WINDOW_MS;
  return state.failures.filter((time) => time > cutoff);
}

function assertNotLocked(state: AuthState) {
  if (recentFailures(state).length >= MAX_FAILURES) {
    throw new HttpError(429, "Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.");
  }
}

async function recordFailure(state: AuthState): Promise<void> {
  state.failures = [...recentFailures(state), Date.now()];
  await saveState(state);
}

export async function authStatus(): Promise<{ registered: boolean }> {
  return { registered: (await loadState()).passkeys.length > 0 };
}

// --- Management (signed in only) ---------------------------------------------

export type PasskeyInfo = { id: string; createdAt: string };

export async function listPasskeys(): Promise<PasskeyInfo[]> {
  return (await loadState()).passkeys.map(({ id, createdAt }) => ({ id, createdAt }));
}

/** Removes a passkey. The last one stays: without any, nobody could sign in. */
export async function removePasskey(id: string): Promise<void> {
  const state = await loadState();
  if (!state.passkeys.some((passkey) => passkey.id === id)) {
    throw new HttpError(404, "Diesen Passkey gibt es nicht.");
  }
  if (state.passkeys.length === 1) {
    throw new HttpError(409, "Der letzte Passkey lässt sich nicht entfernen.");
  }
  state.passkeys = state.passkeys.filter((passkey) => passkey.id !== id);
  await saveState(state);
}

/** Replaces the recovery code. The old one stops working at once. */
export async function renewRecoveryCode(): Promise<string> {
  const state = await loadState();
  const fresh = newRecoveryCode();
  state.recoveryHash = fresh.hash;
  await saveState(state);
  return fresh.code;
}

const rpId = (origin: string) => new URL(origin).hostname;

/**
 * Starts registering a passkey. Who may do this depends on the state: the very
 * first passkey needs the setup code from the environment, later ones need
 * either an existing session or the recovery code.
 */
export async function registrationOptions(
  origin: string,
  input: { code?: string; hasSession: boolean },
) {
  const state = await loadState();
  assertNotLocked(state);

  let grant: "setup" | "recovery" | "session";
  if (state.passkeys.length === 0) {
    const setupCode = process.env.SETUP_CODE;
    if (!setupCode) throw new HttpError(500, "Einstellung SETUP_CODE fehlt.");
    if (!input.code || !sameSecret(input.code.trim(), sha256(setupCode))) {
      await recordFailure(state);
      throw new HttpError(403, "Der Einrichtungscode stimmt nicht.");
    }
    grant = "setup";
  } else if (input.hasSession) {
    grant = "session";
  } else {
    const valid =
      Boolean(input.code && state.recoveryHash) &&
      sameSecret(normaliseCode(input.code!), Buffer.from(state.recoveryHash!, "hex"));
    if (!valid) {
      await recordFailure(state);
      throw new HttpError(403, "Der Wiederherstellungscode stimmt nicht.");
    }
    grant = "recovery";
  }

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rpId(origin),
    userName: USER_NAME,
    // A fixed user handle: there is only ever one account.
    userID: new TextEncoder().encode("traumfaenger"),
    attestationType: "none",
    excludeCredentials: state.passkeys.map((p) => ({ id: p.id, transports: p.transports })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
  });
  return { options, grant };
}

/**
 * Finishes registration. A new recovery code is issued when the first passkey
 * is created and whenever the old code was just used up.
 */
export async function finishRegistration(
  origin: string,
  input: { response: RegistrationResponseJSON; challenge: string; grant: "setup" | "recovery" | "session" },
): Promise<{ recoveryCode: string | null }> {
  const state = await loadState();
  if (input.grant === "setup" && state.passkeys.length > 0) {
    throw new HttpError(403, "Die Einrichtung ist bereits abgeschlossen.");
  }

  const verification = await verifyRegistrationResponse({
    response: input.response,
    expectedChallenge: input.challenge,
    expectedOrigin: origin,
    expectedRPID: rpId(origin),
    requireUserVerification: true,
  }).catch(() => null);
  if (!verification?.verified) throw new HttpError(400, "Der Passkey konnte nicht bestätigt werden.");

  const { credential } = verification.registrationInfo;
  state.passkeys.push({
    id: credential.id,
    publicKey: isoBase64URL.fromBuffer(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports,
    createdAt: new Date().toISOString(),
  });

  let recoveryCode: string | null = null;
  if (input.grant !== "session") {
    const fresh = newRecoveryCode();
    state.recoveryHash = fresh.hash;
    recoveryCode = fresh.code;
  }
  state.failures = [];
  await saveState(state);
  return { recoveryCode };
}

// Signing in with a passkey is not rate limited: a signature cannot be guessed,
// and a limit here would let anyone who knows the address lock the owner out.
// The limit guards the two secrets that could be guessed, setup and recovery code.
export async function loginOptions(origin: string) {
  const state = await loadState();
  if (state.passkeys.length === 0) throw new HttpError(409, "Es ist noch kein Passkey eingerichtet.");
  return generateAuthenticationOptions({
    rpID: rpId(origin),
    userVerification: "required",
    allowCredentials: state.passkeys.map((p) => ({ id: p.id, transports: p.transports })),
  });
}

export async function finishLogin(
  origin: string,
  input: { response: AuthenticationResponseJSON; challenge: string },
): Promise<void> {
  const state = await loadState();
  const passkey = state.passkeys.find((p) => p.id === input.response.id);

  const verification = passkey
    ? await verifyAuthenticationResponse({
        response: input.response,
        expectedChallenge: input.challenge,
        expectedOrigin: origin,
        expectedRPID: rpId(origin),
        requireUserVerification: true,
        credential: {
          id: passkey.id,
          publicKey: isoBase64URL.toBuffer(passkey.publicKey),
          counter: passkey.counter,
          transports: passkey.transports,
        },
      }).catch(() => null)
    : null;

  if (!passkey || !verification?.verified) {
    throw new HttpError(401, "Die Anmeldung ist fehlgeschlagen.");
  }

  // Synced passkeys (iCloud Keychain) always report 0, so only write on change.
  const { newCounter } = verification.authenticationInfo;
  if (newCounter !== passkey.counter) {
    passkey.counter = newCounter;
    await saveState(state);
  }
}
