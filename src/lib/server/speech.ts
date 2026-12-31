import "server-only";
import { createHash } from "node:crypto";
import { clip, CLIPS, type Clip } from "@/lib/clips";
import { clampSpeed, type Mode, type Settings } from "@/lib/settings";
import { HttpError } from "./api";
import { isProduction, requireModel } from "./env";
import { loadSettings } from "./settings";
import { readFileBytes, readJson, writeFileBytes, writeJson } from "./store";
import { recordUsage } from "./usage";

const API = "https://api.elevenlabs.io";
const TIMEOUT_MS = 20_000;

/** Development only: a tone instead of a voice, so the flow can be tried without a key. */
const mock = !isProduction && process.env.TRAUM_MOCK_AI === "1";

export type Speech = { audio: ArrayBuffer; type: string };

/**
 * The model that speaks; a fast one, so that a question follows the answer
 * without a long pause. Which one stands in the deployment's settings, see
 * `requireModel`. Without a key the app stays silent and needs none.
 */
function speechModel(): string {
  if (mock || !process.env.ELEVENLABS_API_KEY) return "";
  return requireModel("ELEVENLABS_MODEL");
}

/** Thrown when no voice is set up. The app then shows its texts only. */
export class NoVoiceError extends Error {}

async function elevenLabs(path: string, init: RequestInit = {}): Promise<Response> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new NoVoiceError();
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      ...init,
      headers: { ...init.headers, "xi-api-key": key },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new HttpError(502, "Die Sprachausgabe ist nicht erreichbar.");
  }
  if (!response.ok) {
    // The body names the cause (wrong key, used-up quota), which belongs in the log.
    console.error("ElevenLabs", response.status, (await response.text()).slice(0, 500));
    throw new HttpError(502, "Die Sprachausgabe hat abgelehnt.");
  }
  return response;
}

// --- Voices ----------------------------------------------------------------

export type Voice = {
  id: string;
  name: string;
  /** "weiblich", "männlich" or empty when the voice does not say. */
  gender: string;
  description: string;
  /** Whether the voice is confirmed to speak German well. */
  german: boolean;
};

type RawVoice = {
  voice_id?: string;
  name?: string;
  description?: string | null;
  labels?: Record<string, string> | null;
  verified_languages?: { language?: string }[] | null;
};

const GENDERS: Record<string, string> = { female: "weiblich", male: "männlich" };

const MOCK_VOICES: Voice[] = [
  { id: "stimme-anna", name: "Anna", gender: "weiblich", description: "Ruhig und warm", german: true },
  { id: "stimme-jonas", name: "Jonas", gender: "männlich", description: "Tief und gelassen", german: true },
  { id: "stimme-mara", name: "Mara", gender: "weiblich", description: "Hell und klar", german: true },
  { id: "stimme-ben", name: "Ben", gender: "männlich", description: "Freundlich", german: false },
];

/** The voices of the ElevenLabs account, those confirmed for German first. */
export async function listVoices(): Promise<Voice[]> {
  if (mock) return MOCK_VOICES;
  const response = await elevenLabs("/v2/voices?page_size=100");
  const data = (await response.json()) as { voices?: RawVoice[] };
  return (data.voices ?? [])
    .filter((voice): voice is RawVoice & { voice_id: string } => Boolean(voice.voice_id))
    .map((voice) => ({
      id: voice.voice_id,
      name: voice.name ?? "Stimme",
      gender: GENDERS[voice.labels?.gender ?? ""] ?? "",
      description: voice.description?.trim() ?? "",
      german: Boolean(voice.verified_languages?.some((entry) => entry.language === "de")),
    }))
    .sort((a, b) => Number(b.german) - Number(a.german) || a.name.localeCompare(b.name, "de"));
}

let firstVoice: Promise<string> | null = null;

/**
 * The voice to speak with: the one chosen in the settings; before any is
 * chosen, ELEVENLABS_VOICE_ID or the first voice of the account.
 */
async function resolveVoice(settings: Settings): Promise<string> {
  if (settings.voiceId) return settings.voiceId;
  if (process.env.ELEVENLABS_VOICE_ID) return process.env.ELEVENLABS_VOICE_ID;
  if (mock) return MOCK_VOICES[0].id;
  firstVoice ??= (async () => {
    const response = await elevenLabs("/v2/voices?page_size=1");
    const data = (await response.json()) as { voices?: RawVoice[] };
    const id = data.voices?.[0]?.voice_id;
    if (!id) throw new NoVoiceError();
    return id;
  })();
  // A failed lookup should be tried again on the next question.
  firstVoice.catch(() => (firstVoice = null));
  return firstVoice;
}

