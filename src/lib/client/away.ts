"use client";

import { useEffect } from "react";

/** After this long out of sight, a view is yesterday's. */
const AWAY_MINUTES = 30;

/**
 * Opens the start screen when the app comes back after a long time out of
 * sight. Whoever picks the phone up in the morning should find "Traum
 * erzählen", not the screen the evening ended on.
 */
export function useHomeAfterAway(active = true) {
  useEffect(() => {
    if (!active) return;
    let hiddenAt: number | null = document.visibilityState === "hidden" ? Date.now() : null;
    const look = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt ??= Date.now();
        return;
      }
      const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      // A full page load on purpose: pages are opened from the offline cache.
      if (away >= AWAY_MINUTES * 60_000) window.location.replace("/");
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [active]);
}
