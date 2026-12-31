import { after } from "next/server";
import { z } from "zod";
import { api, HttpError, json } from "@/lib/server/api";
import { keepDream } from "@/lib/server/dreams";
import { deleteDream, findDream, listDreams, rewriteSigns, updateDream } from "@/lib/server/journal";
import { drawPicture, removePicture } from "@/lib/server/pictures";
import { loadSettings } from "@/lib/server/settings";
import { unlessRunning } from "@/lib/server/turns";
import { dateSchema, followUpsSchema, parseBody, transcriptSchema } from "@/lib/server/validate";

// Writing the entry can take a while on a long dream, a second request for the
// same dream waits for the first, and the picture is drawn after the answer
// has been sent.
export const maxDuration = 180;

/** Longer than drawing a picture takes; a request cut off while drawing gives way after that. */
const PICTURE_SECONDS = 150;

export const GET = api(async ({ request }) => {
  const id = new URL(request.url).searchParams.get("id");
  const dreams = await listDreams();
  if (!id) return json({ dreams });
  const dream = dreams.find((candidate) => candidate.id === id);
  if (!dream) throw new HttpError(404, "Dieser Traum wurde nicht gefunden.");
  return json({ dream });
});

const Body = z.object({
  id: z.uuid(),
  date: dateSchema,
  transcript: transcriptSchema.min(1),
  followUps: followUpsSchema,
  /** Told in the morning, or during the night practice. */
  source: z.enum(["morgen", "nacht"]).default("morgen"),
});

export const POST = api(async ({ request, origin }) => {
  const body = await parseBody(request, Body);
  // Whether pictures are wanted is asked meanwhile; not knowing it must not cost the dream.
  const settings = loadSettings().catch((error) => {
    console.error("Einstellungen nicht lesbar: der Traum bleibt ohne Bild", error);
    return null;
  });
  const { dream, complete } = await keepDream(body);

  // The same for a dream that was already stored: the request that stored it
  // may have been cut off before its signs were counted and its picture drawn.
  const drawing = Boolean((await settings)?.images) && complete && !dream.imageUrl;
  after(async () => {
    try {
      await rewriteSigns(await listDreams());
    } catch (error) {
      console.error("Traumzeichen konnten nicht aktualisiert werden", error);
    }
    if (!drawing) return;
    try {
      // The app may have sent this dream twice: one of the two requests draws.
      await unlessRunning(`bild-${dream.id}`, PICTURE_SECONDS, async () => {
        if ((await findDream(dream.id))?.imageUrl) return;
        await drawPicture(dream, origin);
      });
    } catch (error) {
      console.error("Traumbild konnte nicht erzeugt werden", error);
    }
  });

  return json({ dream, complete, drawing });
});

const words = z.string().trim().min(1).max(200);
const keywords = z.array(words).max(50);

const Edit = z.object({
  id: z.uuid(),
  title: words.optional(),
  summary: z.string().trim().min(1).max(5_000).optional(),
  transcript: transcriptSchema.trim().min(1).optional(),
  people: keywords.optional(),
  places: keywords.optional(),
  feelings: keywords.optional(),
  oddities: keywords.optional(),
  lucid: z.boolean().optional(),
});

/** Corrects an entry by hand. Fields left out keep what is stored. */
export const PATCH = api(async ({ request }) => {
  const { id, ...changes } = await parseBody(request, Edit);
  const dream = await updateDream(id, changes);
  if (!dream) throw new HttpError(404, "Dieser Traum wurde nicht gefunden.");
  after(async () => {
    try {
      await rewriteSigns(await listDreams());
    } catch (error) {
      console.error("Traumzeichen konnten nicht aktualisiert werden", error);
    }
  });
  return json({ dream });
});

/** Deletes a dream or a night note for good, with its picture. */
export const DELETE = api(async ({ request }) => {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const dream = await deleteDream(id);
  if (!dream) throw new HttpError(404, "Dieser Eintrag wurde nicht gefunden.");
  after(async () => {
    try {
      await removePicture(dream);
    } catch (error) {
      console.error("Traumbild konnte nicht entfernt werden", error);
    }
    try {
      await rewriteSigns(await listDreams());
    } catch (error) {
      console.error("Traumzeichen konnten nicht aktualisiert werden", error);
    }
  });
  return json({ ok: true });
});
