/**
 * Closing a view goes back to the page it was opened from. Nothing is then
 * left behind in the history, and a swipe from the edge of the screen does
 * not open again what was just closed. A view that was opened directly, from
 * a bookmark or after signing in, leads to its fixed place instead.
 */

/** Whether the step before this page in the history is `path`. */
export function openedFrom(path: string): boolean {
  try {
    const before = new URL(document.referrer);
    return before.origin === window.location.origin && before.pathname === path && window.history.length > 1;
  } catch {
    return false;
  }
}

export function goBackTo(parent: string): void {
  if (openedFrom(parent)) window.history.back();
  // A full page load on purpose: pages are opened from the offline cache.
  else window.location.assign(parent);
}

/**
 * Runs `again` when the browser shows the page as it was left, without
 * loading it: what happened in between is then not on it yet.
 */
export function onShownAgain(again: () => void): () => void {
  const shown = (event: PageTransitionEvent) => {
    if (event.persisted) again();
  };
  window.addEventListener("pageshow", shown);
  return () => window.removeEventListener("pageshow", shown);
}

/** Whether this page was opened by going back or forward in the history. */
export function cameBack(): boolean {
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (entry) return entry.type === "back_forward";
  // Not every browser keeps that record; newer ones say it this way as well.
  const how = (window as { navigation?: { activation?: { navigationType?: string } } }).navigation?.activation;
  return how?.navigationType === "traverse";
}
