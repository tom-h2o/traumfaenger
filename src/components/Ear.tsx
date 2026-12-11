"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./Ear.module.css";

/**
 * Shows that the microphone hears something: a glow behind its content that
 * follows the voice. The level is written straight to the element, so sixty
 * readings a second do not re-render the page.
 */
export function Ear({ level, active, children }: { level: () => number; active: boolean; children: ReactNode }) {
  const element = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const target = element.current;
    if (!target || !active) return;
    let shown = 0;
    let frame = requestAnimationFrame(function follow() {
      const heard = level();
      // Rise at once, fall slowly: the glow should not flicker between words.
      shown += (heard - shown) * (heard > shown ? 0.55 : 0.1);
      target.style.setProperty("--level", shown.toFixed(3));
      frame = requestAnimationFrame(follow);
    });
    return () => {
      cancelAnimationFrame(frame);
      target.style.setProperty("--level", "0");
    };
  }, [active, level]);

  return (
    <span className={styles.ear} data-active={active} ref={element}>
      <span className={styles.halo} />
      <span className={styles.breath} />
      <span className={styles.content}>{children}</span>
    </span>
  );
}
