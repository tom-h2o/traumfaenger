import "server-only";
import { isNightNote, shiftDate, type Dream, type Night } from "@/lib/dream";
import { writeEntry, type DayContext, type EntryDraft, type KnownTags } from "./ai";

const DAYS_BACK = 7;

/**
 * The evening's intention and the day notes of the last week before a dream.
 * A night's row holds what was said the evening before, so its day note is
 * about the day before its date.
 */
export function dayContext(date: string, nights: Night[]): DayContext {
  const from = shiftDate(date, -(DAYS_BACK - 1));
  return {
    intention: nights.find((night) => night.date === date)?.intention ?? "",
    dayNotes: nights
      .filter((night) => night.dayNote && night.date >= from && night.date <= date)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((night) => ({ date: shiftDate(night.date, -1), note: night.dayNote })),
  };
}

/** The most used tags of earlier dreams, so new entries reuse their spelling. */
export function knownTags(dreams: Dream[]): KnownTags {
  const top = (pick: (dream: Dream) => string[]) => {
    const counts = new Map<string, number>();
    for (const dream of dreams) for (const tag of pick(dream)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 60)
      .map(([tag]) => tag);
  };
  return {
    people: top((d) => d.people),
    places: top((d) => d.places),
    feelings: top((d) => d.feelings),
    oddities: top((d) => d.oddities),
  };
}

export const fallbackTitle = (date: string) => {
  const [, month, day] = date.split("-");
  return `Traum vom ${Number(day)}.${Number(month)}.`;
};

/**
 * Writes the entry for what was told. Losing the dream is worse than an
 * unpolished entry: if the entry cannot be written, null comes back and the
 * caller stores what was said as it is.
 */
export function draftEntry(input: {
  id: string;
  date: string;
  transcript: string;
  followUps: { question: string; answer: string }[];
  nightNote: string;
  dreams: Dream[];
  nights: Night[];
}): Promise<EntryDraft | null> {
  const earlier = input.dreams.filter((dream) => dream.id !== input.id && !isNightNote(dream));
  return writeEntry({
    transcript: input.transcript,
    followUps: input.followUps,
    nightNote: input.nightNote,
    known: knownTags(earlier),
    days: dayContext(input.date, input.nights),
  }).catch((error) => {
    console.error("Eintrag konnte nicht geschrieben werden", error);
    return null;
  });
}
