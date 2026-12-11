import { localDate, weekStart, type Dream } from "./dream";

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
export type DreamSign = { name: string; kind: SignKind; count: number; lastSeen: string };

/** Every person, place and oddity with how often and when last it appeared. */
export function countSigns(dreams: Dream[]): DreamSign[] {
  const signs = new Map<string, DreamSign>();
  const add = (name: string, kind: SignKind, date: string) => {
    const key = `${kind}:${name.toLowerCase()}`;
    const sign = signs.get(key) ?? { name, kind, count: 0, lastSeen: date };
    sign.count += 1;
    if (date > sign.lastSeen) sign.lastSeen = date;
    signs.set(key, sign);
  };
  for (const dream of dreams) {
    dream.people.forEach((name) => add(name, "Person", dream.date));
    dream.places.forEach((name) => add(name, "Ort", dream.date));
    dream.oddities.forEach((name) => add(name, "Seltsames", dream.date));
  }
  return [...signs.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "de"));
}

/**
 * The most frequent people, places and oddities in the dreams of the last
 * `days` days. Something only becomes a sign once it has recurred.
 */
export function topSigns(dreams: Dream[], days: number, limit: number, today = new Date()): DreamSign[] {
  const from = new Date(today);
  from.setDate(from.getDate() - days);
  const cutoff = localDate(from);

  return countSigns(dreams.filter((dream) => dream.date >= cutoff))
    .filter((sign) => sign.count >= 2)
    .slice(0, limit);
}

/** Every keyword of a dream, for filtering. */
export const tagsOf = (dream: Dream) => [
  ...dream.people,
  ...dream.places,
  ...dream.feelings,
  ...dream.oddities,
];
