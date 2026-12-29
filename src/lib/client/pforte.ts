/**
 * Login über die Pforte für Apps, die auch ohne Netz öffnen. Ersetzt im Browser den PforteProvider und
 * pforteFetch aus pforte-auth; Abmelden bleibt beim Paket. Einziger Ort, an dem der Zugang erneuert wird.
 *
 * Vorlage aus dem Skill login-pforte. Abweichungen: accessStatus erneuert auch bei einer zu kleinen Rolle, und
 * ownFetch wartet auf die Erneuerung nicht länger, als die Anfrage dauern darf.
 */
import { signOut as leavePforte } from 'pforte-auth/react';

export type Role = 'user' | 'admin';
export type Person = { id: string; name: string; role: Role };
export type Access =
  | { status: 'ok'; user: Person }
  | { status: 'signed-out' | 'no-access' | 'unreachable' };

/** Eine Anfrage kam nicht durch. `unreachable` wie „keine Verbindung“ behandeln. */
export class AccessError extends Error {
  readonly reason: 'signed-out' | 'no-access' | 'unreachable';
  constructor(reason: AccessError['reason']) {
    super(`Kein Zugang: ${reason}`);
    this.name = 'AccessError';
    this.reason = reason;
  }
}

const TIMEOUT = 15_000;
const EVERY = 5 * 60_000;

// Kommt aus /api/me: null beim Testnutzer, undefined solange unbekannt.
let pforteUrl: string | null | undefined;
let renewal: Promise<Renewal> | undefined;
let leaving = false;

type Renewal = 'renewed' | 'signed-out' | 'unreachable';

// Glaubt nur Antworten von createMeHandler, nicht einer index.html oder einem Zwischenserver an seiner Stelle.
async function askMe(): Promise<{ status: number; user?: Person }> {
  try {
    const response = await fetch('/api/me', { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) });
    const body = (await response.json()) as { user?: Person; pforteUrl?: unknown };
    const url = body.pforteUrl;
    if ([200, 401, 403].includes(response.status) && (url === null || (typeof url === 'string' && /^https?:\/\//.test(url)))) {
      pforteUrl = url;
      return { status: response.status, user: body.user };
    }
  } catch {
    // Kein Netz, zu langsam oder kein JSON.
  }
  return { status: 0 };
}

async function requestToken(): Promise<Renewal> {
  if (pforteUrl === undefined) await askMe();
  if (!pforteUrl) return 'unreachable';
  try {
    const { status } = await fetch(`${pforteUrl}/api/token`, {
      method: 'POST',
      credentials: 'include',
      signal: AbortSignal.timeout(TIMEOUT),
    });
    return status === 204 ? 'renewed' : status === 401 ? 'signed-out' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

// Alle, die gleichzeitig einen neuen Zugang brauchen, teilen sich eine Anfrage.
function renew(): Promise<Renewal> {
  // Während des Abmeldens könnte die Antwort den Zugang wieder setzen.
  if (leaving && !renewal) return Promise.resolve('unreachable');
  renewal ??= requestToken().finally(() => (renewal = undefined));
  return renewal;
}

/** Wer ist angemeldet? Erneuert vorher still. `role: 'admin'` lässt nur Admins gelten. */
export async function accessStatus({ role }: { role?: Role } = {}): Promise<Access> {
  let me = await askMe();
  const tooLow = () => role === 'admin' && me.user?.role === 'user';
  // Auch bei 403 oder zu kleiner Rolle: Die Freischaltung kann jünger sein als der Zugang.
  if (me.status === 401 || me.status === 403 || tooLow()) {
    const result = await renew();
    if (result !== 'renewed') return { status: result };
    me = await askMe();
  }
  if (me.status === 200 && me.user) {
    return tooLow() ? { status: 'no-access' } : { status: 'ok', user: me.user };
  }
  if (me.status === 401) return { status: 'signed-out' };
  return { status: me.status === 403 ? 'no-access' : 'unreachable' };
}

// Andere 403 und 503, etwa ein fremder Origin oder „nicht eingerichtet“, gehen unverändert an den Aufrufer.
async function refusal(response: Response): Promise<AccessError['reason'] | undefined> {
  if (response.status === 401) return 'signed-out';
  if (response.status !== 403 && response.status !== 503) return undefined;
  const body = (await response.clone().json().catch(() => null)) as { error?: string } | null;
  if (response.status === 403) return body?.error === 'no_access' ? 'no-access' : undefined;
  // Der eigene Server kommt gerade nicht an die Schlüssel der Pforte.
  return body?.error === 'unreachable' ? 'unreachable' : undefined;
}

/** Wartet nur, bis das Signal abbricht: Eine hängende Pforte soll niemanden aufhalten, der gerade spricht. */
function atMost<T>(work: Promise<T>, signal: AbortSignal | null | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/**
 * Wie fetch, für die eigene API. Der Server muss den Zugang prüfen, bevor er etwas tut, denn nach einer Erneuerung
 * geht die Anfrage noch einmal hinaus. `init.body` darf deshalb kein Stream sein. Netzfehler wirft er wie fetch.
 * Der Server muss die Fehlercodes von pforte-auth durchreichen: `{ "error": "no_access" }`, `{ "error": "unreachable" }`.
 */
export async function ownFetch(url: string, init?: RequestInit): Promise<Response> {
  // Ohne `location` laufen Tests in Node.
  if (typeof location !== 'undefined' && new URL(url, location.href).origin !== location.origin) throw new TypeError('ownFetch ist nur für die eigene API');
  const response = await fetch(url, init);
  const first = await refusal(response);
  if (!first) return response;
  if (first === 'unreachable') throw new AccessError(first);
  const result = await atMost(renew(), init?.signal);
  if (result !== 'renewed') throw new AccessError(result);
  init?.signal?.throwIfAborted();
  const again = await fetch(url, init);
  const reason = await refusal(again);
  if (reason) throw new AccessError(reason);
  return again;
}

/** Öffnet die Pforte, danach geht es zu `target`. Nur auf Tippen aufrufen. */
export async function openLogin(target: string = location.href): Promise<boolean> {
  if (pforteUrl === undefined) await askMe();
  if (!pforteUrl) return false;
  // Die Pforte ist eine andere Adresse, keine Seite dieser App.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  location.assign(`${pforteUrl}/?return=${encodeURIComponent(new URL(target, location.href).href)}`);
  return true;
}

/** Meldet in diesem Browser von allen 040labs-Apps ab und öffnet die Pforte. Wirft, wenn das nicht klappt. */
export async function signOut(): Promise<void> {
  leaving = true;
  try {
    await renewal;
    await leavePforte();
  } catch (error) {
    leaving = false;
    throw error;
  }
}

/** Hält den Zugang frisch, solange die App sichtbar ist. */
export function keepFresh(): () => void {
  const check = () => {
    if (document.visibilityState === 'visible' && !leaving) void accessStatus();
  };
  const timer = setInterval(check, EVERY);
  document.addEventListener('visibilitychange', check);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
  };
}