// --- Speaking --------------------------------------------------------------

async function synthesize(text: string, voice: string, speed: number): Promise<Speech> {
  if (mock) return { audio: tone(), type: "audio/wav" };
  const model = speechModel();
  const response = await elevenLabs(`/v1/text-to-speech/${encodeURIComponent(voice)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      model_id: model,
      // The multilingual model detects the language itself and does not take this.
      ...(model.includes("multilingual") ? {} : { language_code: "de" }),
      // Sent only when it differs, so the voice's own stored settings apply otherwise.
      ...(speed === 1 ? {} : { voice_settings: { speed } }),
    }),
  });
  // ElevenLabs bills by characters, so that is what goes into the usage sheet.
  recordUsage({ service: "ElevenLabs", model, input: text.length, output: 0 });
  return { audio: await response.arrayBuffer(), type: response.headers.get("content-type") ?? "audio/mpeg" };
}

/**
 * Speaks a text in the voice and tempo of a mode. `voice` and `speed` override
 * the settings, for trying a voice before choosing it.
 */
export async function speak(
  text: string,
  options: { mode?: Mode; voice?: string; speed?: number } = {},
): Promise<Speech> {
  const settings = await loadSettings();
  const voice = options.voice || (await resolveVoice(settings));
  const speed = clampSpeed(options.speed ?? settings.speed[options.mode ?? "morgen"]);
  return synthesize(text, voice, speed);
}

// --- Fixed texts -----------------------------------------------------------

/** What is stored about each generated file, per voice. */
type Manifest = Record<
  string,
  Record<string, { hash: string; type: string; createdAt: string; file?: string }>
>;
const MANIFEST = "audio/manifest.json";

const CLIP_TYPE = mock ? "audio/wav" : "audio/mpeg";
const folder = (voice: string) => `audio/${voice.replace(/[^A-Za-z0-9_-]/g, "_")}`;
/** Where files lay before their name carried the fingerprint. */
const oldFileName = (voice: string, id: string, type: string) =>
  `${folder(voice)}/${id}.${type === "audio/wav" ? "wav" : "mp3"}`;
/** The fingerprint is part of the name, so a file is found without looking anything up. */
const fileName = (voice: string, id: string, hash: string) =>
  `${folder(voice)}/${id}.${hash}.${CLIP_TYPE === "audio/wav" ? "wav" : "mp3"}`;

/** Changes whenever the audio would sound different: text, tempo or model. */
const fingerprint = (entry: Clip, settings: Settings) =>
  createHash("sha256")
    .update(`${entry.text}|${settings.speed[entry.mode].toFixed(2)}|${speechModel()}`)
    .digest("hex")
    .slice(0, 16);

/**
 * What a device keeps its copy under. Unlike the fingerprint it changes with
 * the voice as well: the files of two voices lie in two folders on the server,
 * but a device holds one copy of each text.
 */
const versionFor = (voice: string, hash: string) =>
  createHash("sha256").update(`${voice}|${hash}`).digest("hex").slice(0, 16);

export type ClipStatus = "fehlt" | "erzeugt" | "veraltet";
export type ClipInfo = Clip & {
  status: ClipStatus;
  /** Identifies the audio as it should sound now; devices keep their copy under it. */
  version: string;
};

export type ClipOverview = {
  /** Whether a voice was chosen in the settings. */
  voiceChosen: boolean;
  voiceName: string;
  clips: ClipInfo[];
};

export async function clipOverview(): Promise<ClipOverview> {
  const settings = await loadSettings();
  const manifest = settings.voiceId ? ((await readJson<Manifest>(MANIFEST)) ?? {}) : {};
  const stored = manifest[settings.voiceId] ?? {};
  // The voice that will speak, so that the list and the audio name the same version.
  const voice = await resolveVoice(settings).catch(() => settings.voiceId);
  return {
    voiceChosen: Boolean(settings.voiceId),
    voiceName: settings.voiceName,
    clips: CLIPS.map((entry) => {
      const file = stored[entry.id];
      const hash = fingerprint(entry, settings);
      const status: ClipStatus = !file ? "fehlt" : file.hash === hash ? "erzeugt" : "veraltet";
      return { ...entry, status, version: versionFor(voice, hash) };
    }),
  };
}

// Several texts are generated side by side; the list of them is written one at a time.
let manifestTurn: Promise<unknown> = Promise.resolve();

function noteClip(voice: string, id: string, hash: string, file: string): Promise<void> {
  const turn = manifestTurn.then(async () => {
    const manifest = (await readJson<Manifest>(MANIFEST)) ?? {};
    manifest[voice] = {
      ...manifest[voice],
      [id]: { hash, type: CLIP_TYPE, createdAt: new Date().toISOString(), file },
    };
    await writeJson(MANIFEST, manifest);
  });
  manifestTurn = turn.catch(() => undefined);
  return turn;
}

/** Texts being generated right now, so that two requests for one do not both pay for it. */
const making = new Map<string, Promise<Speech>>();

function makeClip(entry: Clip, settings: Settings, voice: string): Promise<Speech> {
  const hash = fingerprint(entry, settings);
  const file = fileName(voice, entry.id, hash);
  let pending = making.get(file);
  if (!pending) {
    pending = (async () => {
      const speech = await synthesize(entry.text, voice, settings.speed[entry.mode]);
      await writeFileBytes(file, speech.audio, CLIP_TYPE);
      // The list only feeds the admin area; the audio is there without it.
      await noteClip(voice, entry.id, hash, file).catch((error) =>
        console.error("Liste der Audiotexte konnte nicht geschrieben werden", error),
      );
      return speech;
    })();
    making.set(file, pending);
    void pending.catch(() => undefined).then(() => making.delete(file));
  }
  return pending;
}

/** Generates one fixed text for the chosen voice and stores the file. */
export async function generateClip(id: string): Promise<void> {
  const settings = await loadSettings();
  if (!settings.voiceId) throw new HttpError(409, "Wähle zuerst in den Einstellungen eine Stimme.");
  await makeClip(clip(id), settings, settings.voiceId);
}

/**
 * The audio of a fixed text as it should sound now, with its version. What is
 * not stored yet, or was stored for another tempo or wording, is generated on
 * the spot, so the app never stays silent for want of a prepared file.
 */
export async function clipAudio(id: string): Promise<Speech & { version: string }> {
  const entry = clip(id);
  const settings = await loadSettings();
  const voice = await resolveVoice(settings);
  const hash = fingerprint(entry, settings);
  const version = versionFor(voice, hash);

  const stored = await readFileBytes(fileName(voice, id, hash));
  if (stored) return { audio: stored.data, type: stored.type, version };

  // Generated in the admin area before file names carried the fingerprint.
  const listed = ((await readJson<Manifest>(MANIFEST)) ?? {})[voice]?.[id];
  if (listed?.hash === hash && !listed.file) {
    const old = await readFileBytes(oldFileName(voice, id, listed.type));
    if (old) {
      // Put where it is found at once from now on. If that fails, this way still works.
      await writeFileBytes(fileName(voice, id, hash), old.data, old.type).catch(() => undefined);
      return { audio: old.data, type: old.type, version };
    }
  }

  return { ...(await makeClip(entry, settings, voice)), version };
}

// --- Account usage ---------------------------------------------------------

export type SpeechQuota = { used: number; limit: number; resetsAt: string | null };

/** How much of the month's allowance is used, if the key may read that. */
export async function speechQuota(): Promise<SpeechQuota | null> {
  if (mock) return { used: 1234, limit: 10_000, resetsAt: null };
  try {
    const response = await elevenLabs("/v1/user/subscription");
    const data = (await response.json()) as {
      character_count?: number;
      character_limit?: number;
      next_character_count_reset_unix?: number;
    };
    if (typeof data.character_count !== "number" || typeof data.character_limit !== "number") return null;
    return {
      used: data.character_count,
      limit: data.character_limit,
      resetsAt: data.next_character_count_reset_unix
        ? new Date(data.next_character_count_reset_unix * 1000).toISOString()
        : null,
    };
  } catch {
    return null;
  }
}

/** Half a second of a soft tone as a WAV file. */
function tone(): ArrayBuffer {
  const rate = 16_000;
  const samples = rate / 2;
  const buffer = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(buffer);
  const ascii = (offset: number, value: string) =>
    [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    const fade = Math.sin((Math.PI * i) / samples);
    view.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 330 * i) / rate) * fade * 6000, true);
  }
  return buffer;
}
