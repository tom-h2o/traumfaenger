/** Shapes shared by server and browser. */

export type Dream = {
  id: string;
  /** Local date of the morning the dream belongs to, as YYYY-MM-DD. */
  date: string;
  createdAt: string;
  title: string;
  summary: string;
  /** What was said, including follow-up questions and answers. */
  transcript: string;
  nightNote: string;
  people: string[];
  places: string[];
  feelings: string[];
  oddities: string[];
  /** How well the dream is remembered, 1 to 5. Null until the entry is written. */
  clarity: number | null;
  lucid: boolean | null;
  interpretation: string;
  imageUrl: string;
};

export type Night = {
  date: string;
  remembered: boolean | null;
  intention: string;
  dayNote: string;
  exercise: "" | "keine" | "MILD" | "SSILD";
  backAsleepQuickly: boolean | null;
};

export type FollowUp = { question: string; answer: string };

/** Today's date on this device as YYYY-MM-DD. */
export function localDate(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export const isDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

export function formatDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("de-DE", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}
