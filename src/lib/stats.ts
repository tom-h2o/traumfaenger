import { localDate, type Dream } from "./dream";

/** The Monday of the week a date falls in, as YYYY-MM-DD. */
function weekStart(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(year, month - 1, day);
  value.setDate(value.getDate() - ((value.getDay() + 6) % 7));
  return localDate(value);
}

export type WeekCount = { start: string; count: number };

/** Dreams recorded per week for the last `weeks` weeks, oldest first. */
export function dreamsPerWeek(dreams: Dream[], weeks: number, today = new Date()): WeekCount[] {
  const counts = new Map<string, number>();
  for (const dream of dreams) {
    const start = weekStart(dream.date);
    counts.set(start, (counts.get(start) ?? 0) + 1);
  }
  const result: WeekCount[] = [];
  for (let back = weeks - 1; back >= 0; back--) {
    const day = new Date(today);
    day.setDate(day.getDate() - back * 7);
    const start = weekStart(localDate(day));
    result.push({ start, count: counts.get(start) ?? 0 });
  }
  return result;
}

export type SignKind = "Person" | "Ort" | "Seltsames";
export type DreamSign = { name: string; kind: SignKind; count: number };

/**
 * The most frequent people, places and oddities in the dreams of the last
 * `days` days. Something only becomes a sign once it has recurred.
 */
export function topSigns(dreams: Dream[], days: number, limit: number, today = new Date()): DreamSign[] {
  const from = new Date(today);
  from.setDate(from.getDate() - days);
  const cutoff = localDate(from);

  const signs = new Map<string, DreamSign>();
  const add = (name: string, kind: SignKind) => {
    const key = `${kind}:${name.toLowerCase()}`;
    const sign = signs.get(key) ?? { name, kind, count: 0 };
    sign.count += 1;
    signs.set(key, sign);
  };
  for (const dream of dreams) {
    if (dream.date < cutoff) continue;
    dream.people.forEach((name) => add(name, "Person"));
    dream.places.forEach((name) => add(name, "Ort"));
    dream.oddities.forEach((name) => add(name, "Seltsames"));
  }
  return [...signs.values()]
    .filter((sign) => sign.count >= 2)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "de"))
    .slice(0, limit);
}

/** Every keyword of a dream, for filtering. */
export const tagsOf = (dream: Dream) => [
  ...dream.people,
  ...dream.places,
  ...dream.feelings,
  ...dream.oddities,
];
