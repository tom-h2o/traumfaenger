import { z } from "zod";
import { api, HttpError, json } from "@/lib/server/api";
import { clearNight, listNights, setNight } from "@/lib/server/journal";
import { dateSchema, parseBody } from "@/lib/server/validate";

export const GET = api(async () => json({ nights: await listNights() }));

const Body = z.object({
  date: dateSchema,
  remembered: z.boolean().optional(),
  exercise: z.enum(["keine", "MILD", "SSILD"]).optional(),
  backAsleepQuickly: z.boolean().optional(),
});

export const POST = api(async ({ request }) => {
  const { date, ...changes } = await parseBody(request, Body);
  await setNight(date, changes);
  return json({ ok: true });
});

const Part = z.object({ date: dateSchema, teil: z.enum(["abend", "uebung", "erinnert"]) });

/** Deletes one part of a night: the evening's words, the night practice, or the "remembered" mark. */
export const DELETE = api(async ({ request }) => {
  const params = new URL(request.url).searchParams;
  const part = Part.safeParse({ date: params.get("date"), teil: params.get("teil") });
  if (!part.success) throw new HttpError(400, "Ungültige Anfrage.");
  if (!(await clearNight(part.data.date, part.data.teil))) {
    throw new HttpError(404, "Zu dieser Nacht ist nichts vermerkt.");
  }
  return json({ ok: true });
});
