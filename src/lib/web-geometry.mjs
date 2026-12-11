// Geometry of the dreamcatcher web, shared by the app and the icon script.
// Plain JavaScript so Node can run it without a build step.

/** Number of points where the web is tied to the ring. */
export const SPOKES = 7;
/** Number of rounds the thread makes towards the centre. */
export const ROUNDS = 9;

/**
 * The web as a list of rounds. Each round is a closed polygon whose corners sit
 * on the middle of the previous round's edges, the way a real web is knotted.
 * @param {number} cx
 * @param {number} cy
 * @param {number} radius Radius of the ring.
 * @returns {{ x: number, y: number }[][]}
 */
export function webRounds(cx, cy, radius) {
  const step = (2 * Math.PI) / SPOKES;
  const shrink = Math.cos(step / 2);
  const rounds = [];
  for (let round = 0; round < ROUNDS; round++) {
    const r = radius * shrink ** round;
    const offset = -Math.PI / 2 + (round * step) / 2;
    const points = [];
    for (let i = 0; i < SPOKES; i++) {
      const angle = offset + i * step;
      points.push({ x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
    }
    rounds.push(points);
  }
  return rounds;
}

const fmt = (n) => Number(n.toFixed(2));

/**
 * One continuous SVG path through all rounds, from the ring inwards, so the
 * thread can be drawn as if it were being woven.
 * @param {number} cx
 * @param {number} cy
 * @param {number} radius
 */
export function webPath(cx, cy, radius) {
  return webRounds(cx, cy, radius)
    .map((points) => {
      const [first, ...rest] = points;
      const lines = rest.map((p) => `L${fmt(p.x)} ${fmt(p.y)}`).join("");
      return `M${fmt(first.x)} ${fmt(first.y)}${lines}Z`;
    })
    .join("");
}

/** Radius of the free space left in the middle of the web. */
export function webHole(radius) {
  return radius * Math.cos(Math.PI / SPOKES) ** ROUNDS;
}

/**
 * A four-pointed star, the kind that glints.
 * @param {number} cx
 * @param {number} cy
 * @param {number} size Distance from centre to the tip.
 */
export function starPath(cx, cy, size) {
  const waist = size * 0.22;
  const points = [];
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? size : waist;
    const angle = -Math.PI / 2 + (i * Math.PI) / 4;
    points.push(`${fmt(cx + r * Math.cos(angle))} ${fmt(cy + r * Math.sin(angle))}`);
  }
  return `M${points.join("L")}Z`;
}
