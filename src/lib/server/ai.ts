import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { createPartFromBase64, GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { formatDate, type Dream, type FollowUp, type Night } from "@/lib/dream";
import { HttpError } from "./api";
import { isProduction, requireEnv, requireModel } from "./env";
import { recordUsage } from "./usage";

// The quicker model asks the follow-up questions and writes short sentences;
// the stronger one writes the entry, where quality matters more than speed.
// Which models these are stands in the deployment's settings, see `requireModel`.
const followUpModel = () => requireModel("CLAUDE_FOLLOW_UP_MODEL");
const entryModel = () => requireModel("CLAUDE_ENTRY_MODEL");
const transcribeModel = () => requireModel("GEMINI_TRANSCRIBE_MODEL");

export const MAX_FOLLOW_UPS = 3;

/** Development only: canned answers, so the flow can be tried without keys. */
const mock = !isProduction && process.env.TRAUM_MOCK_AI === "1";

let anthropic: Anthropic | null = null;
const claude = () => (anthropic ??= new Anthropic({ apiKey: requireEnv("ANTHROPIC_API_KEY") }));

/**
 * How long a model may take to answer, in seconds, with every retry counted
 * in. A route is cut off after a fixed time (its maxDuration), and whatever it
 * had not stored by then is lost; so a call ends well before that and fails
 * like any other, which lets the caller store what was said as it is.
 * `quick`: a question or a sentence the person is waiting for, and the browser
 * gives up on after 45 seconds. `writing`: an entry, a review, a reading.
 */
const PATIENCE = { quick: 30, writing: 100, listening: 120 };
const within = (seconds: number) => ({ signal: AbortSignal.timeout(seconds * 1000) });

/** What every structured request gives back, whatever its schema. */
type Parsed<T> = {
  model: string;
  stop_reason: string | null;
  usage: { input_tokens: number; output_tokens: number };
  parsed_output: T | null;
};

/**
 * Sends a request for structured output and returns what it parsed, or null
 * when there is nothing to trust: a refusal (after the fallback model, too),
 * or output that never matched the schema. A second try often succeeds in
 * that case, so there is one. Usage is noted for every answer that arrives.
 * `seconds`: how long all of it may take; past that it fails like any call.
 */
async function structured<T>(
  seconds: number,
  request: (limit: { signal: AbortSignal }) => Promise<Parsed<T>>,
): Promise<T | null> {
  // One limit for both tries: together they must fit into the route's time.
  const limit = within(seconds);
  for (let attempt = 1; ; attempt++) {
    const last = attempt >= 2;
    let response: Parsed<T>;
    try {
      response = await request(limit);
    } catch (error) {
      // JSON cut short cannot be parsed. Errors from the API itself are something else.
      const unreadable = error instanceof Anthropic.AnthropicError && !(error instanceof Anthropic.APIError);
      if (!unreadable) throw error;
      console.error("Claude-Antwort ließ sich nicht lesen", error);
      if (last) return null;
      continue;
    }
    recordUsage({
      service: "Claude",
      model: response.model,
      input: response.usage.input_tokens,
      output: response.usage.output_tokens,
    });
    if (response.stop_reason === "schema_enforcement_failed" && !last) continue;
    return response.stop_reason === "end_turn" ? response.parsed_output : null;
  }
}

let google: GoogleGenAI | null = null;
const gemini = () => (google ??= new GoogleGenAI({ apiKey: requireEnv("GOOGLE_API_KEY") }));

// --- Speech to text --------------------------------------------------------

// Handed near silence, a speech model may write fitting sentences nobody said.
// Every listening instruction ends with this.
const ONLY_WHAT_IS_HEARD = `Die Aufnahme kann ganz oder über weite Strecken still sein oder nur Atmen, Rascheln, Rauschen oder Geräusche im Raum enthalten. Schreibe nur Wörter, die wirklich gesprochen werden und die du hörst. Setze nie eine Erzählung fort und ergänze nie Sätze, die passen könnten.`;

const TRANSCRIBE_PROMPT = `Transkribiere diese Sprachaufnahme wörtlich auf Deutsch.
Die Person erzählt direkt nach dem Aufwachen von einem Traum und spricht dabei oft leise, langsam oder in Bruchstücken.
Gib nur den gesprochenen Text zurück, ohne Zeitmarken, Sprecherangaben oder Anmerkungen.
Füllwörter wie "ähm" lässt du weg. Erfinde nichts dazu: Unverständliche Stellen markierst du mit [unverständlich].
${ONLY_WHAT_IS_HEARD}
Ist nichts zu hören, gib eine leere Antwort zurück.`;

const WHISPER_PROMPT = `Transkribiere diese Sprachaufnahme wörtlich auf Deutsch.
Die Person ist mitten in der Nacht aufgewacht und flüstert ein paar Stichworte zu einem Traum, sehr leise und oft nur einzelne Wörter, etwa "Boot, Sturm, alter Schulhof".
Gib nur das Geflüsterte zurück, einzelne Stichworte durch Kommas getrennt, ohne Zeitmarken oder Anmerkungen.
Erfinde nichts dazu: Unverständliche Stellen lässt du weg.
${ONLY_WHAT_IS_HEARD}
Ist nichts zu hören, gib eine leere Antwort zurück.`;

const SPOKEN_PROMPT = `Transkribiere diese Sprachaufnahme wörtlich auf Deutsch.
Die Person liegt im Bett und spricht leise ein oder zwei Sätze.
Gib nur den gesprochenen Text zurück, ohne Zeitmarken, Sprecherangaben oder Anmerkungen.
Füllwörter wie "ähm" lässt du weg. Erfinde nichts dazu.
${ONLY_WHAT_IS_HEARD}
Ist nichts zu hören, gib eine leere Antwort zurück.`;

/** What a recording holds; the listening instructions differ. */
export type RecordingKind = "traum" | "fluestern" | "satz";

const PROMPTS: Record<RecordingKind, string> = {
  traum: TRANSCRIBE_PROMPT,
  fluestern: WHISPER_PROMPT,
  satz: SPOKEN_PROMPT,
};

const MOCK_TEXTS: Record<RecordingKind, string> = {
  traum: "Ich war in einem Haus am Meer, und plötzlich stand das Wasser im Flur. Meine Schwester war auch da.",
  fluestern: "Boot, Sturm, alter Schulhof",
  satz: "Ich möchte vom Fliegen über das Meer träumen.",
};

/** What the speech recognition answers, as far as it matters here. */
type Heard = {
  text?: string;
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string }[];
};

