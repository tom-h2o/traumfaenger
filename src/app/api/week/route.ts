import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { listWeeks } from "@/lib/server/journal";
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
