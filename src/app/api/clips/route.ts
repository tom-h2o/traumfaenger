import { z } from "zod";
import { CLIPS } from "@/lib/clips";
import { api, HttpError, json } from "@/lib/server/api";
import { clipAudio, clipOverview, generateClip, NoVoiceError } from "@/lib/server/speech";
import { parseBody } from "@/lib/server/validate";

const known = (id: string | null): id is string => CLIPS.some((clip) => clip.id === id);

/**
 * Without `id`: the list of fixed texts and whether each exists for the chosen
 * voice. With `id`: the audio of that text, generated first if need be.
 */
export const GET = api(async ({ request }) => {
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  if (id === null) return json(await clipOverview());
  if (!known(id)) throw new HttpError(404, "Diesen Audiotext gibt es nicht.");
  let speech: Awaited<ReturnType<typeof clipAudio>>;
  try {
    speech = await clipAudio(id);
  } catch (error) {
    if (error instanceof NoVoiceError) throw new HttpError(503, "Es ist keine Sprachausgabe eingerichtet.");
    throw error;
  }
  return new Response(speech.audio, {
    headers: {
      "Content-Type": speech.type,
      // Tells the app under which version to keep its copy.
      "X-Clip-Version": speech.version,
      // An address that names the version never changes its content.
      "Cache-Control":
        params.get("v") === speech.version ? "private, max-age=31536000, immutable" : "no-store",
    },
  });
});

const Body = z.object({ id: z.string().max(60) });

/** Generates one fixed text for the chosen voice. The admin area calls this text by text. */
export const POST = api(async ({ request }) => {
  const { id } = await parseBody(request, Body);
  if (!known(id)) throw new HttpError(404, "Diesen Audiotext gibt es nicht.");
  try {
    await generateClip(id);
  } catch (error) {
    if (error instanceof NoVoiceError) throw new HttpError(503, "Es ist keine Sprachausgabe eingerichtet.");
    throw error;
  }
  return json({ ok: true });
});
