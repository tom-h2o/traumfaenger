import type { Dream } from "./dream";

/** What can be corrected by hand in an entry. */
export type DreamEdit = Partial<
  Pick<Dream, "title" | "summary" | "transcript" | "people" | "places" | "feelings" | "oddities" | "lucid">
>;

/** The keywords of one group as typed: separated by commas or semicolons. */
export const listFromText = (text: string): string[] => {
  const seen = new Set<string>();
  return text
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter((item) => item && !seen.has(item.toLowerCase()) && seen.add(item.toLowerCase()));
};

export const textFromList = (list: string[]): string => list.join(", ");

const LISTS = ["people", "places", "feelings", "oddities"] as const;
const TEXTS = ["title", "summary", "transcript"] as const;

/** The form's fields as they start out for a dream. */
export function formOf(dream: Dream) {
  return {
    title: dream.title,
    summary: dream.summary,
    transcript: dream.transcript,
    people: textFromList(dream.people),
    places: textFromList(dream.places),
    feelings: textFromList(dream.feelings),
    oddities: textFromList(dream.oddities),
    lucid: dream.lucid === true,
  };
}

export type DreamForm = ReturnType<typeof formOf>;

/** Only what really differs from the stored dream, so nothing else is written back. */
export function changesOf(dream: Dream, form: DreamForm): DreamEdit {
  const changes: DreamEdit = {};
  for (const key of TEXTS) {
    const value = form[key].trim();
    if (value !== dream[key].trim()) changes[key] = value;
  }
  for (const key of LISTS) {
    const value = listFromText(form[key]);
    if (textFromList(value) !== textFromList(dream[key])) changes[key] = value;
  }
  // Unknown stays unknown unless it is switched on.
  if (form.lucid !== (dream.lucid === true)) changes.lucid = form.lucid;
  return changes;
}
