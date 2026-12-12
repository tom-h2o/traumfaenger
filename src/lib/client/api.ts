/** A failed call to our own API. `status` is 0 when the server was not reached. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** No connection, or the server did not answer: worth trying again later. */
  get offline() {
    return this.status === 0;
  }

  get unauthenticated() {
    return this.status === 401;
  }
}

async function send<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "Keine Verbindung.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, data?.error ?? "Etwas ist schiefgegangen.");
  }
  return data as T;
}

export const getJson = <T>(path: string) => send<T>(path, { method: "GET" });

export const postJson = <T>(path: string, body: unknown = {}) =>
  send<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export const deleteJson = <T>(path: string) => send<T>(path, { method: "DELETE" });

export const postAudio = <T>(path: string, audio: Blob) =>
  send<T>(path, {
    method: "POST",
    headers: { "Content-Type": audio.type || "audio/mp4" },
    body: audio,
  });

/** Sends the visitor to the sign-in page and back here afterwards. */
export function goToSignIn() {
  const back = window.location.pathname + window.location.search;
  // A full page load on purpose: pages are opened from the offline cache.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/anmelden?weiter=${encodeURIComponent(back)}`);
}
