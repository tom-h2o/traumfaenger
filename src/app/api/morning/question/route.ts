import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { nextQuestion } from "@/lib/server/ai";
import { followUpsSchema, parseBody, transcriptSchema } from "@/lib/server/validate";

const Body = z.object({
  transcript: transcriptSchema,
  followUps: followUpsSchema,
  // Several notes of one night add up; the beginning is enough to ask about.
  nightNote: z
    .string()
    .default("")
    .transform((note) => note.slice(0, 5000)),
});

export const POST = api(async ({ request }) => {
  const body = await parseBody(request, Body);
  return json({ question: await nextQuestion(body) });
});
