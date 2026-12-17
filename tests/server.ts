import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { vi } from "vitest";

export type Tables = Record<string, { header: string[]; rows: string[][] }>;

/**
 * Points the local development backend at a new empty directory and forgets
 * every module, so caches such as remembered headers start empty. Import the
 * server modules dynamically after calling this.
 */
export async function freshData(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "traum-"));
  process.env.TRAUM_DATA_DIR = dir;
  vi.resetModules();
  return dir;
}

export const tablesFile = (dir: string) => path.join(dir, "tables.json");

export const readTables = async (dir: string): Promise<Tables> =>
  JSON.parse(await readFile(tablesFile(dir), "utf8")) as Tables;

/** Changes tables.json the way a person changes the Sheet by hand. */
export const writeTables = (dir: string, data: Tables) => writeFile(tablesFile(dir), JSON.stringify(data));
