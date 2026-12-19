import styles from "./Sky.module.css";

/**
 * How bright the sky is. Brighter in the morning, dimmed in the evening, and
 * for night practice and whispering almost black with a few very faint stars.
 */
export type SkyMode = "morgen" | "standard" | "abend" | "nacht";

// A fixed scatter of stars: [left %, top %, size px, twinkle seconds].
// Fixed values keep server and browser output identical.
const STARS: [number, number, number, number][] = [
  [8, 7, 2, 9], [21, 15, 1.5, 13], [36, 5, 1, 11], [52, 11, 2.5, 15], [67, 4, 1.5, 8],
  [83, 13, 2, 12], [93, 24, 1, 10], [14, 31, 1, 14], [74, 33, 1.5, 9], [4, 52, 2, 12],
  [90, 49, 2, 16], [28, 62, 1, 10], [62, 68, 1.5, 13], [11, 78, 1.5, 11], [47, 84, 1, 9],
  [81, 81, 2.5, 14], [95, 92, 1, 12], [33, 94, 2, 15],
];

/** The night sky behind every screen: gradient plus a few slowly twinkling stars. */
export function Sky({ mode = "standard" }: { mode?: SkyMode }) {
  return (
    <div className={styles.sky} data-mode={mode} data-sky={mode} aria-hidden="true">
      {STARS.map(([left, top, size, seconds], index) => (
        <span
          key={index}
          className={styles.star}
          style={{
            left: `${left}%`,
            top: `${top}%`,
            width: size,
            height: size,
            animationDuration: `${seconds}s`,
            animationDelay: `${-index * 1.7}s`,
          }}
        />
      ))}
    </div>
  );
}
