import "server-only";
import type { WebAuthnCredential } from "@simplewebauthn/server";
import { readJson, writeJson } from "./store";

const STATE_FILE = "auth/state.json";

export type StoredPasskey = {
  id: string;
  publicKey: string;
  counter: number;
  transports?: WebAuthnCredential["transports"];
  createdAt: string;
};

export type AuthState = {
  passkeys: StoredPasskey[];
  recoveryHash: string | null;
  failures: number[];
};

// Every request asks whether its passkey still exists. The list is kept for a
// moment, so that this does not cost a read of the store each time. A passkey
// removed elsewhere therefore keeps working for up to this long.
const KNOWN_MS = 30_000;
let known: { ids: string[]; at: number } | null = null;

function note(state: AuthState): AuthState {
  known = { ids: state.passkeys.map((passkey) => passkey.id), at: Date.now() };
  return state;
}

export async function loadState(): Promise<AuthState> {
  return note((await readJson<AuthState>(STATE_FILE)) ?? { passkeys: [], recoveryHash: null, failures: [] });
}

export async function saveState(state: AuthState): Promise<void> {
  await writeJson(STATE_FILE, state);
  note(state);
}

/** Whether a passkey is registered right now. A session lives only as long as its passkey. */
export async function passkeyKnown(id: string): Promise<boolean> {
  if (!known || Date.now() - known.at > KNOWN_MS) {
    const last = known;
    try {
      await loadState();
    } catch (error) {
      // The store cannot be read just now: go by what was last seen, if anything.
      if (!last) throw error;
      console.error("Passkeys konnten nicht gelesen werden", error);
    }
  }
  return known!.ids.includes(id);
}
