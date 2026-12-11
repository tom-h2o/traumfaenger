import { isDate, isNightNote } from "@/lib/dream";
import { api, HttpError, json } from "@/lib/server/api";
import { listDreams, listNights } from "@/lib/server/journal";

/** What the morning should know about the night before it. */
export const GET = api(async ({ request }) => {
  const date = new URL(request.url).searchParams.get("date");
  if (!isDate(date)) throw new HttpError(400, "Ungültige Anfrage.");
  const [dreams, nights] = await Promise.all([listDreams(), listNights()]);
  const night = nights.find((candidate) => candidate.date === date);
  return json({
    /** Words whispered during the night that no dream has taken up yet. */
    nightNote: dreams.find((dream) => dream.date === date && isNightNote(dream))?.nightNote ?? "",
    intention: night?.intention ?? "",
    /** The night practice was done, and nobody has said yet how falling asleep went. */
    askBackAsleep:
      (night?.exercise === "MILD" || night?.exercise === "SSILD") && night.backAsleepQuickly === null,
  });
});
