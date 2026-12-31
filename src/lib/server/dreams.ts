import "server-only";
import { isNightNote, shiftDate, type Dream, type Night } from "@/lib/dream";
import { writeEntry, type DayContext, type EntryDraft, type KnownTags } from "./ai";
import { HttpError } from "./api";
import { listDreams, listNights, saveDream, setNight } from "./journal";
import { awaitTurn } from "./turns";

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

/** A dream as the app sends it: what was told, and what was answered to the questions. */
export type ToldDream = {
  id: string;
  date: string;
  transcript: string;
  followUps: { question: string; answer: string }[];
  /** Told in the morning, or during the night practice. */
  source: "morgen" | "nacht";
};

function fullTranscript(told: ToldDream): string {
  const parts = [told.transcript.trim()];
  for (const { question, answer } of told.followUps) {
    parts.push(`Rückfrage: ${question}\nAntwort: ${answer.trim()}`);
  }
  return parts.join("\n\n");
}

/** The words alone: the speech recognition may set a comma or a capital differently the second time. */
const wording = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Longer than a request for a dream may run, so a request that was cut off cannot hold the turn for good. */
const WRITING_SECONDS = 200;
/** How long a second request for the same dream waits for the first, in seconds. */
const PATIENCE = 45;

export type KeptDream = {
  dream: Dream;
  /** False when the entry could not be written and only what was said is stored. */
  complete: boolean;
  /** False when this dream was already stored with its entry, and nothing was written now. */
  fresh: boolean;
};

/**
 * Stores a dream with its entry. The app sends a dream again when it has not
 * heard that it arrived: after a dropped connection, or while the first
 * request still writes. So each dream is written by one request at a time, and
 * one that is already stored with its entry is given back as it is, instead of
 * being written, and paid for, a second time.
 */
export async function keepDream(told: ToldDream, { patience = PATIENCE } = {}): Promise<KeptDream> {
  let release: (() => Promise<void>) | null = null;
  try {
    release = await awaitTurn(`traum-${told.id}`, WRITING_SECONDS, patience);
  } catch (error) {
    // Losing the dream is worse than writing it twice.
    console.error("Vortritt für einen Traum nicht prüfbar: es geht ohne weiter", error);
    return writeDown(told);
  }
  // The recording stays on the device; the next time, the entry is there.
  if (!release) throw new HttpError(409, "Dieser Traum wird gerade schon geschrieben.");
  try {
    return await writeDown(told);
  } finally {
    await release();
  }
}

async function writeDown(told: ToldDream): Promise<KeptDream> {
  const [dreams, nights] = await Promise.all([listDreams(), listNights()]);
  const transcript = fullTranscript(told);
  const stored = dreams.find((dream) => dream.id === told.id);
  if (stored?.summary && wording(stored.transcript) === wording(transcript)) {
    // The request that stored it may have been cut off before it got this far.
    if (!nights.some((night) => night.date === stored.date && night.remembered)) {
      await setNight(stored.date, { remembered: true });
    }
    return { dream: stored, complete: true, fresh: false };
  }

  // Words whispered during the night belong to the dream told in the morning.
  const morning = told.source === "morgen";
  const nightNote =
    stored?.nightNote ||
    (morning ? dreams.find((dream) => dream.date === told.date && isNightNote(dream))?.nightNote : "") ||
    "";

  const draft = await draftEntry({ ...told, nightNote, dreams, nights });

  const dream = await saveDream(
    {
      id: told.id,
      date: told.date,
      createdAt: new Date().toISOString(),
      title: draft?.title || fallbackTitle(told.date),
      summary: draft?.summary ?? "",
      transcript,
      nightNote,
      people: draft?.people ?? [],
      places: draft?.places ?? [],
      feelings: draft?.feelings ?? [],
      oddities: draft?.oddities ?? [],
      clarity: draft?.clarity ?? null,
      lucid: draft?.lucid ?? null,
      interpretation: "",
      imageUrl: "",
      imagePrompt: draft?.imagePrompt ?? "",
      relation: draft?.relation ?? "",
    },
    { takeNightNote: morning },
  );
  await setNight(told.date, { remembered: true });
  return { dream, complete: draft !== null, fresh: true };
}
