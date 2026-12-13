/**
 * What a page last showed, kept for as long as the app stays open. Coming back
 * to a list then shows it at once, where it was left, and loads afresh behind
 * it. It lives on this device only and goes with the sign-in.
 */

const PREFIX = "tf-seite:";

export function keep(name: string, value: unknown): void {
  try {
    sessionStorage.setItem(PREFIX + name, JSON.stringify(value));
  } catch {
    // Full or switched off: the page then simply loads as before.
  }
}

export function kept<T>(name: string): T | null {
  try {
    const raw = sessionStorage.getItem(PREFIX + name);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Forgets one kept page, or all of them. */
export function forget(name?: string): void {
  try {
    if (name) return sessionStorage.removeItem(PREFIX + name);
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {
    // Nothing kept, nothing to forget.
  }
}

/** Whether this page was reached from one whose path starts with `path`: the way back to a list. */
export function cameFrom(path: string): boolean {
  try {
    const before = new URL(document.referrer);
    return before.origin === window.location.origin && before.pathname.startsWith(path);
  } catch {
    return false;
  }
}
