import { z } from "zod";
import type { Dream } from "@/lib/dream";
import { api, json } from "@/lib/server/api";
import { writeEntry, type KnownTags } from "@/lib/server/ai";
import { listDreams, markNight, saveDream } from "@/lib/server/journal";
import { dateSchema, followUpsSchema, parseBody, transcriptSchema } from "@/lib/server/validate";

// Writing the entry can take a while on a long dream.
export const maxDuration = 120;

export const GET = api(async () => json({ dreams: await listDreams() }));

const Body = z.object({
  id: z.uuid(),
  date: dateSchema,
  transcript: transcriptSchema.min(1),
  followUps: followUpsSchema,
  nightNote: z.string().max(5000).default(""),
});

/** The most used tags of earlier dreams, so new entries reuse their spelling. */
function knownTags(dreams: Dream[]): KnownTags {
  const top = (pick: (dream: Dream) => string[]) => {
    const counts = new Map<string, number>();
    for (const dream of dreams) for (const tag of pick(dream)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 60)
      .map(([tag]) => tag);
  };
  return {
    people: top((d) => d.people),
    places: top((d) => d.places),
    feelings: top((d) => d.feelings),
    oddities: top((d) => d.oddities),
  };
}

function fullTranscript(body: z.infer<typeof Body>): string {
  const parts = [body.transcript.trim()];
  for (const { question, answer } of body.followUps) {
    parts.push(`Rückfrage: ${question}\nAntwort: ${answer.trim()}`);
  }
  return parts.join("\n\n");
}

const fallbackTitle = (date: string) => {
  const [, month, day] = date.split("-");
  return `Traum vom ${Number(day)}.${Number(month)}.`;
};

export const POST = api(async ({ request }) => {
  const body = await parseBody(request, Body);
  const earlier = (await listDreams()).filter((dream) => dream.id !== body.id);

  // Losing the dream is worse than an unpolished entry: if the entry cannot be
  // written, what was said is stored as it is.
  const draft = await writeEntry({ ...body, known: knownTags(earlier) }).catch((error) => {
    console.error("Eintrag konnte nicht geschrieben werden", error);
    return null;
  });

  const dream: Dream = {
    id: body.id,
    date: body.date,
    createdAt: new Date().toISOString(),
    title: draft?.title || fallbackTitle(body.date),
    summary: draft?.summary ?? "",
    transcript: fullTranscript(body),
    nightNote: body.nightNote,
    people: draft?.people ?? [],
    places: draft?.places ?? [],
    feelings: draft?.feelings ?? [],
    oddities: draft?.oddities ?? [],
    clarity: draft?.clarity ?? null,
    lucid: draft?.lucid ?? null,
    interpretation: "",
    imageUrl: "",
  };
  await saveDream(dream);
  await markNight(body.date, true);
  return json({ dream, complete: draft !== null });
});
