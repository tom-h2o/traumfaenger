import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { createPartFromBase64, GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { FollowUp } from "@/lib/dream";
import { isProduction, requireEnv } from "./env";
import { recordUsage } from "./usage";

// A fast model keeps the pause before each follow-up question short; the
// stronger one writes the entry, where quality matters more than speed.
const FOLLOW_UP_MODEL = process.env.CLAUDE_FOLLOW_UP_MODEL ?? "claude-haiku-5-5";
const ENTRY_MODEL = process.env.CLAUDE_ENTRY_MODEL ?? "claude-opus-5-5";
const TRANSCRIBE_MODEL = process.env.GEMINI_TRANSCRIBE_MODEL ?? "gemini-3.5-flash";

export const MAX_FOLLOW_UPS = 3;

/** Development only: canned answers, so the flow can be tried without keys. */
const mock = !isProduction && process.env.TRAUM_MOCK_AI === "1";

let anthropic: Anthropic | null = null;
const claude = () => (anthropic ??= new Anthropic({ apiKey: requireEnv("ANTHROPIC_API_KEY") }));

let google: GoogleGenAI | null = null;
const gemini = () => (google ??= new GoogleGenAI({ apiKey: requireEnv("GOOGLE_API_KEY") }));

// --- Speech to text --------------------------------------------------------

const TRANSCRIBE_PROMPT = `Transkribiere diese Sprachaufnahme wörtlich auf Deutsch.
Die Person erzählt direkt nach dem Aufwachen von einem Traum und spricht dabei oft leise, langsam oder in Bruchstücken.
Gib nur den gesprochenen Text zurück, ohne Zeitmarken, Sprecherangaben oder Anmerkungen.
Füllwörter wie "ähm" lässt du weg. Erfinde nichts dazu: Unverständliche Stellen markierst du mit [unverständlich].
Ist nichts zu hören, gib eine leere Antwort zurück.`;

export async function transcribe(audio: Buffer, mimeType: string): Promise<string> {
  if (mock) return "Ich war in einem Haus am Meer, und plötzlich stand das Wasser im Flur. Meine Schwester war auch da.";
  const response = await gemini().models.generateContent({
    model: TRANSCRIBE_MODEL,
    contents: [createPartFromBase64(audio.toString("base64"), mimeType), TRANSCRIBE_PROMPT],
    config: { temperature: 0 },
  });
  recordUsage({
    service: "Google",
    model: TRANSCRIBE_MODEL,
    input: response.usageMetadata?.promptTokenCount ?? 0,
    output: response.usageMetadata?.candidatesTokenCount ?? 0,
  });
  return (response.text ?? "").trim();
}

// --- Follow-up questions ---------------------------------------------------

const FOLLOW_UP_SYSTEM = `Du hilfst jemandem, direkt nach dem Aufwachen einen Traum festzuhalten.
Die Person liegt noch im Halbschlaf, hat die Augen meist geschlossen und antwortet per Stimme. Traumerinnerungen verblassen in Minuten, deshalb zählt jede Frage.

Du bekommst, was bisher erzählt wurde. Der Text stammt aus einer Spracherkennung und kann Hörfehler enthalten.

Entscheide, ob eine weitere Rückfrage hilft, mehr vom Traum zu bergen, und stelle dann genau eine.

So fragst du:
- Knüpfe an etwas an, das die Person selbst gesagt hat, am liebsten an das Seltsamste oder Unklarste. Beispiel: "Wo genau warst du, als das Wasser kam?"
- Frage nach dem, was noch fehlt: Ort, Personen, Gefühl, was davor oder danach geschah.
- Lege nichts in den Mund. Frage offen ("Wie sah der Raum aus?") statt mit Vorgabe ("War der Raum dunkel?"), denn Vorgaben verfälschen Erinnerungen.
- Ein kurzer Satz, höchstens etwa fünfzehn Wörter, in einfachem Deutsch und per Du. Die Frage wird vorgelesen und groß angezeigt.
- Keine Deutung, kein Lob, keine Einleitung, keine Wiederholung dessen, was gesagt wurde.

Setze "fertig" auf true und lass "frage" leer, wenn der Traum schon rund erzählt ist, wenn die Person sagt, dass sie nichts mehr weiß, oder wenn eine weitere Frage nur noch Kleinigkeiten brächte.`;

const FollowUpSchema = z.object({
  fertig: z.boolean(),
  frage: z.string(),
});

function conversationText(transcript: string, followUps: FollowUp[], nightNote: string): string {
  const parts = [`<erzaehlung>\n${transcript}\n</erzaehlung>`];
  if (nightNote) parts.push(`<nachtnotiz>\n${nightNote}\n</nachtnotiz>`);
  for (const { question, answer } of followUps) {
    parts.push(`<rueckfrage>\n${question}\n</rueckfrage>\n<antwort>\n${answer}\n</antwort>`);
  }
  return parts.join("\n\n");
}

/** The next question to ask, or null when the conversation should end. */
export async function nextQuestion(input: {
  transcript: string;
  followUps: FollowUp[];
  nightNote: string;
}): Promise<string | null> {
  if (input.followUps.length >= MAX_FOLLOW_UPS) return null;
  if (mock) return input.followUps.length === 0 ? "Wo genau warst du, als das Wasser kam?" : null;

  const first = input.followUps.length === 0;
  const response = await claude().messages.parse({
    model: FOLLOW_UP_MODEL,
    max_tokens: 2000,
    output_config: { effort: "low", format: zodOutputFormat(FollowUpSchema) },
    system: FOLLOW_UP_SYSTEM,
    messages: [
      {
        role: "user",
        content: `${conversationText(input.transcript, input.followUps, input.nightNote)}\n\n${
          first
            ? "Bisher gab es keine Rückfrage. Stelle eine, außer die Person hat ausdrücklich gesagt, dass sie nichts mehr weiß."
            : `Bisher gab es ${input.followUps.length} von höchstens ${MAX_FOLLOW_UPS} Rückfragen.`
        }`,
      },
    ],
  });
  recordUsage({
    service: "Claude",
    model: FOLLOW_UP_MODEL,
    input: response.usage.input_tokens,
    output: response.usage.output_tokens,
  });
  const result = response.parsed_output;
  if (!result || result.fertig) return null;
  return result.frage.trim() || null;
}

// --- The finished entry ----------------------------------------------------

const ENTRY_SYSTEM = `Du schreibst aus einer mündlichen Traumerzählung einen Eintrag für ein privates Traumtagebuch.
Die Erzählung wurde direkt nach dem Aufwachen gesprochen und per Spracherkennung verschriftlicht. Sie kann sprunghaft sein und Hörfehler enthalten; offensichtliche Hörfehler darfst du stillschweigend richtigstellen.

Das Tagebuch dient zwei Zwecken: sich an Träume zu erinnern und wiederkehrende Elemente zu erkennen, die später als persönliche Traumzeichen beim luziden Träumen helfen. Deshalb sind die Stichworte genauso wichtig wie die Zusammenfassung.

Der Eintrag:
- titel: kurzer, konkreter Name für den Traum, zwei bis fünf Wörter, ohne Anführungszeichen.
- zusammenfassung: der Traum in wenigen klaren Sätzen, in der Ich-Form und in der Vergangenheit, in der Reihenfolge des Geschehens. Nur was erzählt wurde. Keine Deutung, keine Ausschmückung.
- personen: wer vorkam, so wie die Person sie nennt ("Mama", "Jonas", "unbekannte Frau").
- orte: wo der Traum spielte ("Haus am Meer", "alter Schulhof").
- gefuehle: wie es sich anfühlte, als einzelne Wörter ("Angst", "Staunen").
- seltsames: was im Wachleben nicht möglich oder sehr unwahrscheinlich wäre ("Fliegen", "Wasser im Flur", "Ort verwandelt sich").
- klarheit: wie gut der Traum erinnert wird, von 1 (nur ein Bruchstück oder Gefühl) bis 5 (lange, zusammenhängende Handlung mit vielen Einzelheiten). Sagt die Person selbst etwas dazu, gilt das.
- luzid: true nur, wenn die Person im Traum gemerkt hat, dass sie träumt.

Stichworte sind kurz, höchstens drei Wörter, ohne Komma oder Semikolon, im Singular und ohne Artikel. Kommt etwas nicht vor, bleibt die Liste leer.
Du bekommst die Stichworte früherer Träume. Passt eines davon auf diesen Traum, verwende es wörtlich wieder, statt eine neue Schreibweise einzuführen ("Mama" bleibt "Mama", nicht "Mutter"). Nur so lassen sich Wiederholungen zählen.`;

const EntrySchema = z.object({
  titel: z.string(),
  zusammenfassung: z.string(),
  personen: z.array(z.string()),
  orte: z.array(z.string()),
  gefuehle: z.array(z.string()),
  seltsames: z.array(z.string()),
  klarheit: z.number().int(),
  luzid: z.boolean(),
});

export type EntryDraft = {
  title: string;
  summary: string;
  people: string[];
  places: string[];
  feelings: string[];
  oddities: string[];
  clarity: number;
  lucid: boolean;
};

export type KnownTags = { people: string[]; places: string[]; feelings: string[]; oddities: string[] };

const cleanTags = (tags: string[]) => [
  ...new Set(tags.map((tag) => tag.replace(/[,;]/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean)),
];

/** Writes the entry, or returns null when the model declined to. */
export async function writeEntry(input: {
  transcript: string;
  followUps: FollowUp[];
  nightNote: string;
  known: KnownTags;
}): Promise<EntryDraft | null> {
  if (mock) {
    return {
      title: "Wasser im Flur",
      summary: "Ich war in einem Haus am Meer. Plötzlich stand Wasser im Flur. Meine Schwester war bei mir.",
      people: ["Schwester"],
      places: ["Haus am Meer"],
      feelings: ["Unruhe"],
      oddities: ["Wasser im Flur"],
      clarity: 3,
      lucid: false,
    };
  }

  const known = `<fruehere_stichworte>
Personen: ${input.known.people.join(", ") || "noch keine"}
Orte: ${input.known.places.join(", ") || "noch keine"}
Gefühle: ${input.known.feelings.join(", ") || "noch keine"}
Seltsames: ${input.known.oddities.join(", ") || "noch keine"}
</fruehere_stichworte>`;

  // If a safety classifier declines the request, the API retries on its
  // default fallback model within the same call instead of failing the entry.
  const response = await claude().beta.messages.parse({
    model: ENTRY_MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(EntrySchema) },
    system: ENTRY_SYSTEM,
    messages: [
      {
        role: "user",
        content: `${known}\n\n${conversationText(input.transcript, input.followUps, input.nightNote)}`,
      },
    ],
  });
  recordUsage({
    service: "Claude",
    model: response.model,
    input: response.usage.input_tokens,
    output: response.usage.output_tokens,
  });

  const result = response.parsed_output;
  if (response.stop_reason === "refusal" || !result) return null;
  return {
    title: result.titel.trim(),
    summary: result.zusammenfassung.trim(),
    people: cleanTags(result.personen),
    places: cleanTags(result.orte),
    feelings: cleanTags(result.gefuehle),
    oddities: cleanTags(result.seltsames),
    clarity: Math.min(5, Math.max(1, result.klarheit)),
    lucid: result.luzid,
  };
}
