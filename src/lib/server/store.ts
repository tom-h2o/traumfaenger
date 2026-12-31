import "server-only";
import { BlobPreconditionFailedError, del, get, put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ConfigError, isProduction } from "./env";

/**
 * Small private store for JSON and files. In production it lives in a private Vercel Blob
 * store, because a running deployment cannot write to its own project. Without
 * Blob credentials, development falls back to files under .data/.
 */

const hasBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const localDir = path.join(process.cwd(), ".data");

function assertAvailable() {
  if (!hasBlob && isProduction) {
    throw new ConfigError("Der Blob-Speicher ist noch nicht mit dem Projekt verbunden.");
  }
}

export async function readJson<T>(name: string): Promise<T | null> {
  assertAvailable();
  if (hasBlob) {
    // What was just written must be read back, so never from the CDN cache.
    const result = await get(name, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200) return null;
    return (await new Response(result.stream).json()) as T;
  }
  try {
    return JSON.parse(await readFile(path.join(localDir, name), "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function writeJson(name: string, value: unknown): Promise<void> {
  assertAvailable();
  const body = JSON.stringify(value);
  if (hasBlob) {
    await put(name, body, {
      access: "private",
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: "application/json",
    });
    return;
  }
  const file = path.join(localDir, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, body);
}

// Locally one change at a time; in the Blob store the ETag decides.
let localTurn: Promise<unknown> = Promise.resolve();

/**
 * Changes a JSON value only if nobody else changed it in between: two runs at
 * the same moment do not both act on the same state. `change` gets the value
 * as stored (null when there is none) and returns the new one, or undefined
 * to leave it. It may be called more than once, so it must not act itself.
 * Returns what is stored afterwards.
 */
export async function changeJson<T>(name: string, change: (current: T | null) => T | undefined): Promise<T | null> {
  assertAvailable();
  if (!hasBlob) {
    const turn = localTurn.then(async () => {
      const current = await readJson<T>(name);
      const next = change(current);
      if (next === undefined) return current;
      await writeJson(name, next);
      return next;
    });
    localTurn = turn.catch(() => undefined);
    return turn;
  }
  for (let attempt = 0; ; attempt++) {
    const result = await get(name, { access: "private", useCache: false });
    const found = result && result.statusCode === 200 ? result : null;
    const current = found ? ((await new Response(found.stream).json()) as T) : null;
    const next = change(current);
    if (next === undefined) return current;
    try {
      await put(name, JSON.stringify(next), {
        access: "private",
        addRandomSuffix: false,
        contentType: "application/json",
        // Write only onto what was read: the same version, or still nothing.
        ...(found ? { allowOverwrite: true, ifMatch: found.blob.etag } : { allowOverwrite: false }),
      });
      return next;
    } catch (error) {
      if (attempt >= 4) throw error;
      // Someone else was quicker; read again. Creating what exists fails with another error.
      if (!(error instanceof BlobPreconditionFailedError) && found) throw error;
    }
  }
}

type Claims = Record<string, { by: string; until: number }>;

/** Who is at work on what right now. One small file: every change drops what has run out. */
const CLAIMS = "laeuft.json";

/**
 * Takes a named turn for at most `seconds`, across all running copies of the
 * server: of two requests that ask at the same moment, one gets it. Returns
 * how to give it back, or null while someone else holds it. A holder that was
 * cut off before giving it back loses it once its time is over.
 */
export async function claim(name: string, seconds: number): Promise<(() => Promise<void>) | null> {
  const by = randomUUID();
  const stored = await changeJson<Claims>(CLAIMS, (current) => {
    const now = Date.now();
    const running = Object.fromEntries(Object.entries(current ?? {}).filter(([, held]) => held.until > now));
    return running[name] ? undefined : { ...running, [name]: { by, until: now + seconds * 1000 } };
  });
  if (stored?.[name]?.by !== by) return null;
  return async () => {
    try {
      // Only while it is still ours: past its time, someone else may hold it by now.
      await changeJson<Claims>(CLAIMS, (current) => {
        if (current?.[name]?.by !== by) return undefined;
        const { [name]: mine, ...others } = current;
        void mine;
        return others;
      });
    } catch (error) {
      console.error("Ein Vortritt konnte nicht zurückgegeben werden; er läuft von selbst ab", error);
    }
  };
}

// --- Files (spoken texts, dream pictures) -----------------------------------

export type StoredFile = { data: ArrayBuffer; type: string };

// Locally the content type is kept in the name's ending.
const TYPES: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav", webp: "image/webp", png: "image/png" };
const typeOf = (name: string) => TYPES[name.split(".").pop() ?? ""] ?? "application/octet-stream";

export async function readFileBytes(name: string): Promise<StoredFile | null> {
  assertAvailable();
  if (hasBlob) {
    const result = await get(name, { access: "private" });
    if (!result || result.statusCode !== 200) return null;
    return { data: await new Response(result.stream).arrayBuffer(), type: result.blob.contentType };
  }
  try {
    const bytes = await readFile(path.join(localDir, name));
    return { data: new Uint8Array(bytes).buffer, type: typeOf(name) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function writeFileBytes(name: string, data: ArrayBuffer, type: string): Promise<void> {
  assertAvailable();
  if (hasBlob) {
    await put(name, Buffer.from(data), {
      access: "private",
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: type,
    });
    return;
  }
  const file = path.join(localDir, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(data));
}

export async function removeFile(name: string): Promise<void> {
  assertAvailable();
  if (hasBlob) {
    await del(name);
    return;
  }
  await rm(path.join(localDir, name), { force: true });
}
