import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshData, readTables, tablesFile, writeTables } from "../../server";

type Tables = typeof import("@/lib/server/tables");

const TAB = "Test";
const COLUMNS = ["ID", "A", "B", "C"] as const;

let dir: string;
let tables: Tables;

beforeEach(async () => {
  dir = await freshData();
  tables = await import("@/lib/server/tables");
});

afterEach(() => vi.restoreAllMocks());

/** Every test also proves it wrote into its own directory, never into .data/. */
const wroteHere = () => expect(existsSync(tablesFile(dir))).toBe(true);

const add = (id: string, a = "", b = "", c = "") =>
  tables.appendRow(TAB, COLUMNS, { ID: id, A: a, B: b, C: c });

describe("firstFreeRow", () => {
  it("finds the first blank row below the header", () => {
    expect(tables.firstFreeRow([["H"], ["a"], ["", false], ["b"]])).toBe(3);
  });

  it("returns null when every row is taken", () => {
    expect(tables.firstFreeRow([["H"], ["a"]])).toBeNull();
  });

  it("treats unticked checkboxes as free", () => {
    expect(tables.firstFreeRow([["H"], ["FALSE", ""]])).toBe(2);
  });
});

describe("rows by column name", () => {
  it("reads back what was appended", async () => {
    await add("1", "a", "b", "c");
    const [row] = await tables.readRows(TAB, COLUMNS);
    expect(row).toEqual({ rowNumber: 2, values: { ID: "1", A: "a", B: "b", C: "c" } });
    wroteHere();
  });

  it("follows columns moved by hand", async () => {
    await add("1", "a", "b", "c");
    await tables.readRows(TAB, COLUMNS); // header is now remembered
    const data = await readTables(dir);
    data[TAB] = { header: ["C", "ID", "B", "A"], rows: [["c", "1", "b", "a"]] };
    await writeTables(dir, data);

    const [row] = await tables.readRows(TAB, COLUMNS);
    expect(row.values).toEqual({ ID: "1", A: "a", B: "b", C: "c" });
    wroteHere();
  });

  it("leaves a column added by hand untouched", async () => {
    await add("1", "a", "b", "c");
    const data = await readTables(dir);
    data[TAB].header.push("Notiz");
    data[TAB].rows[0].push("meins");
    await writeTables(dir, data);

    const [row] = await tables.readRows(TAB, COLUMNS);
    await tables.updateRow(TAB, COLUMNS, row, { ...row.values, A: "neu" });

    const after = await readTables(dir);
    expect(after[TAB].rows[0]).toEqual(["1", "neu", "b", "c", "meins"]);
    wroteHere();
  });
});

describe("updateRow", () => {
  it("keeps a change made after the row was read", async () => {
    await add("1", "a", "b", "c");
    const [stale] = await tables.readRows(TAB, COLUMNS);
    const data = await readTables(dir);
    data[TAB].rows[0][2] = "von Hand";
    await writeTables(dir, data);

    await tables.updateRow(TAB, COLUMNS, stale, { ...stale.values, C: "neu" });

    const [row] = await tables.readRows(TAB, COLUMNS);
    expect(row.values).toEqual({ ID: "1", A: "a", B: "von Hand", C: "neu" });
    wroteHere();
  });

  it("finds a row that moved up after a delete", async () => {
    await add("1", "eins");
    await add("2", "zwei");
    const [first, second] = await tables.readRows(TAB, COLUMNS);
    await tables.deleteRow(TAB, COLUMNS, first);

    await tables.updateRow(TAB, COLUMNS, second, { ...second.values, A: "neu" }); // stale row 3

    const rows = await tables.readRows(TAB, COLUMNS);
    expect(rows).toEqual([{ rowNumber: 2, values: { ID: "2", A: "neu", B: "", C: "" } }]);
    wroteHere();
  });

  it("refuses to guess when the key is there twice", async () => {
    await add("x", "eins");
    const [stored] = await tables.readRows(TAB, COLUMNS);
    const data = await readTables(dir);
    data[TAB].rows = [["z", "", "", ""], ["x", "eins", "", ""], ["x", "zwei", "", ""]];
    await writeTables(dir, data);

    await expect(tables.updateRow(TAB, COLUMNS, stored, { ...stored.values, A: "neu" })).rejects.toThrow(
      "more than once",
    );
    wroteHere();
  });

  it("says so when the row is gone", async () => {
    await add("1");
    const [stored] = await tables.readRows(TAB, COLUMNS);
    await tables.deleteRow(TAB, COLUMNS, stored);
    await expect(tables.updateRow(TAB, COLUMNS, stored, { ...stored.values, A: "neu" })).rejects.toThrow(
      "deleted",
    );
  });
});
