import { api, json } from "@/lib/server/api";
import { listVoices, NoVoiceError } from "@/lib/server/speech";

export const GET = api(async () => {
  try {
    return json({ voices: await listVoices() });
  } catch (error) {
    if (error instanceof NoVoiceError) return json({ error: "Es ist keine Sprachausgabe eingerichtet." }, 503);
    throw error;
  }
});
