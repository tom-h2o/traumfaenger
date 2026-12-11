import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { listNights, setNight } from "@/lib/server/journal";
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
