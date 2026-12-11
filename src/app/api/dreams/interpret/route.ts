import { z } from "zod";
import { api, HttpError, json } from "@/lib/server/api";
import { interpret } from "@/lib/server/ai";
import { dayContext } from "@/lib/server/dreams";
import { listDreams, listNights, updateDream } from "@/lib/server/journal";
import { parseBody } from "@/lib/server/validate";

export const maxDuration = 120;

const Body = z.object({ id: z.uuid() });

/** Writes a speculative reading of a dream. Only ever on request. */
export const POST = api(async ({ request }) => {
  const { id } = await parseBody(request, Body);
  const [dreams, nights] = await Promise.all([listDreams(), listNights()]);
  const stored = dreams.find((dream) => dream.id === id);
  if (!stored) throw new HttpError(404, "Dieser Traum wurde nicht gefunden.");
  if (!stored.transcript) throw new HttpError(409, "Zu diesem Traum wurde noch nichts erzählt.");

  const interpretation = await interpret(stored, dayContext(stored.date, nights));
  return json({ dream: await updateDream(id, { interpretation }) });
});
