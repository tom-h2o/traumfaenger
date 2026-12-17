import { describe, expect, it } from "vitest";
import { changesOf, formOf, listFromText } from "@/lib/edit";
import { dream } from "../factories";

describe("listFromText", () => {
  it("splits on commas, semicolons and lines and drops empty items", () => {
    expect(listFromText(" Anna,Philipp ;  , \nMeer ")).toEqual(["Anna", "Philipp", "Meer"]);
  });

  it("keeps the first of names that differ only in case", () => {
    expect(listFromText("Anna, anna, ANNA")).toEqual(["Anna"]);
  });
});

describe("changesOf", () => {
  const stored = dream({
    title: "Vogel",
    summary: "Ein Vogel.",
    transcript: "Da war ein Vogel.",
    people: ["Philipp"],
    places: ["Schweiz"],
    lucid: null,
  });

  it("finds nothing in an untouched form", () => {
    expect(changesOf(stored, formOf(stored))).toEqual({});
  });

  it("returns only what was changed", () => {
    const form = { ...formOf(stored), title: " Riesiger Vogel ", people: "Philipp, Mama" };
    expect(changesOf(stored, form)).toEqual({ title: "Riesiger Vogel", people: ["Philipp", "Mama"] });
  });

  it("ignores spaces around the text and the list", () => {
    const form = { ...formOf(stored), summary: "Ein Vogel.  ", places: " Schweiz ," };
    expect(changesOf(stored, form)).toEqual({});
  });

  it("can empty a group", () => {
    expect(changesOf(stored, { ...formOf(stored), places: "" })).toEqual({ places: [] });
  });

  it("leaves an unknown lucid flag alone unless it is switched on", () => {
    expect(changesOf(stored, { ...formOf(stored), lucid: false })).toEqual({});
    expect(changesOf(stored, { ...formOf(stored), lucid: true })).toEqual({ lucid: true });
    expect(changesOf(dream({ lucid: true }), { ...formOf(dream({ lucid: true })), lucid: false })).toEqual({
      lucid: false,
    });
  });
});
