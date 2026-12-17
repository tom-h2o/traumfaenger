import type { Dream } from "@/lib/dream";

/** A dream with every field empty, for tests to fill in what they need. */
export const dream = (overrides: Partial<Dream> = {}): Dream => ({
  id: "",
  date: "",
  createdAt: "",
  title: "",
  summary: "",
  transcript: "",
  nightNote: "",
  people: [],
  places: [],
  feelings: [],
  oddities: [],
  clarity: null,
  lucid: null,
  interpretation: "",
  imageUrl: "",
  imagePrompt: "",
  relation: "",
  ...overrides,
});
