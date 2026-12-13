import { isDate, isNightNote } from "@/lib/dream";
import { api, HttpError, json } from "@/lib/server/api";
import { listDreams, listNights } from "@/lib/server/journal";

/** What the morning should know about the night before it. */
export const GET = api(async ({ request }) => {
  const date = new URL(request.url).searchParams.get("date");
  if (!isDate(date)) throw new HttpError(400, "Ungültige Anfrage.");
  const [dreams, nights] = await Promise.all([listDreams(), listNights()]);
  const night = nights.find((candidate) => candidate.date === date);
  const told = dreams.find((dream) => dream.date === date && !isNightNote(dream));
  const practised = night?.exercise === "MILD" || night?.exercise === "SSILD";
  return json({
    /** What of this night is already done, for the start screen's thread. */
    done: {
      abend: Boolean(night?.intention || night?.dayNote),
      fluestern: dreams.some((dream) => dream.date === date && Boolean(dream.nightNote)),
      nacht: practised,
      morgen: told ? { id: told.id, title: told.title } : null,
    },
    /** Words whispered during the night that no dream has taken up yet. */
    nightNote: dreams.find((dream) => dream.date === date && isNightNote(dream))?.nightNote ?? "",
    intention: night?.intention ?? "",
    /** The night practice was done, and nobody has said yet how falling asleep went. */
    askBackAsleep: practised && night?.backAsleepQuickly === null,
  });
});
