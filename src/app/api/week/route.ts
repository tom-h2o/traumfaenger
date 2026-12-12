import { z } from "zod";
import { api, HttpError, json } from "@/lib/server/api";
import { deleteWeek, listWeeks } from "@/lib/server/journal";
import { dateSchema, parseBody } from "@/lib/server/validate";
import { finishWeek, startWeek } from "@/lib/server/weeks";

export const maxDuration = 120;

/** All weekly reviews so far, newest first. */
export const GET = api(async () => json({ weeks: await listWeeks() }));

const Body = z.discriminatedUnion("step", [
  z.object({ step: z.literal("beginnen"), start: dateSchema }),
  z.object({ step: z.literal("abschliessen"), start: dateSchema, answer: z.string().trim().max(5000) }),
]);

export const POST = api(async ({ request }) => {
  const body = await parseBody(request, Body);
  const week = body.step === "beginnen" ? await startWeek(body.start) : await finishWeek(body.start, body.answer);
  return json({ week });
});

/** Deletes a weekly review. */
export const DELETE = api(async ({ request }) => {
  const start = dateSchema.safeParse(new URL(request.url).searchParams.get("start"));
  if (!start.success) throw new HttpError(400, "Ungültige Anfrage.");
  if (!(await deleteWeek(start.data))) throw new HttpError(404, "Diesen Rückblick gibt es nicht.");
  return json({ ok: true });
});