/**
 * The words of a recording. An empty answer means silence only when the model
 * said so itself: it answered, and ended of its own accord. No answer at all,
 * or one that was blocked or cut off, says nothing about the recording, and
 * whoever took it for silence would throw the recording away: it fails
 * instead, and the recording stays on the device.
 */
export function spokenText(response: Heard): string {
  const text = (response.text ?? "").trim();
  if (text) return text;
  const blocked = response.promptFeedback?.blockReason;
  const answer = response.candidates?.[0];
  const ended = answer?.finishReason;
  if (blocked || !answer || (ended && ended !== "STOP" && ended !== "FINISH_REASON_UNSPECIFIED")) {
    console.error("Spracherkennung ohne Text", { blocked, ended, answers: response.candidates?.length ?? 0 });
    throw new HttpError(422, "Die Spracherkennung hat diese Aufnahme nicht gelesen.");
  }
  return "";
}

export async function transcribe(audio: Buffer, mimeType: string, kind: RecordingKind = "traum"): Promise<string> {
  if (mock) return MOCK_TEXTS[kind];
  const model = transcribeModel();
  const response = await gemini().models.generateContent({
    model,
    contents: [createPartFromBase64(audio.toString("base64"), mimeType), PROMPTS[kind]],
    config: { temperature: 0, abortSignal: AbortSignal.timeout(PATIENCE.listening * 1000) },
  });
  recordUsage({
    service: "Google",
    model,
    input: response.usageMetadata?.promptTokenCount ?? 0,
    output: response.usageMetadata?.candidatesTokenCount ?? 0,
  });
  return spokenText(response);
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

Manchmal gibt es eine Nachtnotiz: Stichworte, die die Person mitten in der Nacht geflüstert hat, um den Traum nicht zu vergessen. Kommt ein Stichwort daraus in der Erzählung noch nicht vor, frage zuerst danach, zum Beispiel: "Du hast nachts Sturm notiert. Was war mit dem Sturm?"

Sagt die Person, sie habe etwas gar nicht gesagt, hat die Spracherkennung es erfunden. Frage dann nicht weiter danach und auch nicht nach anderem aus derselben Antwort, das nicht zum übrigen Traum passt.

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
  if (mock) {
    if (input.followUps.length > 0) return null;
    return input.nightNote
      ? "Du hast nachts Sturm notiert. Was war mit dem Sturm?"
      : "Wo genau warst du, als das Wasser kam?";
  }

  const first = input.followUps.length === 0;
  const result = await structured(PATIENCE.quick, (limit) =>
    claude().beta.messages.parse({
      model: followUpModel(),
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "low",
        format: betaZodOutputFormat(FollowUpSchema),
      },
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
    }, limit),
  );
  if (!result || result.fertig) return null;
  return result.frage.trim() || null;
}

