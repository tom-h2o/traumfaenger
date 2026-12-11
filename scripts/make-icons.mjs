// Renders the home screen icons and the iOS start-up images from the logo
// geometry. Run with `npm run icons` after changing the logo.
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { starPath, webHole, webPath } from "../src/lib/web-geometry.mjs";

const NIGHT = "#0B0E1F";
const INDIGO = "#1A2048";
const AMBER = "#E8B86B";

// Fixed star positions (fractions of width and height), so every render matches.
const STARS = [
  [0.14, 0.12, 1.0], [0.82, 0.09, 0.7], [0.91, 0.31, 1.2], [0.07, 0.42, 0.8],
  [0.22, 0.86, 1.1], [0.78, 0.9, 0.9], [0.55, 0.05, 0.6], [0.93, 0.68, 0.7],
  [0.05, 0.72, 0.6], [0.4, 0.94, 0.7], [0.68, 0.17, 0.5], [0.3, 0.2, 0.5],
];

/**
 * @param {number} width
 * @param {number} height
 * @param {number} logoRadius Radius of the ring in pixels.
 */
function picture(width, height, logoRadius) {
  const cx = width / 2;
  const cy = height / 2;
  const unit = logoRadius / 100;
  const stars = STARS.map(
    ([x, y, size]) =>
      `<circle cx="${x * width}" cy="${y * height}" r="${size * unit * 1.6}" fill="#E6DFD0" opacity="${0.35 + size * 0.3}"/>`,
  ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${NIGHT}"/><stop offset="1" stop-color="${INDIGO}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="${AMBER}" stop-opacity="0.22"/><stop offset="1" stop-color="${AMBER}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#sky)"/>
  ${stars}
  <circle cx="${cx}" cy="${cy}" r="${logoRadius * 1.5}" fill="url(#glow)"/>
  <g fill="none" stroke="${AMBER}" stroke-linejoin="round">
    <circle cx="${cx}" cy="${cy}" r="${logoRadius}" stroke-width="${unit * 6}"/>
    <path d="${webPath(cx, cy, logoRadius)}" stroke-width="${unit * 1.6}" opacity="0.9"/>
  </g>
  <path d="${starPath(cx, cy, webHole(logoRadius) * 0.62)}" fill="#F4D9A0"/>
</svg>`;
}

const render = (width, height, logoRadius, file) =>
  sharp(Buffer.from(picture(width, height, logoRadius))).png().toFile(file);

await mkdir("public/splash", { recursive: true });

// Icons. iOS rounds the corners itself, so the artwork fills the square.
await render(180, 180, 58, "public/apple-touch-icon.png");
await render(192, 192, 62, "public/icon-192.png");
await render(512, 512, 165, "public/icon-512.png");
// Maskable icons may be cropped to a circle; keep the logo inside the safe zone.
await render(512, 512, 130, "public/icon-maskable-512.png");
await writeFile("src/app/icon.svg", picture(64, 64, 22));

// Start-up images: iOS only shows one whose size matches the device exactly.
// [CSS width, CSS height, pixel ratio]
export const DEVICES = [
  [393, 852, 3], // iPhone 15, 15 Pro, 16
  [430, 932, 3], // iPhone 15 Plus, 15 Pro Max, 16 Plus
  [402, 874, 3], // iPhone 16 Pro, 17, 17 Pro
  [440, 956, 3], // iPhone 16 Pro Max, 17 Pro Max
  [420, 912, 3], // iPhone Air
  [390, 844, 3], // iPhone 12 to 14, 16e
  [428, 926, 3], // iPhone 12 to 14 Pro Max and Plus
];
for (const [w, h, ratio] of DEVICES) {
  await render(w * ratio, h * ratio, w * ratio * 0.2, `public/splash/${w}x${h}.png`);
}
console.log("Icons und Startbilder erzeugt.");
