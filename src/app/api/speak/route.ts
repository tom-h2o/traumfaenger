import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { NoVoiceError, speak } from "@/lib/server/speech";
import { parseBody } from "@/lib/server/validate";
import { SPEED_MAX, SPEED_MIN } from "@/lib/settings";

const Body = z.object({
  text: z.string().trim().min(1).max(600),
  mode: z.enum(["morgen", "abend", "nacht"]).default("morgen"),
  /** Only for trying a voice in the settings before choosing it. */
  voice: z.string().max(100).optional(),
  speed: z.number().min(SPEED_MIN).max(SPEED_MAX).optional(),
});

export const POST = api(async ({ request }) => {
  const { text, ...options } = await parseBody(request, Body);
  try {
    const speech = await speak(text, options);
    return new Response(speech.audio, {
      headers: { "Content-Type": speech.type, "Cache-Control": "no-store" },
    });
  } catch (error) {
    // 503 tells the app to stop asking and show its texts only.
    if (error instanceof NoVoiceError) return json({ error: "Es ist keine Stimme eingerichtet." }, 503);
    throw error;
  }
});
