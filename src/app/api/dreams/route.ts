import { after } from "next/server";
import { z } from "zod";
import { isNightNote, type Dream } from "@/lib/dream";
import { api, HttpError, json } from "@/lib/server/api";
import { draftEntry, fallbackTitle } from "@/lib/server/dreams";
import {
  deleteDream,
  listDreams,
  listNights,
  rewriteSigns,
  saveDream,
  setNight,
  updateDream,
} from "@/lib/server/journal";
import { drawPicture, removePicture } from "@/lib/server/pictures";
import { loadSettings } from "@/lib/server/settings";
import { dateSchema, followUpsSchema, parseBody, transcriptSchema } from "@/lib/server/validate";

// Writing the entry can take a while on a long dream, and the picture is drawn
// after the answer has been sent.
export const maxDuration = 180;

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

function fullTranscript(body: z.infer<typeof Body>): string {
  const parts = [body.transcript.trim()];
  for (const { question, answer } of body.followUps) {
    parts.push(`Rückfrage: ${question}\nAntwort: ${answer.trim()}`);
  }
  return parts.join("\n\n");
}

export const POST = api(async ({ request, origin }) => {
  const body = await parseBody(request, Body);
  const [dreams, nights, settings] = await Promise.all([listDreams(), listNights(), loadSettings()]);

  // Words whispered during the night belong to the dream told in the morning.
  const morning = body.source === "morgen";
  const nightNote =
    dreams.find((dream) => dream.id === body.id)?.nightNote ||
    (morning ? dreams.find((dream) => dream.date === body.date && isNightNote(dream))?.nightNote : "") ||
    "";

  const draft = await draftEntry({ ...body, nightNote, dreams, nights });

  const dream: Dream = await saveDream(
    {
      id: body.id,
      date: body.date,
      createdAt: new Date().toISOString(),
      title: draft?.title || fallbackTitle(body.date),
      summary: draft?.summary ?? "",
      transcript: fullTranscript(body),
      nightNote,
      people: draft?.people ?? [],
      places: draft?.places ?? [],
      feelings: draft?.feelings ?? [],
      oddities: draft?.oddities ?? [],
      clarity: draft?.clarity ?? null,
      lucid: draft?.lucid ?? null,
      interpretation: "",
      imageUrl: "",
      imagePrompt: draft?.imagePrompt ?? "",
      relation: draft?.relation ?? "",
    },
    { takeNightNote: morning },
  );
  await setNight(body.date, { remembered: true });

  const drawing = settings.images && Boolean(draft) && !dream.imageUrl;
  after(async () => {
    try {
      await rewriteSigns(await listDreams());
    } catch (error) {
      console.error("Traumzeichen konnten nicht aktualisiert werden", error);
    }
    if (!drawing) return;
    try {
      await drawPicture(dream, origin);
    } catch (error) {
      console.error("Traumbild konnte nicht erzeugt werden", error);
    }
  });

  return json({ dream, complete: draft !== null, drawing });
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
