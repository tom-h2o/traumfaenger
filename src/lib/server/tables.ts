import "server-only";
import { JWT } from "google-auth-library";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { ConfigError, isProduction } from "./env";

/**
 * Row storage on top of one Google Sheet. Columns are found by their header
 * text, not by position, so the sheet can be rearranged by hand without
 * breaking the app. Without Google credentials, development uses a JSON file.
 */

export type Row = Record<string, string>;
/** A row as stored, with its 1-based row number in the sheet. */
export type StoredRow = { rowNumber: number; values: Row };
/** A cell to write. Null leaves untouched what the sheet holds there. */
type Cell = string | null;

type Backend = {
  /** Returns the header row, or null when the tab does not exist yet. */
  header(tab: string): Promise<string[] | null>;
  createTab(tab: string): Promise<void>;
  writeHeader(tab: string, header: string[]): Promise<void>;
  /** Everything in the tab, the header row first. */
  table(tab: string): Promise<string[][]>;
  append(tab: string, row: Cell[]): Promise<void>;
  update(tab: string, rowNumber: number, row: Cell[]): Promise<void>;
  /** Takes a row out of the tab; the rows below move up. */
  remove(tab: string, rowNumber: number): Promise<void>;
  /** Replaces every row below the header. */
  replace(tab: string, rows: Cell[][]): Promise<void>;
};

// --- Google Sheets ---------------------------------------------------------

function serviceAccount(): { client_email: string; private_key: string } {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON!;
  try {
    const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    return JSON.parse(text);
  } catch {
    throw new ConfigError("GOOGLE_SERVICE_ACCOUNT_JSON ist kein gültiges JSON.");
  }
}

/**
 * A request to Google that did not go through. `status` is 0 when no answer
 * arrived at all.
 */
class SheetsError extends Error {
  /**
   * A row was to be added, and nobody knows whether it was: Google may have
   * stored it before the answer got lost or turned into an error. Adding it
   * again could write the row a second time.
   */
  unsure = false;

  constructor(
    public status: number,
    detail: string,
  ) {
    super(`Google Sheets ${status}: ${detail.slice(0, 300)}`);
    this.name = "SheetsError";
  }
}

let jwt: JWT | null = null;

async function sheets(pathAndQuery: string, init: { method?: string; body?: unknown } = {}) {
  const sheetId = process.env.GOOGLE_SHEET_ID;
  if (!sheetId) throw new ConfigError("Einstellung GOOGLE_SHEET_ID fehlt.");
  if (!jwt) {
    const account = serviceAccount();
    jwt = new JWT({
      email: account.client_email,
      key: account.private_key,
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
  }
  const { token } = await jwt.getAccessToken();
  let response: Response;
  let answer: string;
  try {
    response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}${pathAndQuery}`, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    answer = await response.text();
  } catch (error) {
    throw new SheetsError(0, error instanceof Error ? error.message : "keine Antwort");
  }
  if (!response.ok) throw new SheetsError(response.status, answer);
  try {
    return JSON.parse(answer);
  } catch {
    throw new SheetsError(0, "Antwort nicht lesbar");
  }
}

/** A1 range for a tab, quoted so names with spaces or umlauts work. */
const range = (tab: string, cells = "") =>
  encodeURIComponent(`'${tab.replace(/'/g, "''")}'${cells ? `!${cells}` : ""}`);

// RAW keeps text as typed: a transcript starting with "=" must not become a formula.
const RAW = "valueInputOption=RAW";

/** True for a row that holds nothing yet: empty cells and unticked checkboxes. */
const isBlank = (cells: unknown[]) =>
  cells.every((cell) => cell === "" || cell === false || cell === "FALSE" || cell == null);

/**
 * The first row below the header that is still free, counted from 1, or null
 * when there is none among the rows read.
 */
export function firstFreeRow(all: unknown[][]): number | null {
  const index = all.findIndex((cells, row) => row > 0 && isBlank(cells));
  return index > 0 ? index + 1 : null;
}

const googleBackend: Backend = {
  async header(tab) {
    const meta = await sheets("?fields=sheets.properties.title");
    const exists = meta.sheets?.some(
      (s: { properties: { title: string } }) => s.properties.title === tab,
    );
    if (!exists) return null;
    const data = await sheets(`/values/${range(tab, "1:1")}`);
    return (data.values?.[0] ?? []) as string[];
  },
  async createTab(tab) {
    await sheets(":batchUpdate", {
      method: "POST",
      body: { requests: [{ addSheet: { properties: { title: tab } } }] },
    });
  },
  async writeHeader(tab, header) {
    await sheets(`/values/${range(tab, "1:1")}?${RAW}`, {
      method: "PUT",
      body: { values: [header] },
    });
  },
  async table(tab) {
    const data = await sheets(`/values/${range(tab)}`);
    return (data.values ?? []) as string[][];
  },
  async append(tab, row) {
    // Google's own append treats prepared rows as data, for example a column of
    // unticked checkboxes reaching down to row 1000, and would write below them,
    // far out of sight. So the first row that is really free is looked up here.
    const data = await sheets(`/values/${range(tab)}?valueRenderOption=UNFORMATTED_VALUE`);
    const free = firstFreeRow((data.values ?? []) as unknown[][]);
    try {
      if (free !== null) return await googleBackend.update(tab, free, row);
      await sheets(`/values/${range(tab, "A1")}:append?${RAW}&insertDataOption=INSERT_ROWS`, {
        method: "POST",
        body: { values: [row] },
      });
    } catch (error) {
      // With 4xx Google has refused the request before writing anything. After
      // any other failure the row may be there, and looking for a free row
      // again would find the next one.
      if (error instanceof SheetsError) error.unsure = error.status === 0 || error.status >= 500;
      throw error;
    }
  },
  async update(tab, rowNumber, row) {
    await sheets(`/values/${range(tab, `A${rowNumber}`)}?${RAW}`, {
      method: "PUT",
      body: { values: [row] },
    });
  },
  async remove(tab, rowNumber) {
    const meta = await sheets("?fields=sheets.properties(sheetId,title)");
    const found = meta.sheets?.find(
      (s: { properties: { title: string } }) => s.properties.title === tab,
    );
    if (!found) return;
    await sheets(":batchUpdate", {
      method: "POST",
      body: {
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId: found.properties.sheetId,
                dimension: "ROWS",
                startIndex: rowNumber - 1,
                endIndex: rowNumber,
              },
            },
          },
        ],
      },
    });
  },
  async replace(tab, rows) {
    await sheets(`/values/${range(tab, "A2:ZZ")}:clear`, {
      method: "POST",
      body: {},
    });
    if (rows.length === 0) return;
    await sheets(`/values/${range(tab, "A2")}?${RAW}`, {
      method: "PUT",
      body: { values: rows },
    });
  },
};

