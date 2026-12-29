import { forget } from "./kept";
import { AccessError, ownFetch } from "./pforte";

/** A failed call to our own API. `status` is 0 when the server was not reached. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** No connection, no answer, or the sign-in cannot be checked right now: worth trying again later. */
  get offline() {
    return this.status === 0;
  }

  /** The session is over, or this account may not use the app. The sign-in page tells which. */
  get unauthenticated() {
    return this.status === 401;
  }
}

/**
 * How long a call may take, in seconds. Without a limit a stalled connection
 * would leave a waiting screen up for good; past it, the call counts as "no
 * connection" and whatever was recorded stays on the device.
 */
const PATIENCE = { short: 45, writing: 190, audio: 240 };

/** Ends the call after the given time. Older browsers lack `AbortSignal.timeout`. */
function limit(seconds: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(seconds * 1000);
  const control = new AbortController();
  setTimeout(() => control.abort(), seconds * 1000);
  return control.signal;
}

async function send<T>(path: string, init: RequestInit, seconds: number = PATIENCE.short): Promise<T> {
  let response: Response;
  let data: unknown;
  try {
    response = await ownFetch(path, { ...init, credentials: "same-origin", signal: limit(seconds) });
    // The limit also covers an answer that starts and then stalls.
    data = await response.json().catch((error) => {
      if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) throw error;
      return null;
    });
  } catch (error) {
    if (error instanceof AccessError) {
      if (error.reason !== "unreachable") throw new ApiError(401, "Nicht angemeldet.");
      throw new ApiError(0, "Die Anmeldung lässt sich gerade nicht prüfen.");
    }
    throw new ApiError(0, "Keine Verbindung.");
  }
  if (!response.ok) {
    throw new ApiError(response.status, (data as { error?: string } | null)?.error ?? "Etwas ist schiefgegangen.");
  }
  return data as T;
}

export const getJson = <T>(path: string) => send<T>(path, { method: "GET" });

/** `slow`: the server writes with the help of a model, which takes its time. */
export const postJson = <T>(path: string, body: unknown = {}, options: { slow?: boolean } = {}) =>
  send<T>(
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    options.slow ? PATIENCE.writing : PATIENCE.short,
  );

export const deleteJson = <T>(path: string) => send<T>(path, { method: "DELETE" });

export const patchJson = <T>(path: string, body: unknown) =>
  send<T>(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const postAudio = <T>(path: string, audio: Blob) =>
  send<T>(
    path,
    {
      method: "POST",
      headers: { "Content-Type": audio.type || "audio/mp4" },
      body: audio,
    },
    PATIENCE.audio,
  );

/** Sends the visitor to the sign-in page and afterwards to `back`, by default to this page. */
export function goToSignIn(back = window.location.pathname + window.location.search) {
  // Signed out: nothing of the diary stays behind on this device.
  forget();
  // A full page load on purpose: pages are opened from the offline cache.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/anmelden?weiter=${encodeURIComponent(back)}`);
}
