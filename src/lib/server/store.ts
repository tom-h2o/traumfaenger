import "server-only";
import { del, get, put } from "@vercel/blob";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ConfigError, isProduction } from "./env";

/**
 * Small private store for JSON and files. In production it lives in a private Vercel Blob
 * store, because a running deployment cannot write to its own project. Without
 * Blob credentials, development falls back to files under .data/.
 */

const hasBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
// TRAUM_DATA_DIR lets tests use a directory of their own.
const localDir = process.env.TRAUM_DATA_DIR || path.join(process.cwd(), ".data");

function assertAvailable() {
  if (!hasBlob && isProduction) {
    throw new ConfigError("Der Blob-Speicher ist noch nicht mit dem Projekt verbunden.");
  }
}

export async function readJson<T>(name: string): Promise<T | null> {
  assertAvailable();
  if (hasBlob) {
    // Auth state must never be served from the CDN cache.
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
