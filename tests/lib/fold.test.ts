import { describe, expect, it } from "vitest";
import { needsFold } from "@/lib/fold";

describe("needsFold", () => {
  it("leaves a short text open", () => {
    expect(needsFold("Ich war am Meer.")).toBe(false);
    expect(needsFold("x".repeat(200))).toBe(false);
  });

  it("folds a long text", () => {
    expect(needsFold("x".repeat(201))).toBe(true);
  });

  it("folds a text of many short lines", () => {
    expect(needsFold("a\nb\nc\nd\ne")).toBe(true);
    expect(needsFold("a\nb\nc\nd")).toBe(false);
  });

  it("folds nothing that is empty", () => {
    expect(needsFold("")).toBe(false);
  });
});
