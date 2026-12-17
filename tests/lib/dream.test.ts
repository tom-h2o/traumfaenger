import { describe, expect, it } from "vitest";
import { imagePath, isNightNote, isUnwritten, nightDate, shiftDate, weekStart } from "@/lib/dream";
import { dream } from "../factories";

describe("nightDate", () => {
  it("counts an afternoon to the same day", () => {
    expect(nightDate(new Date(2026, 11, 16, 14, 59))).toBe("2026-12-16");
  });

  it("counts an evening from 15:00 to the next morning", () => {
    expect(nightDate(new Date(2026, 11, 16, 15, 0))).toBe("2026-12-17");
  });

  it("crosses the year", () => {
    expect(nightDate(new Date(2026, 11, 31, 22, 0))).toBe("2027-01-01");
  });
});

describe("weekStart", () => {
  it("goes back from Sunday to Monday", () => {
    expect(weekStart("2026-12-20")).toBe("2026-12-14");
  });

  it("keeps a Monday", () => {
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
  });

  it("stays on Monday across the clock changes", () => {
    expect(weekStart("2026-03-29")).toBe("2026-03-23");
    expect(weekStart("2026-10-25")).toBe("2026-10-19");
  });
});

describe("shiftDate", () => {
  it("crosses year and month ends", () => {
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDate("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("imagePath", () => {
  it("keeps the app path whatever host was stored", () => {
    expect(imagePath(dream({ imageUrl: "https://old.host/api/image?id=a" }))).toBe("/api/image?id=a");
  });

  it("refuses other paths and empty links", () => {
    expect(imagePath(dream({ imageUrl: "https://x.test/elsewhere" }))).toBeNull();
    expect(imagePath(dream({ imageUrl: "" }))).toBeNull();
  });
});

describe("dream states", () => {
  it("knows a night note not yet told", () => {
    expect(isNightNote(dream({ nightNote: "Boot" }))).toBe(true);
    expect(isNightNote(dream({ nightNote: "Boot", title: "T" }))).toBe(false);
  });

  it("knows a dream saved without an entry", () => {
    expect(isUnwritten(dream({ transcript: "x" }))).toBe(true);
    expect(isUnwritten(dream({ transcript: "x", summary: "y" }))).toBe(false);
  });
});