// --- Local file (development only) -----------------------------------------

type LocalData = Record<string, { header: string[]; rows: string[][] }>;
const localFile = path.join(process.cwd(), ".data", "tables.json");

async function loadLocal(): Promise<LocalData> {
  try {
    return JSON.parse(await readFile(localFile, "utf8")) as LocalData;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

// One change at a time: two requests rewriting the file at once would lose one of them.
let localChanges: Promise<void> = Promise.resolve();

function changeLocal(change: (data: LocalData) => void): Promise<void> {
  const done = localChanges.then(async () => {
    const data = await loadLocal();
    change(data);
    await mkdir(path.dirname(localFile), { recursive: true });
    // Written beside the file and moved into place, so a read never meets half a file.
    await writeFile(`${localFile}.neu`, JSON.stringify(data, null, 2));
    await rename(`${localFile}.neu`, localFile);
  });
  localChanges = done.catch(() => undefined);
  return done;
}

const localBackend: Backend = {
  header: async (tab) => (await loadLocal())[tab]?.header ?? null,
  createTab: (tab) => changeLocal((d) => void (d[tab] = { header: [], rows: [] })),
  writeHeader: (tab, header) => changeLocal((d) => void (d[tab].header = header)),
  table: async (tab) => {
    const stored = (await loadLocal())[tab];
    return stored ? [stored.header, ...stored.rows] : [];
  },
  append: (tab, row) => changeLocal((d) => void d[tab].rows.push(row.map((cell) => cell ?? ""))),
  update: (tab, rowNumber, row) =>
    changeLocal((d) => {
      const before = d[tab].rows[rowNumber - 2] ?? [];
      d[tab].rows[rowNumber - 2] = row.map((cell, i) => cell ?? before[i] ?? "");
    }),
  remove: (tab, rowNumber) => changeLocal((d) => void d[tab].rows.splice(rowNumber - 2, 1)),
  replace: (tab, rows) =>
    changeLocal((d) => void (d[tab].rows = rows.map((row) => row.map((cell) => cell ?? "")))),
};

// --- Shared ----------------------------------------------------------------

function backend(): Backend {
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) return googleBackend;
  if (isProduction) throw new ConfigError("Einstellung GOOGLE_SERVICE_ACCOUNT_JSON fehlt.");
  return localBackend;
}

// Headers change rarely, so they are remembered. Every read brings the header
// along and corrects what is remembered, see readRows.
const headers = new Map<string, Promise<string[]>>();

/**
 * Makes sure the tab exists and has every column we need, adding missing ones
 * at the end. Existing columns, including ones we do not know, stay untouched.
 */
function ensureHeader(tab: string, columns: readonly string[]): Promise<string[]> {
  const cached = headers.get(tab);
  if (cached) return cached;
  const pending = (async () => {
    const store = backend();
    const existing = await store.header(tab);
    if (existing === null) await store.createTab(tab);
    const header = existing ?? [];
    const missing = columns.filter((column) => !header.includes(column));
    if (missing.length === 0) return header;
    const complete = [...header, ...missing];
    await store.writeHeader(tab, complete);
    return complete;
  })();
  headers.set(tab, pending);
  pending.catch(() => headers.delete(tab));
  return pending;
}

/**
 * The cells of a row in the sheet's column order. Columns the app does not know,
 * say ones added by hand, are left as they are: writing back what was read from
 * them would turn a ticked checkbox or a date into plain text.
 */
const toCells = (header: string[], columns: readonly string[], values: Row): Cell[] =>
  header.map((column) => (columns.includes(column) ? (values[column] ?? "") : null));

/**
 * Runs `work` with the tab's header. If it fails, the remembered header may be
 * out of date (the tab was renamed or deleted by hand), so it is looked up
 * afresh and the work tried once more. Not when a row may already have been
 * added: trying again would write it twice.
 */
async function withHeader<T>(
  tab: string,
  columns: readonly string[],
  work: (header: string[]) => Promise<T>,
): Promise<T> {
  const remembered = headers.has(tab);
  try {
    return await work(await ensureHeader(tab, columns));
  } catch (error) {
    if (!remembered || (error instanceof SheetsError && error.unsure)) throw error;
    headers.delete(tab);
    return work(await ensureHeader(tab, columns));
  }
}

export function readRows(tab: string, columns: readonly string[]): Promise<StoredRow[]> {
  return withHeader(tab, columns, async (remembered) => {
    const [found = [], ...rows] = await backend().table(tab);
    let header = remembered;
    // Columns moved, added or deleted by hand since the header was remembered:
    // what the sheet says now counts, or cells would be read from and written
    // to the wrong columns. Changing a row always follows reading it, so that
    // write sees the corrected header too.
    if (found.length !== remembered.length || found.some((column, i) => column !== remembered[i])) {
      headers.delete(tab);
      if (columns.every((column) => found.includes(column)))
        headers.set(tab, Promise.resolve(found));
      // Missing columns are added at the end, which leaves the cells read above where they are.
      header = await ensureHeader(tab, columns);
    }
    return rows.map((cells, index) => ({
      rowNumber: index + 2,
      values: Object.fromEntries(header.map((column, i) => [column, cells[i] ?? ""])),
    }));
  });
}

// One change per tab at a time. Two appends must not pick the same free row,
// and a row must not move, because one above it was deleted, between being
// found and being written.
const turns = new Map<string, Promise<unknown>>();

function inTurn<T>(tab: string, work: () => Promise<T>): Promise<T> {
  const turn = (turns.get(tab) ?? Promise.resolve()).then(work);
  turns.set(
    tab,
    turn.catch(() => undefined),
  );
  return turn;
}

/**
 * A row that was read earlier as it is now, or null when it is gone. Deleting
 * a row moves those below it up, so a row number may be out of date by the
 * time it is used, and its cells may have been changed meanwhile. The first of
 * the app's columns identifies a row (ID, date, week, name of the setting).
 */
async function locate(
  tab: string,
  columns: readonly string[],
  stored: StoredRow,
): Promise<StoredRow | null> {
  const key = columns[0];
  const wanted = stored.values[key];
  const rows = await readRows(tab, columns);
  const inPlace = rows.find((row) => row.rowNumber === stored.rowNumber && row.values[key] === wanted);
  if (inPlace) return inPlace;
  const moved = wanted ? rows.filter((row) => row.values[key] === wanted) : [];
  if (moved.length > 1) throw new Error(`"${tab}" holds "${wanted}" more than once.`);
  return moved[0] ?? null;
}

export function appendRow(tab: string, columns: readonly string[], values: Row): Promise<void> {
  return inTurn(tab, () =>
    withHeader(tab, columns, (header) => backend().append(tab, toCells(header, columns, values))),
  );
}

/**
 * Changes some cells of a stored row; every other cell keeps its value. Only
 * the cells in which `changes` differs from `stored` are written, onto the row
 * as it is now: a caller that read the row a while ago does not put back what
 * somebody else has changed since.
 */
export function updateRow(
  tab: string,
  columns: readonly string[],
  stored: StoredRow,
  changes: Row,
): Promise<void> {
  return inTurn(tab, () =>
    withHeader(tab, columns, async () => {
      const now = await locate(tab, columns, stored);
      if (now === null) throw new Error(`A row of "${tab}" was deleted before it was changed.`);
      const changed = Object.fromEntries(
        Object.entries(changes).filter(([column, value]) => value !== stored.values[column]),
      );
      // locate has read the tab, so this is the header as it is now.
      const header = await ensureHeader(tab, columns);
      await backend().update(tab, now.rowNumber, toCells(header, columns, { ...now.values, ...changed }));
    }),
  );
}

/**
 * Deletes a stored row; a row that is already gone counts as deleted. Read the
 * rows again afterwards: those below it have moved up.
 */
export function deleteRow(tab: string, columns: readonly string[], stored: StoredRow): Promise<void> {
  return inTurn(tab, () =>
    withHeader(tab, columns, async () => {
      // Looked up inside, so that a second try never deletes the row that moved up.
      const now = await locate(tab, columns, stored);
      if (now !== null) await backend().remove(tab, now.rowNumber);
    }),
  );
}

/** Replaces the whole content of a tab that the app computes itself. */
export function replaceRows(tab: string, columns: readonly string[], rows: Row[]): Promise<void> {
  return inTurn(tab, () =>
    withHeader(tab, columns, (header) =>
      backend().replace(
        tab,
        rows.map((values) => toCells(header, columns, values)),
      ),
    ),
  );
}
