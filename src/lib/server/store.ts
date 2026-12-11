import "server-only";
import { get, put } from "@vercel/blob";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ConfigError, isProduction } from "./env";

/**
 * Small private JSON store. In production it lives in a private Vercel Blob
 * store, because a running deployment cannot write to its own project. Without
 * Blob credentials, development falls back to files under .data/.
 */

const hasBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const localDir = path.join(process.cwd(), ".data");

function assertAvailable() {
  if (!hasBlob && isProduction) {
    throw new ConfigError("Vercel Blob ist nicht verbunden (BLOB_READ_WRITE_TOKEN fehlt).");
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