// --- The finished entry ----------------------------------------------------

const ENTRY_SYSTEM = `Du schreibst aus einer mündlichen Traumerzählung einen Eintrag für ein privates Traumtagebuch.
Die Erzählung wurde direkt nach dem Aufwachen gesprochen und per Spracherkennung verschriftlicht. Sie kann sprunghaft sein und Hörfehler enthalten; offensichtliche Hörfehler darfst du stillschweigend richtigstellen.
Sagt die Person in einer Antwort, sie habe etwas gar nicht gesagt, hat die Spracherkennung es erfunden: Es gehört nicht in den Eintrag.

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
- bild: die Kernszene des Traums als kurze Bildbeschreibung für eine Zeichnung, ein bis zwei Sätze, höchstens vierzig Wörter. Beschreibe nur, was zu sehen ist: Ort, Gestalten, das Seltsame. Diese Beschreibung verlässt als Einziges das Tagebuch, deshalb enthält sie keine Namen und keine Verwandtschaft ("eine Frau" statt "Mama"), keine Gefühle und keine Angaben zum Zeichenstil.
- bezug: Du bekommst, falls vorhanden, den Vorsatz vom Vorabend und Tagesrückblicke der letzten Tage. Hat der Traum erkennbar mit einem davon zu tun, beschreibe das in einem kurzen Satz und nenne den Tag ("Das Gespräch vom Dienstag taucht als Prüfung auf."). Erlebtes zeigt sich oft erst nach einigen Tagen im Traum. Erzwinge keinen Bezug: Gibt es keinen, bleibt das Feld leer.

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
  bild: z.string(),
  bezug: z.string(),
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
  imagePrompt: string;
  relation: string;
};

/** What the evenings before the dream held, to find links between day and dream. */
export type DayContext = { intention: string; dayNotes: { date: string; note: string }[] };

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
  days: DayContext;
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
      imagePrompt: "Ein Haus am Meer, in dessen Flur das Wasser steht. Zwei Gestalten sehen zu.",
      relation: input.days.intention ? "Das Meer passt zu deinem Vorsatz vom Abend." : "",
    };
  }

  const known = `<fruehere_stichworte>
Personen: ${input.known.people.join(", ") || "noch keine"}
Orte: ${input.known.places.join(", ") || "noch keine"}
Gefühle: ${input.known.feelings.join(", ") || "noch keine"}
Seltsames: ${input.known.oddities.join(", ") || "noch keine"}
</fruehere_stichworte>`;

  const days = [
    input.days.intention ? `<absicht_vom_abend>\n${input.days.intention}\n</absicht_vom_abend>` : "",
    input.days.dayNotes.length > 0
      ? `<tagesrueckblicke>\n${input.days.dayNotes
          .map(({ date, note }) => `${formatDate(date)}: ${note}`)
          .join("\n")}\n</tagesrueckblicke>`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  // If a safety classifier declines the request, the API retries on its
  // default fallback model within the same call instead of failing the entry.
  const result = await structured(PATIENCE.writing, (limit) =>
    claude().beta.messages.parse({
      model: entryModel(),
      max_tokens: 12000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "medium",
        format: betaZodOutputFormat(EntrySchema),
      },
      system: ENTRY_SYSTEM,
      messages: [
        {
          role: "user",
          content: [known, days, conversationText(input.transcript, input.followUps, input.nightNote)]
            .filter(Boolean)
            .join("\n\n"),
        },
      ],
    }, limit),
  );
  if (!result) return null;
  return {
    title: result.titel.trim(),
    summary: result.zusammenfassung.trim(),
    people: cleanTags(result.personen),
    places: cleanTags(result.orte),
    feelings: cleanTags(result.gefuehle),
    oddities: cleanTags(result.seltsames),
    clarity: Math.min(5, Math.max(1, result.klarheit)),
    lucid: result.luzid,
    imagePrompt: result.bild.trim(),
    relation: result.bezug.trim(),
  };
}

// --- Interpretation --------------------------------------------------------

const INTERPRET_SYSTEM = `Du schreibst eine mögliche Deutung zu einem Traum aus einem privaten Traumtagebuch. Die Person hat ausdrücklich darum gebeten.

