import { z } from "zod";
import { isNightNote } from "@/lib/dream";
import { api, json } from "@/lib/server/api";
import { intentionSentence } from "@/lib/server/ai";
import { listDreams, setNight } from "@/lib/server/journal";
import { dateSchema, parseBody } from "@/lib/server/validate";
import { countSigns, topSigns } from "@/lib/stats";

const Body = z.object({
  /** The date of the coming morning. */
  date: dateSchema,
  dayNote: z.string().trim().max(2000).default(""),
  wish: z.string().trim().max(2000).default(""),
});

const SIGNS = 3;

/**
 * The evening's preparation: turns the wish into a sentence to fall asleep
 * with, names the most frequent dream signs and stores intention and day note.
 */
export const POST = api(async ({ request }) => {
  const body = await parseBody(request, Body);
  const [intention, dreams] = await Promise.all([
    // If the wording fails, the wish stands as it was said. The evening is stored either way.
    body.wish
      ? intentionSentence(body.wish).catch((error) => {
          console.error("Absicht konnte nicht formuliert werden", error);
          return body.wish;
        })
      : Promise.resolve(""),
    listDreams(),
  ]);

  const told = dreams.filter((dream) => !isNightNote(dream));
  // Signs of the last month first; a young diary falls back to everything so far.
  const recent = topSigns(told, 30, SIGNS);
  const signs = (recent.length >= 2 ? recent : countSigns(told).slice(0, SIGNS)).map((sign) => sign.name);

  // Only what was actually said is stored; a skipped step keeps an earlier value.
  await setNight(body.date, {
    ...(intention ? { intention } : {}),
    ...(body.dayNote ? { dayNote: body.dayNote } : {}),
  });
  return json({ intention, signs });
});
