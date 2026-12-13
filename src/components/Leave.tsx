"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import stage from "./Stage.module.css";

/** How long tidying up may hold back the way out, in milliseconds. */
const GRACE_MS = 1500;

/**
 * The way out of a running mode, in the same corner on every such screen and
 * away from where the thumb rests. It never throws anything away: `before`
 * hands what was recorded to the device first, and then the start page opens.
 * With `to`, it ends what is running in place instead, as with an exercise.
 */
export function Leave({ before, to }: { before?: () => unknown; to?: () => void }) {
  const leaving = useRef(false);

  async function leave() {
    if (to) return to();
    if (leaving.current) return;
    leaving.current = true;
    try {
      await Promise.race([before?.(), new Promise((resolve) => setTimeout(resolve, GRACE_MS))]);
    } catch {
      // Leaving must work even when tidying up does not.
    }
    // A full page load on purpose: pages are opened from the offline cache.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  }

  return (
    <button className={stage.leave} onClick={leave}>
      Beenden
    </button>
  );
}

/** Shows its content only once waiting has taken `seconds`: a word for when something drags on. */
export function Later({ seconds, children }: { seconds: number; children: ReactNode }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDue(true), seconds * 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  return due ? children : null;
}