Eine Traumdeutung ist Spekulation, und so soll sie sich lesen: als Angebot, nicht als Befund. Schreibe in Möglichkeiten ("könnte", "vielleicht", "ein Gedanke dazu").

So gehst du vor:
- Bleib nah an dem, was im Traum tatsächlich vorkam, vor allem an den Gefühlen und dem Seltsamen.
- Wenn du den Vorsatz vom Vorabend oder Tagesrückblicke bekommst, darfst du Verbindungen vorschlagen, ohne sie zu behaupten.
- Keine Sätze aus dem Symbollexikon ("Wasser steht für Gefühle"), die zu jedem Traum passen würden. Keine Diagnosen, keine Ratschläge fürs Leben.
- Zwei bis drei kurze Absätze in einfachem Deutsch und per Du. Am Ende steht eine offene Frage, mit der die Person selbst weiterdenken kann.
- Reiner Text ohne Überschriften, Listen oder Hervorhebungen.`;

function dreamText(dream: Dream): string {
  return `<traum datum="${dream.date}">
Titel: ${dream.title}
Zusammenfassung: ${dream.summary || "(keine)"}
Personen: ${dream.people.join(", ") || "keine"}
Orte: ${dream.places.join(", ") || "keine"}
Gefühle: ${dream.feelings.join(", ") || "keine"}
Seltsames: ${dream.oddities.join(", ") || "keines"}
Luzid: ${dream.lucid ? "ja" : "nein"}
</traum>`;
}

/** A speculative reading of a dream, written only when asked for. */
export async function interpret(dream: Dream, days: DayContext): Promise<string> {
  if (mock) {
    return "Vielleicht zeigt das Wasser im Flur etwas, das sich gerade in deinen Alltag drängt. Das ist nur ein Gedanke.\n\nWas in deinem Leben steht gerade vor der Tür?";
  }
  const context = [
    dreamText(dream),
    `<erzaehlung>\n${dream.transcript}\n</erzaehlung>`,
    days.intention ? `<absicht_vom_abend>\n${days.intention}\n</absicht_vom_abend>` : "",
    days.dayNotes.length > 0
      ? `<tagesrueckblicke>\n${days.dayNotes.map(({ date, note }) => `${formatDate(date)}: ${note}`).join("\n")}\n</tagesrueckblicke>`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const response = await claude().beta.messages.create({
    model: entryModel(),
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium" },
    system: INTERPRET_SYSTEM,
    messages: [{ role: "user", content: context }],
  }, within(PATIENCE.writing));
  recordUsage({
    service: "Claude",
    model: response.model,
    input: response.usage.input_tokens,
    output: response.usage.output_tokens,
  });
  const text = response.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("")
    .trim();
  if (response.stop_reason === "refusal" || !text) {
    throw new HttpError(502, "Zu diesem Traum konnte gerade keine Deutung geschrieben werden.");
  }
  return text;
}

// --- Picture description for older entries -----------------------------------

const PictureSchema = z.object({ bild: z.string() });

/** Describes a dream's core scene for the drawing, without names. */
export async function describeScene(dream: Dream): Promise<string> {
  if (mock) return "Ein Haus am Meer, in dessen Flur das Wasser steht. Zwei Gestalten sehen zu.";
  const result = await structured(PATIENCE.quick, (limit) =>
    claude().beta.messages.parse({
      model: followUpModel(),
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "low",
        format: betaZodOutputFormat(PictureSchema),
      },
      system: `Du beschreibst die Kernszene eines Traums für eine Zeichnung: ein bis zwei Sätze, höchstens vierzig Wörter.
