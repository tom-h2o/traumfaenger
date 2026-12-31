import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("google-auth-library", () => ({
  JWT: class {
    getAccessToken = async () => ({ token: "test" });
  },
}));

type Tables = typeof import("@/lib/server/tables");

const TAB = "Test";
const COLUMNS = ["ID", "A"] as const;

/** A Google Sheet in memory: its tabs, each a list of rows with the header first. */
let sheet: Record<string, string[][]>;
/** Decides what Google answers to the next write of a row, after the row was written. */
let afterWrite: (() => Response | "lost") | null;
/** How many of the next reads of rows Google answers with an error. */
let failingReads: number;

const ok = (body: unknown = {}) => new Response(JSON.stringify(body));

async function google(url: string, init: RequestInit = {}): Promise<Response> {
  const { pathname, searchParams } = new URL(url);
  const method = init.method ?? "GET";
  const rest = decodeURIComponent(pathname.split("/spreadsheets/sheet-id")[1]);
  if (rest === "" && searchParams.get("fields")) {
    return ok({ sheets: Object.keys(sheet).map((title) => ({ properties: { title, sheetId: 1 } })) });
  }
  if (rest === ":batchUpdate") {
    const [{ addSheet }] = (JSON.parse(init.body as string) as { requests: { addSheet?: { properties: { title: string } } }[] })
      .requests;
    if (addSheet) sheet[addSheet.properties.title] = [];
    return ok();
  }
  const values = /^\/values\/'([^']+)'(?:!([A-Z0-9:]+))?(:append)?$/.exec(rest);
  if (!values) return ok();
  const [, tab, cells, append] = values;
  const rows = sheet[tab];
  if (!rows) return new Response(`Unable to parse range: ${tab}`, { status: 400 });
  if (method === "GET" && cells !== "1:1" && failingReads > 0) {
    failingReads -= 1;
    return new Response("Backend error", { status: 503 });
  }
  if (method === "GET") return ok({ values: cells === "1:1" ? rows.slice(0, 1) : rows });

  const [row] = (JSON.parse(init.body as string) as { values: string[][] }).values;
  if (cells === "1:1") rows[0] = row;
  else if (append) rows.push(row);
  else rows[Number(cells!.slice(1)) - 1] = row;
  const answer = cells === "1:1" ? null : afterWrite?.();
  afterWrite = null;
  if (answer === "lost") throw new TypeError("fetch failed");
  return answer ?? ok();
}

let tables: Tables;

beforeEach(async () => {
  sheet = { [TAB]: [["ID", "A"]] };
  afterWrite = null;
  failingReads = 0;
  vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_JSON", JSON.stringify({ client_email: "a@b.c", private_key: "k" }));
  vi.stubEnv("GOOGLE_SHEET_ID", "sheet-id");
  vi.stubGlobal("fetch", vi.fn(google));
  vi.resetModules();
  tables = await import("@/lib/server/tables");
  // From here on the header is remembered.
  await tables.appendRow(TAB, COLUMNS, { ID: "a", A: "1" });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ids = () => sheet[TAB].slice(1).map((row) => row[0]);

describe("a write to the Google Sheet that fails", () => {
  it("is not sent a second time when Google stored the row and then answered with an error", async () => {
    afterWrite = () => new Response("Internal error", { status: 500 });

    await expect(tables.appendRow(TAB, COLUMNS, { ID: "b", A: "2" })).rejects.toThrow("Google Sheets 500");

    expect(ids()).toEqual(["a", "b"]);
  });

  it("is not sent a second time into the next free row either", async () => {
    // Rows prepared by hand: the app writes into the first one that is free.
    sheet[TAB].push(["", ""], ["", ""]);
    afterWrite = () => new Response("Internal error", { status: 500 });

    await expect(tables.appendRow(TAB, COLUMNS, { ID: "b", A: "2" })).rejects.toThrow("Google Sheets 500");

    expect(ids()).toEqual(["a", "b", ""]);
  });

  it("is not sent a second time when the answer never arrived", async () => {
    afterWrite = () => "lost";

    await expect(tables.appendRow(TAB, COLUMNS, { ID: "b", A: "2" })).rejects.toThrow();

    expect(ids()).toEqual(["a", "b"]);
  });

  it("is tried again when the tab was renamed by hand since its header was remembered", async () => {
    delete sheet[TAB];

    await tables.appendRow(TAB, COLUMNS, { ID: "b", A: "2" });

    // The tab is made anew, and the row lands in it.
    expect(sheet[TAB]).toEqual([["ID", "A"], ["b", "2"]]);
  });

  it("is tried again when it only changes a row in place", async () => {
    afterWrite = () => new Response("Internal error", { status: 500 });
    const [row] = await tables.readRows(TAB, COLUMNS);

    await tables.updateRow(TAB, COLUMNS, row, { A: "neu" });

    expect(sheet[TAB]).toEqual([["ID", "A"], ["a", "neu"]]);
  });
});

describe("a read of the Google Sheet that fails once", () => {
  it("is tried again, as it changes nothing", async () => {
    failingReads = 1;
    expect((await tables.readRows(TAB, COLUMNS)).map((row) => row.values.ID)).toEqual(["a"]);
  });
});
