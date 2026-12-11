import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { addNightNote, setNight } from "@/lib/server/journal";
import { dateSchema, parseBody } from "@/lib/server/validate";

const Body = z.object({
  id: z.uuid(),
  date: dateSchema,
  text: z.string().trim().min(1).max(2000),
});

/** Keeps a few whispered words until the morning mode picks them up. */
export const POST = api(async ({ request }) => {
  const body = await parseBody(request, Body);
  const dream = await addNightNote(body);
  // Whoever whispers a note remembered a dream.
  await setNight(body.date, { remembered: true });
  return json({ dream });
});