Beschreibe nur, was zu sehen ist: Ort, Gestalten, das Seltsame. Die Beschreibung verlässt das private Tagebuch, deshalb enthält sie keine Namen und keine Verwandtschaft ("eine Frau" statt "Mama"), keine Gefühle und keine Angaben zum Zeichenstil.`,
      messages: [{ role: "user", content: dreamText(dream) }],
    }, limit),
  );
  return result?.bild.trim() ?? "";
}

// --- Evening: the sentence to fall asleep with -------------------------------

const IntentionSchema = z.object({ satz: z.string() });

/** Turns what the person wants to dream about into one sentence to repeat. */
export async function intentionSentence(wish: string): Promise<string> {
  if (mock) return "Heute Nacht fliege ich über das Meer.";
  const result = await structured(PATIENCE.quick, (limit) =>
    claude().beta.messages.parse({
      model: followUpModel(),
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "low",
        format: betaZodOutputFormat(IntentionSchema),
      },
      system: `Jemand liegt abends im Bett und sagt, wovon er oder sie heute Nacht träumen möchte. Der Text stammt aus einer Spracherkennung und kann Hörfehler enthalten.

Formuliere daraus genau einen Satz, den sich die Person beim Einschlafen vorsagen kann:
- in der Ich-Form und in der Gegenwart, beginnend mit "Heute Nacht"
- höchstens zwölf Wörter, bildhaft und konkret
- als das, was geschieht, nicht als das, was nicht geschehen soll
- nah an den eigenen Worten der Person, ohne etwas hinzuzudichten
Beispiel: "Heute Nacht fliege ich über das Meer."`,
      messages: [{ role: "user", content: `<wunsch>\n${wish}\n</wunsch>` }],
    }, limit),
  );
  return result?.satz.trim() ?? "";
}

// --- Weekly review ---------------------------------------------------------

export type WeekFacts = {
  dreams: Dream[];
  nights: Night[];
  /** How many dreams the week before held, for comparison. */
  dreamsBefore: number;
  newSigns: string[];
  recurringSigns: string[];
};

const WEEK_SYSTEM = `Du führst mit jemandem einen kurzen Wochenrückblick auf sein privates Traumtagebuch. Das Gespräch dauert zwei bis drei Minuten und wird vorgelesen, schreibe also so, wie man spricht: kurze Sätze, per Du, kein Aufzählungston.

Das Tagebuch hat zwei Ziele: sich besser an Träume zu erinnern und luzide Träume zu üben. Wiederkehrende Personen, Orte und seltsame Dinge heißen Traumzeichen; wer sie kennt, bemerkt eher, dass er träumt. Die Nachtübung ist kurzes Aufwachen nach etwa fünf Stunden Schlaf mit einer geführten Übung (MILD oder SSILD).

Du bekommst die Träume der Woche, die Nächte und die bereits ausgezählten Traumzeichen. Halte dich an diese Angaben und zähle nichts selbst neu.`;

const WeekSchema = z.object({
  zusammenfassung: z.string(),
  nachtuebung: z.string(),
  frage: z.string(),
});

function weekText(facts: WeekFacts): string {
  const nights = facts.nights
    .map(
      (night) =>
        `${formatDate(night.date)}: Traum erinnert ${night.remembered === null ? "unbekannt" : night.remembered ? "ja" : "nein"}, Nachtübung ${night.exercise || "keine"}${
          night.backAsleepQuickly === null ? "" : `, schnell wieder eingeschlafen ${night.backAsleepQuickly ? "ja" : "nein"}`
        }${night.intention ? `, Vorsatz: ${night.intention}` : ""}`,
    )
    .join("\n");
  return `<traeume anzahl="${facts.dreams.length}" vorwoche="${facts.dreamsBefore}">
${facts.dreams.map(dreamText).join("\n")}
</traeume>

<naechte>
${nights || "keine Angaben"}
</naechte>

