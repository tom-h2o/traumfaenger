import "server-only";
import { isNightNote, shiftDate, weekStart, type Dream, type Week } from "@/lib/dream";
import { countSigns } from "@/lib/stats";
import { weekEnding, weekOpening, type WeekFacts } from "./ai";
import { HttpError } from "./api";
import { listDreams, listNights, listWeeks, saveWeek } from "./journal";

const signNames = (dreams: Dream[]) => countSigns(dreams).map((sign) => sign.name);

/** Everything the review of one week is built from, counted here rather than by the model. */
async function gather(start: string): Promise<{ facts: WeekFacts; candidates: string[] }> {
  if (weekStart(start) !== start) throw new HttpError(400, "Eine Woche beginnt am Montag.");
  const end = shiftDate(start, 6);
  const [all, nights] = await Promise.all([listDreams(), listNights()]);
  const told = all.filter((dream) => !isNightNote(dream));

  const dreams = told
    .filter((dream) => dream.date >= start && dream.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date));
  const earlier = new Set(
    signNames(told.filter((dream) => dream.date < start)).map((name) => name.toLowerCase()),
  );
  const thisWeek = signNames(dreams);

  // Signs to suggest for the coming week: what showed up most in the last two months.
  const recent = told.filter((dream) => dream.date >= shiftDate(start, -56) && dream.date <= end);

  return {
    facts: {
      dreams,
      nights: nights
        .filter((night) => night.date >= start && night.date <= end)
        .sort((a, b) => a.date.localeCompare(b.date)),
      dreamsBefore: told.filter((dream) => dream.date >= shiftDate(start, -7) && dream.date < start).length,
      newSigns: thisWeek.filter((name) => !earlier.has(name.toLowerCase())),
      recurringSigns: thisWeek.filter((name) => earlier.has(name.toLowerCase())),
    },
    candidates: signNames(recent).slice(0, 10),
  };
}

/**
 * Begins the review of a week: summary, night practice and one question. A week
 * that is already stored is given back as it is: a page that is out of date, or
 * a second tap, must never wipe an answer and a closing, and a review that was
 * left half way goes on with the question it asked. Deleting it in the logbook
 * makes room for a new one.
 */
export async function startWeek(start: string): Promise<Week> {
  const stored = (await listWeeks()).find((week) => week.start === start);
  if (stored) return stored;
  const { facts, candidates } = await gather(start);
  const base = {
    start,
    newSigns: facts.newSigns,
    recurringSigns: facts.recurringSigns,
    answer: "",
    createdAt: new Date().toISOString(),
  };

  // Without dreams there is nothing to talk about; say so and suggest a sign.
  if (facts.dreams.length === 0) {
    const week: Week = {
      ...base,
      summary: "Diese Woche hast du keinen Traum festgehalten. Das kommt vor. Leg dir das Handy ans Bett und erzähl morgens auch Bruchstücke.",
      exercise: "",
      question: "",
      closing: candidates[0] ? `Achte nächste Woche auf dein Traumzeichen ${candidates[0]}.` : "",
      nextSign: candidates[0] ?? "",
    };
    await saveWeek(week);
    return week;
  }

  const opening = await weekOpening(facts);
  const week: Week = { ...base, ...opening, closing: "", nextSign: "" };
  await saveWeek(week);
  return week;
}

/** Ends the review with a reply to the person's answer and a sign for next week. */
export async function finishWeek(start: string, answer: string): Promise<Week> {
  const stored = (await listWeeks()).find((week) => week.start === start);
  if (!stored) throw new HttpError(409, "Dieser Wochenrückblick wurde noch nicht begonnen.");
  if (stored.closing) return stored;
  const { facts, candidates } = await gather(start);
  const ending = await weekEnding(facts, stored, answer, candidates);
  // The model was asked to pick from the list; fall back to it if it did not.
  const nextSign =
    candidates.find((name) => name.toLowerCase() === ending.nextSign.toLowerCase()) ?? candidates[0] ?? "";
  const week: Week = { ...stored, answer, closing: ending.closing, nextSign };
  await saveWeek(week);
  return week;
}
