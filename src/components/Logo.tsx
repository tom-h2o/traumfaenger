import { starPath, webHole, webPath } from "@/lib/web-geometry.mjs";
import styles from "./Logo.module.css";

const SIZE = 240;
const CENTER = SIZE / 2;
const RADIUS = 100;
const WEB = webPath(CENTER, CENTER, RADIUS);
const STAR = starPath(CENTER, CENTER, webHole(RADIUS) * 0.62);

/**
 * The dreamcatcher: ring, web and a star in the middle.
 * - `weave="once"` draws the thread from the ring inwards, as on the splash.
 * - `weave="loop"` keeps weaving slowly, as while listening.
 */
export function Logo({
  size = 120,
  weave = "none",
  className,
}: {
  size?: number | string;
  weave?: "none" | "once" | "loop";
  className?: string;
}) {
  return (
    <svg
      className={`${styles.logo} ${className ?? ""}`}
      data-weave={weave}
      width={size}
      height={size}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      aria-hidden="true"
    >
      <circle className={styles.ring} cx={CENTER} cy={CENTER} r={RADIUS} />
      <path className={styles.web} d={WEB} pathLength={1} />
      {weave === "loop" && <path className={styles.thread} d={WEB} pathLength={1} />}
      <path className={styles.star} d={STAR} />
    </svg>
  );
}
