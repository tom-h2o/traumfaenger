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
  /** Written only on request and kept apart from the entry: a speculation. */
  interpretation: string;
  /** Link to the dream's picture, served by this app to its owner only. */
  imageUrl: string;
  /** The short scene description the picture was drawn from. */
  imagePrompt: string;
  /** A possible link to the evening's intention or a recent day note. */
  relation: string;
};

/** A night note that has not been told in the morning yet. */
export const isNightNote = (dream: Dream) => !dream.title && !dream.transcript && Boolean(dream.nightNote);

/** Saved as spoken, because the entry could not be written at the time. */
export const isUnwritten = (dream: Dream) => Boolean(dream.transcript) && !dream.summary;

export type Night = {
  date: string;
  remembered: boolean | null;
  intention: string;
  dayNote: string;
  exercise: "" | "keine" | "MILD" | "SSILD";
  backAsleepQuickly: boolean | null;
};

export type Week = {
  /** The Monday the week starts on, as YYYY-MM-DD. */
  start: string;
  summary: string;
  newSigns: string[];
  recurringSigns: string[];
  /** How nights with and without the night practice compared. */
  exercise: string;
  question: string;
  answer: string;
  closing: string;
  /** The dream sign to watch for next week. */
  nextSign: string;
  createdAt: string;
};

export type FollowUp = { question: string; answer: string };

/** Today's date on this device as YYYY-MM-DD. */
export function localDate(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * The date a night belongs to: that of the morning it ends on. An evening
 * before midnight already counts towards the next day.
 */
export function nightDate(now = new Date()): string {
  const morning = new Date(now);
  if (now.getHours() >= 15) morning.setDate(morning.getDate() + 1);
  return localDate(morning);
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

export function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return localDate(new Date(year, month - 1, day + days));
}

/** The Monday of the week a date falls in, as YYYY-MM-DD. */
export function weekStart(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(year, month - 1, day);
  value.setDate(value.getDate() - ((value.getDay() + 6) % 7));
  return localDate(value);
}

/** The path of a dream's picture within this app, whatever host the link was stored with. */
export function imagePath(dream: Dream): string | null {
  if (!dream.imageUrl) return null;
  try {
    const url = new URL(dream.imageUrl, "https://app.invalid");
    return url.pathname.startsWith("/api/image") ? url.pathname + url.search : null;
  } catch {
    return null;
  }
}
