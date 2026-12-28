import { isDate, isNightNote, type Dream, type Night } from "./dream";

/**
 * How remembering and lucid dreaming develop over the months, counted from
 * what the diary already holds. It shows numbers and leaves the verdict to
 * the reader: with a handful of nights, a share would claim more than is known.
 */

/** From this many nights on, a share stands next to the count. */
export const ENOUGH_NIGHTS = 5;

export type MonthProgress = {
  /** As YYYY-MM. */
  month: string;
  /** Dreams told or typed. A night note alone is not one. */
  dreams: number;
  lucid: number;
  /** Nights of which it is known whether a dream was remembered. */
  nights: number;
  remembered: number;
  /** The mean clarity (1 to 5) of the dreams that have one. */
  clarity: number | null;
};

const told = (dreams: Dream[]) => dreams.filter((dream) => isDate(dream.date) && !isNightNote(dream));
const known = (nights: Night[]) => nights.filter((night) => isDate(night.date) && night.remembered !== null);

/** Month by month, newest first. A month appears once it has a dream or a known night. */
export function progressByMonth(dreams: Dream[], nights: Night[]): MonthProgress[] {
  const months = new Map<string, MonthProgress & { rated: number; sum: number }>();
  const at = (date: string) => {
    const month = date.slice(0, 7);
    const found = months.get(month);
    if (found) return found;
    const fresh = { month, dreams: 0, lucid: 0, nights: 0, remembered: 0, clarity: null, rated: 0, sum: 0 };
    months.set(month, fresh);
    return fresh;
  };

  for (const dream of told(dreams)) {
    const month = at(dream.date);
    month.dreams += 1;
    if (dream.lucid) month.lucid += 1;
    if (dream.clarity !== null) {
      month.rated += 1;
      month.sum += dream.clarity;
    }
  }
  for (const night of known(nights)) {
    const month = at(night.date);
    month.nights += 1;
    if (night.remembered) month.remembered += 1;
  }

  return [...months.values()]
    .sort((a, b) => b.month.localeCompare(a.month))
    .map(({ rated, sum, ...month }) => ({ ...month, clarity: rated > 0 ? sum / rated : null }));
}

/** What a group of nights led to. */
export type Outcome = { nights: number; remembered: number; lucid: number };

export type Comparison = {
  /** By what was practised in the night. `none`: nothing noted, or "keine". */
  exercise: { none: Outcome; MILD: Outcome; SSILD: Outcome };
  /** By whether the evening before left an intention. */
  intention: { with: Outcome; without: Outcome };
};

/**
 * Compares the nights of which the outcome is known. A night is lucid when
 * one of its dreams was, however many of them.
 */
export function compareNights(dreams: Dream[], nights: Night[]): Comparison {
  const lucid = new Set(
    told(dreams)
      .filter((dream) => dream.lucid)
      .map((dream) => dream.date),
  );
  const empty = (): Outcome => ({ nights: 0, remembered: 0, lucid: 0 });
  const result: Comparison = {
    exercise: { none: empty(), MILD: empty(), SSILD: empty() },
    intention: { with: empty(), without: empty() },
  };
  for (const night of known(nights)) {
    const groups = [
      result.exercise[night.exercise === "MILD" || night.exercise === "SSILD" ? night.exercise : "none"],
      result.intention[night.intention.trim() ? "with" : "without"],
    ];
    for (const group of groups) {
      group.nights += 1;
      if (night.remembered) group.remembered += 1;
      if (lucid.has(night.date)) group.lucid += 1;
    }
  }
  return result;
}

/** "Dezember 2026" for "2026-12". */
export function monthName(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
}

const count = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;

/** What there is to say about one month, line by line. What is not known is left out. */
export function monthLines(month: MonthProgress): string[] {
  const lines = [`${count(month.dreams, "Traum", "Träume")} · ${month.lucid} luzid`];
  if (month.nights > 0) {
    lines.push(`Erinnert in ${month.remembered} von ${count(month.nights, "Nacht", "Nächten")}`);
  }
  if (month.clarity !== null) {
    const mean = month.clarity.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    lines.push(`Klarheit im Schnitt ${mean} von 5`);
  }
  return lines;
}

/** One row of a comparison: counts always, shares only once there are enough nights. */
export function outcomeLine({ nights, remembered, lucid }: Outcome): string {
  if (nights === 0) return "noch keine Nacht";
  // The number and its sign stay on one line.
  const share = (part: number) => (nights >= ENOUGH_NIGHTS ? ` (${Math.round((part / nights) * 100)}\u00a0%)` : "");
  return [
    count(nights, "Nacht", "Nächte"),
    `${remembered} erinnert${share(remembered)}`,
    `${lucid} luzid${share(lucid)}`,
  ].join(" · ");
}
