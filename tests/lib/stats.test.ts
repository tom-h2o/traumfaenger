import { describe, expect, it } from "vitest";
import { countSigns, dreamsPerWeek, tagsOf, topSigns } from "@/lib/stats";
import { dream } from "../factories";

describe("countSigns", () => {
  it("merges names that differ only in case", () => {
    const signs = countSigns([
      dream({ date: "2026-12-01", people: ["Anna"] }),
      dream({ date: "2026-12-10", people: ["anna"] }),
    ]);
    expect(signs).toEqual([{ name: "Anna", kind: "Person", count: 2, lastSeen: "2026-12-10" }]);
  });

  it("keeps the latest date even when an older dream comes later", () => {
    const signs = countSigns([
      dream({ date: "2026-12-10", places: ["Meer"] }),
      dream({ date: "2026-12-01", places: ["Meer"] }),
    ]);
    expect(signs[0].lastSeen).toBe("2026-12-10");
  });

  it("counts the same word as place and oddity separately", () => {
    const signs = countSigns([dream({ date: "2026-12-01", places: ["Meer"], oddities: ["Meer"] })]);
    expect(signs.map((sign) => sign.kind).sort()).toEqual(["Ort", "Seltsames"]);
  });

  it("orders by count, then by German collation", () => {
    const signs = countSigns([
      dream({ date: "2026-12-01", oddities: ["Zug", "Ärger"] }),
      dream({ date: "2026-12-02", people: ["Bert"] }),
      dream({ date: "2026-12-03", people: ["Bert"] }),
    ]);
    expect(signs.map((sign) => sign.name)).toEqual(["Bert", "Ärger", "Zug"]);
  });
});

describe("topSigns", () => {
  const today = new Date(2026, 11, 17);

  it("keeps only recurring signs of the period", () => {
    const signs = topSigns(
      [
        dream({ date: "2026-11-16", people: ["Alt"] }),
        dream({ date: "2026-11-17", people: ["Alt", "Einmal"] }),
        dream({ date: "2026-12-01", people: ["Neu"] }),
        dream({ date: "2026-12-15", people: ["Neu"] }),
      ],
      30,
      5,
      today,
    );
    expect(signs.map((sign) => sign.name)).toEqual(["Neu"]);
  });

  it("stops at the limit", () => {
    const names = ["A", "B", "C"];
    const dreams = [dream({ date: "2026-12-10", people: names }), dream({ date: "2026-12-11", people: names })];
    expect(topSigns(dreams, 30, 2, today)).toHaveLength(2);
  });
});

describe("dreamsPerWeek", () => {
  it("counts the last weeks, oldest first, Monday-based", () => {
    const weeks = dreamsPerWeek(
      [
        dream({ date: "2026-11-30" }),
        dream({ date: "2026-12-13" }), // Sunday: still the week of 7 December
        dream({ date: "2026-12-14" }),
        dream({ date: "2026-12-17" }),
        dream({ date: "2026-11-01" }), // outside the period
      ],
      3,
      new Date(2026, 11, 17),
    );
    expect(weeks).toEqual([
      { start: "2026-11-30", count: 1 },
      { start: "2026-12-07", count: 1 },
      { start: "2026-12-14", count: 2 },
    ]);
  });
});

describe("tagsOf", () => {
  it("collects people, places, feelings and oddities", () => {
    expect(tagsOf(dream({ people: ["A"], places: ["B"], feelings: ["C"], oddities: ["D"] }))).toEqual([
      "A",
      "B",
      "C",
      "D",
    ]);
  });
});