<traumzeichen>
Neu in dieser Woche: ${facts.newSigns.join(", ") || "keine"}
Wiederkehrend (schon früher gesehen): ${facts.recurringSigns.join(", ") || "keine"}
</traumzeichen>`;
}

export type WeekOpening = { summary: string; exercise: string; question: string };

/** The first half of the weekly review: summary, night practice, one question. */
export async function weekOpening(facts: WeekFacts): Promise<WeekOpening> {
  if (mock) {
    return {
      summary: "Diese Woche hast du einen Traum festgehalten. Es ging ums Meer, und das Wasser kam bis in den Flur.",
      exercise: "Eine Nachtübung gab es diese Woche nicht, deshalb lässt sich noch nichts vergleichen.",
      question: "Welcher Moment aus den Träumen dieser Woche ist dir am stärksten geblieben?",
    };
  }
  const result = await structured(PATIENCE.writing, (limit) =>
    claude().beta.messages.parse({
      model: entryModel(),
      max_tokens: 12000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "medium",
        format: betaZodOutputFormat(WeekSchema),
      },
      system: `${WEEK_SYSTEM}

Schreibe den Auftakt des Rückblicks:
- zusammenfassung: drei bis fünf Sätze über die Träume der Woche. Was kam vor, was zieht sich durch, wie viele waren es im Vergleich zur Vorwoche. Nenne die neuen und die wiederkehrenden Traumzeichen beim Namen, genau so geschrieben wie angegeben. Keine Deutung.
- nachtuebung: ein bis zwei Sätze, die Nächte mit und ohne Nachtübung vergleichen (Erinnerung, Klarheit, luzide Träume). Gab es keine Nachtübung oder zu wenige Nächte für einen Vergleich, sag das schlicht, ohne zu drängen.
- frage: genau eine offene Frage an die Person, die sie in ein, zwei Sätzen mündlich beantworten kann und die an etwas Konkretes aus dieser Woche anknüpft.`,
      messages: [{ role: "user", content: weekText(facts) }],
    }, limit),
  );
  if (!result) {
    throw new HttpError(502, "Der Wochenrückblick konnte gerade nicht geschrieben werden.");
  }
  return {
    summary: result.zusammenfassung.trim(),
    exercise: result.nachtuebung.trim(),
    question: result.frage.trim(),
  };
}

const WeekEndSchema = z.object({ abschluss: z.string(), traumzeichen: z.string() });

export type WeekEnding = { closing: string; nextSign: string };

/** The second half: a reply to the person's answer and a dream sign for next week. */
export async function weekEnding(
  facts: WeekFacts,
  opening: WeekOpening,
  answer: string,
  /** Signs to choose from, the most frequent first. */
  candidates: string[],
): Promise<WeekEnding> {
  if (mock) {
    return {
      closing: "Danke, das passt gut zu dem Wasser im Flur. Achte nächste Woche auf Wasser im Flur.",
      nextSign: candidates[0] ?? "Wasser im Flur",
    };
  }
  const result = await structured(PATIENCE.writing, (limit) =>
    claude().beta.messages.parse({
      model: entryModel(),
      max_tokens: 12000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "medium",
        format: betaZodOutputFormat(WeekEndSchema),
      },
      system: `${WEEK_SYSTEM}

Der Auftakt ist schon gesprochen, die Person hat auf deine Frage geantwortet. Schreibe den Abschluss:
- traumzeichen: ein Traumzeichen, auf das die Person nächste Woche achten kann. Wähle eines aus der Liste der Kandidaten und schreibe es genau so, wie es dort steht. Bevorzuge, was oft vorkommt und im Traum leicht zu bemerken ist; die Antwort der Person darf die Wahl lenken. Ist die Liste leer, bleibt das Feld leer.
- abschluss: zwei bis drei Sätze. Geh kurz auf die Antwort ein, ohne sie zu deuten oder zu bewerten, und schließe mit dem Vorschlag, nächste Woche auf dieses Traumzeichen zu achten. Blieb die Antwort leer, lass den ersten Teil weg.`,
      messages: [
        {
          role: "user",
          content: `${weekText(facts)}

<auftakt>
${opening.summary}
${opening.exercise}
</auftakt>

<frage>
${opening.question}
</frage>

<antwort>
${answer || "(keine Antwort)"}
</antwort>

<kandidaten>
${candidates.join(", ") || "(keine)"}
</kandidaten>`,
        },
      ],
    }, limit),
  );
  if (!result) {
    throw new HttpError(502, "Der Wochenrückblick konnte gerade nicht abgeschlossen werden.");
  }
  return { closing: result.abschluss.trim(), nextSign: result.traumzeichen.trim() };
}
