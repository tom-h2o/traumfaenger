import { after } from "next/server";
import { z } from "zod";
import { api, HttpError, json } from "@/lib/server/api";
import { draftEntry } from "@/lib/server/dreams";
import { listDreams, listNights, rewriteSigns, updateDream } from "@/lib/server/journal";
import { parseBody } from "@/lib/server/validate";

export const maxDuration = 120;

const Body = z.object({ id: z.uuid(), keepLucid: z.boolean().optional() });

/**
 * Writes the entry from what was said: for a dream that was saved as spoken
 * when writing failed, or afresh after what was said has been corrected.
 * `keepLucid`: whether it was lucid has just been set by hand and stays.
 */
export const POST = api(async ({ request }) => {
  const { id, keepLucid } = await parseBody(request, Body);
  const [dreams, nights] = await Promise.all([listDreams(), listNights()]);
  const stored = dreams.find((dream) => dream.id === id);
  if (!stored) throw new HttpError(404, "Dieser Traum wurde nicht gefunden.");
  if (!stored.transcript) throw new HttpError(409, "Zu diesem Traum wurde noch nichts erzählt.");

  // The stored text already holds the questions and answers.
  const draft = await draftEntry({
    id,
    date: stored.date,
    transcript: stored.transcript,
    followUps: [],
    nightNote: stored.nightNote,
    dreams,
    nights,
  });
  if (!draft) throw new HttpError(502, "Der Eintrag konnte gerade nicht geschrieben werden.");

  const dream = await updateDream(id, {
    title: draft.title || stored.title,
    summary: draft.summary,
    people: draft.people,
    places: draft.places,
    feelings: draft.feelings,
    oddities: draft.oddities,
    clarity: draft.clarity,
    lucid: keepLucid ? stored.lucid : draft.lucid,
    imagePrompt: draft.imagePrompt,
    relation: draft.relation,
  });
  after(async () => {
    try {
      await rewriteSigns(await listDreams());
    } catch (error) {
      console.error("Traumzeichen konnten nicht aktualisiert werden", error);
    }
  });
  return json({ dream });
});
