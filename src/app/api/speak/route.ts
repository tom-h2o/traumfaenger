import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { NoVoiceError, speak } from "@/lib/server/speech";
import { parseBody } from "@/lib/server/validate";

const Body = z.object({ text: z.string().trim().min(1).max(600) });

export const POST = api(async ({ request }) => {
  const { text } = await parseBody(request, Body);
  try {
    const speech = await speak(text);
    return new Response(speech.audio, {
      headers: { "Content-Type": speech.type, "Cache-Control": "no-store" },
    });
  } catch (error) {
    // 503 tells the app to stop asking and show questions as text.
    if (error instanceof NoVoiceError) return json({ error: "Es ist keine Stimme eingerichtet." }, 503);
    throw error;
  }
});
