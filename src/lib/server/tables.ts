import "server-only";
import { JWT } from "google-auth-library";
import { mkdir, readFile, writeFile } from "node:fs/promises";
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
  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}${pathAndQuery}`,
    {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    },
  );
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Google Sheets ${response.status}: ${detail.slice(0, 300)}`);
  }
  return response.json();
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

// One append per tab at a time, so that two of them never pick the same free row.
const appends = new Map<string, Promise<void>>();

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
  append(tab, row) {
    const turn = (appends.get(tab) ?? Promise.resolve()).then(async () => {
      // Google's own append treats prepared rows as data, for example a column of
      // unticked checkboxes reaching down to row 1000, and would write below them,
      // far out of sight. So the first row that is really free is looked up here.
      const data = await sheets(`/values/${range(tab)}?valueRenderOption=UNFORMATTED_VALUE`);
      const free = firstFreeRow((data.values ?? []) as unknown[][]);
      if (free !== null) return googleBackend.update(tab, free, row);
      await sheets(`/values/${range(tab, "A1")}:append?${RAW}&insertDataOption=INSERT_ROWS`, {
        method: "POST",
        body: { values: [row] },
      });
    });
    appends.set(
      tab,
      turn.catch(() => undefined),
    );
    return turn;
  },
  async update(tab, rowNumber, row) {
    await sheets(`/values/${range(tab, `A${rowNumber}`)}?${RAW}`, {
      method: "PUT",
      body: { values: [row] },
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
    await writeFile(localFile, JSON.stringify(data, null, 2));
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
 * afresh and the work tried once more.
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
    if (!remembered) throw error;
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

export function appendRow(tab: string, columns: readonly string[], values: Row): Promise<void> {
  return withHeader(tab, columns, (header) =>
    backend().append(tab, toCells(header, columns, values)),
  );
}

/** Changes some cells of a stored row; every other cell keeps its value. */
export function updateRow(
  tab: string,
  columns: readonly string[],
  stored: StoredRow,
  changes: Row,
): Promise<void> {
  return withHeader(tab, columns, (header) =>
    backend().update(
      tab,
      stored.rowNumber,
      toCells(header, columns, { ...stored.values, ...changes }),
    ),
  );
}

/** Replaces the whole content of a tab that the app computes itself. */
export function replaceRows(tab: string, columns: readonly string[], rows: Row[]): Promise<void> {
  return withHeader(tab, columns, (header) =>
    backend().replace(
      tab,
      rows.map((values) => toCells(header, columns, values)),
    ),
  );
}
