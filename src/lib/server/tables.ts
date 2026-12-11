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

type Backend = {
  /** Returns the header row, or null when the tab does not exist yet. */
  header(tab: string): Promise<string[] | null>;
  createTab(tab: string): Promise<void>;
  writeHeader(tab: string, header: string[]): Promise<void>;
  rows(tab: string): Promise<string[][]>;
  append(tab: string, row: string[]): Promise<void>;
  update(tab: string, rowNumber: number, row: string[]): Promise<void>;
  /** Replaces every row below the header. */
  replace(tab: string, rows: string[][]): Promise<void>;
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
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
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
  async rows(tab) {
    const data = await sheets(`/values/${range(tab)}`);
    return ((data.values ?? []) as string[][]).slice(1);
  },
  async append(tab, row) {
    await sheets(`/values/${range(tab, "A1")}:append?${RAW}&insertDataOption=INSERT_ROWS`, {
      method: "POST",
      body: { values: [row] },
    });
  },
  async update(tab, rowNumber, row) {
    await sheets(`/values/${range(tab, `A${rowNumber}`)}?${RAW}`, {
      method: "PUT",
      body: { values: [row] },
    });
  },
  async replace(tab, rows) {
    await sheets(`/values/${range(tab, "A2:ZZ")}:clear`, { method: "POST", body: {} });
    if (rows.length === 0) return;
    await sheets(`/values/${range(tab, "A2")}?${RAW}`, { method: "PUT", body: { values: rows } });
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
  rows: async (tab) => (await loadLocal())[tab]?.rows ?? [],
  append: (tab, row) => changeLocal((d) => void d[tab].rows.push(row)),
  update: (tab, rowNumber, row) => changeLocal((d) => void (d[tab].rows[rowNumber - 2] = row)),
  replace: (tab, rows) => changeLocal((d) => void (d[tab].rows = rows)),
};

// --- Shared ----------------------------------------------------------------

function backend(): Backend {
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) return googleBackend;
  if (isProduction) throw new ConfigError("Einstellung GOOGLE_SERVICE_ACCOUNT_JSON fehlt.");
  return localBackend;
}

// Headers change rarely, so one lookup per server instance is enough.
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

const toCells = (header: string[], values: Row) => header.map((column) => values[column] ?? "");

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
  return withHeader(tab, columns, async (header) => {
    const rows = await backend().rows(tab);
    return rows.map((cells, index) => ({
      rowNumber: index + 2,
      values: Object.fromEntries(header.map((column, i) => [column, cells[i] ?? ""])),
    }));
  });
}

export function appendRow(tab: string, columns: readonly string[], values: Row): Promise<void> {
  return withHeader(tab, columns, (header) => backend().append(tab, toCells(header, values)));
}

/** Changes some cells of a stored row; every other cell keeps its value. */
export function updateRow(
  tab: string,
  columns: readonly string[],
  stored: StoredRow,
  changes: Row,
): Promise<void> {
  return withHeader(tab, columns, (header) =>
    backend().update(tab, stored.rowNumber, toCells(header, { ...stored.values, ...changes })),
  );
}

/** Replaces the whole content of a tab that the app computes itself. */
export function replaceRows(tab: string, columns: readonly string[], rows: Row[]): Promise<void> {
  return withHeader(tab, columns, (header) =>
    backend().replace(
      tab,
      rows.map((values) => toCells(header, values)),
    ),
  );
}
