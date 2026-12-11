// Writes public/sw.js from the template with this build's version filled in,
// so every deployment makes browsers refresh their cached page shells.
import { readFile, writeFile } from "node:fs/promises";

const version =
  process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.VERCEL_DEPLOYMENT_ID ?? `lokal-${Date.now()}`;
const template = await readFile(new URL("./sw-template.js", import.meta.url), "utf8");
await writeFile(new URL("../public/sw.js", import.meta.url), template.replace("__VERSION__", version));
console.log(`Service Worker geschrieben (Version ${version}).`);
