import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { listNights, markNight } from "@/lib/server/journal";
import { dateSchema, parseBody } from "@/lib/server/validate";

export const GET = api(async () => json({ nights: await listNights() }));

const Body = z.object({ date: dateSchema, remembered: z.boolean() });

export const POST = api(async ({ request }) => {
  const body = await parseBody(request, Body);
  await markNight(body.date, body.remembered);
  return json({ ok: true });
});
