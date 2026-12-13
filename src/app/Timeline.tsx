"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Logo } from "@/components/Logo";
import styles from "./Timeline.module.css";

/** One stop along the night. */
export type Stop = {
  id: string;
  href: string;
  name: string;
  /** When in the night it is used, in a few words. */
  when: string;
  /** Shown below the stop while it is in focus. Must not be part of the link. */
  extra?: ReactNode;
  /** Set apart in colour: not part of every night. */
  special?: boolean;
  /** Already done tonight: one word for it, shown with a check mark. */
  done?: string;
};

const Check = () => (
  <svg className={styles.check} viewBox="0 0 12 10" width="12" height="10" aria-hidden="true">
    <path d="M1 5.2l3.3 3.3L11 1.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Pixels of scrolling from one stop to the next. */
const STEP = 110;
/** Pixels between two stops that are not in focus. */
const BETWEEN = 54;

const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/**
 * The night as a thread from evening (top) to morning (bottom). The stop in
 * focus hangs large in the middle; scrolling moves along the thread. The
 * scrolling itself is the browser's, with its momentum and snapping. A fixed
 * stage inside draws the thread for the current position.
 */
export function Timeline({
  stops,
  start,
  onFocus,
}: {
  stops: Stop[];
  /** The stop in focus at first. */
  start: number;
  onFocus?: (index: number) => void;
}) {
  const wheel = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLLIElement | null)[]>([]);
  const focused = useRef(-1);
  const placed = useRef(false);
  const report = useRef(onFocus);
  useEffect(() => {
    report.current = onFocus;
  }, [onFocus]);

  const count = stops.length;
  const tall = stops.map((stop) => Boolean(stop.extra)).join();

  useEffect(() => {
    const box = wheel.current;
    const scene = stage.current;
    if (!box || !scene) return;
    let frame = 0;

    function place() {
      frame = 0;
      if (!box || !scene) return;
      const unit = rem();
      const ring = items.current[0]?.querySelector<HTMLElement>(`.${styles.ring}`)?.offsetWidth ?? 180;
      const up = ring / 2 + 2.6 * unit;
      // Below the stop in focus its name needs room, and whatever belongs to it.
      const room = (index: number) =>
        ring / 2 + (items.current[index]?.querySelector(`.${styles.extra}`) ? 10.6 : 7.4) * unit;
      const at = Math.min(count - 1, Math.max(0, box.scrollTop / STEP));
      const low = Math.floor(at);
      const down = room(low) + (room(Math.min(count - 1, low + 1)) - room(low)) * (at - low);

      for (let index = 0; index < count; index++) {
        const item = items.current[index];
        if (!item) continue;
        const offset = index - at;
        const far = Math.abs(offset);
        const reach = offset < 0 ? up : down;
        const y = Math.sign(offset) * (far <= 1 ? reach * far : reach + (far - 1) * BETWEEN);
        item.style.setProperty("--y", `${y.toFixed(1)}px`);
        item.style.setProperty("--far", far.toFixed(3));
        item.toggleAttribute("data-focus", far < 0.5);
      }
      scene.style.setProperty("--down", `${down.toFixed(1)}px`);

      const nearest = Math.round(at);
      if (nearest !== focused.current) {
        focused.current = nearest;
        report.current?.(nearest);
      }
    }

    function measure() {
      if (!box) return;
      box.style.setProperty("--height", `${box.clientHeight}px`);
      if (!placed.current) {
        placed.current = true;
        box.scrollTop = start * STEP;
        box.toggleAttribute("data-ready", true);
      }
      place();
    }

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const sized = new ResizeObserver(measure);
    sized.observe(box);
    box.addEventListener("scroll", onScroll, { passive: true });
    measure();
    return () => {
      sized.disconnect();
      box.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
    // `start` only counts the first time; `tall` tells when a stop gains or loses its extra.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, tall]);

  return (
    <div
      ref={wheel}
      className={styles.wheel}
      style={{ "--more": `${(count - 1) * STEP}px` } as React.CSSProperties}
    >
      <div className={styles.track}>
        {stops.map((stop, index) => (
          <span key={stop.id} className={styles.snap} style={{ top: index * STEP }} />
        ))}
        <div ref={stage} className={styles.stage}>
          <span className={styles.thread} aria-hidden="true" />
          <nav aria-label="Die Nacht vom Abend bis zum Morgen">
            <ol className={styles.stops}>
              {stops.map((stop, index) => (
                <li
                  key={stop.id}
                  ref={(element) => {
                    items.current[index] = element;
                  }}
                  className={styles.stop}
                  data-special={stop.special || undefined}
                  data-done={stop.done ? "" : undefined}
                >
                  {/* Plain links throughout the app: a full page load is served from
                      the offline cache, which a client-side navigation is not. */}
                  <a
                    href={stop.href}
                    className={styles.link}
                    aria-label={`${stop.name}, ${stop.when}${stop.done ? `, ${stop.done}` : ""}`}
                    onFocus={(event) => {
                      // Reached by keyboard: bring it into the middle.
                      if (event.currentTarget.matches(":focus-visible")) {
                        wheel.current?.scrollTo({ top: index * STEP, behavior: "smooth" });
                      }
                    }}
                  >
                    <span className={styles.ring}>
                      <Logo size="100%" />
                    </span>
                    <span className={styles.bead} />
                    <span className={styles.when}>{stop.when}</span>
                    <span className={styles.name}>
                      {stop.name}
                      {stop.done && <Check />}
                    </span>
                    <span className={styles.title}>
                      <span className={styles.titleName}>{stop.name}</span>
                      <span className={styles.titleWhen}>
                        {stop.done ? (
                          <span className={styles.doneWord}>
                            <Check />
                            {stop.done}
                          </span>
                        ) : (
                          stop.when
                        )}
                      </span>
                    </span>
                  </a>
                  {stop.extra && <div className={styles.extra}>{stop.extra}</div>}
                </li>
              ))}
            </ol>
          </nav>
        </div>
      </div>
    </div>
  );
}
