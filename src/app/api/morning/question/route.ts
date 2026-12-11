import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { nextQuestion } from "@/lib/server/ai";
import { followUpsSchema, parseBody, transcriptSchema } from "@/lib/server/validate";

const Body = z.object({
  transcript: transcriptSchema,
  followUps: followUpsSchema,
  nightNote: z.string().max(5000).default(""),
});

export const POST = api(async ({ request }) => {
  const body = await parseBody(request, Body);
  return json({ question: await nextQuestion(body) });
});
