import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { vi } from "vitest";

export type Tables = Record<string, { header: string[]; rows: string[][] }>;

/**
 * Points the local development backend, which keeps its files under
 * `<working directory>/.data`, at a new empty directory, and forgets every
 * module, so caches such as remembered headers start empty. Import the server
 * modules dynamically after calling this, and restore the mocks after each test.
 */
export async function freshData(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "traum-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  vi.resetModules();
  return dir;
}

export const tablesFile = (dir: string) => path.join(dir, ".data", "tables.json");

export const readTables = async (dir: string): Promise<Tables> =>
  JSON.parse(await readFile(tablesFile(dir), "utf8")) as Tables;

/** Changes tables.json the way a person changes the Sheet by hand. */
export const writeTables = (dir: string, data: Tables) => writeFile(tablesFile(dir), JSON.stringify(data));
