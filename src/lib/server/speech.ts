import "server-only";
import { HttpError } from "./api";
import { isProduction } from "./env";
import { recordUsage } from "./usage";

const API = "https://api.elevenlabs.io";
// The fast model: a question should follow the answer without a long pause.
const MODEL = process.env.ELEVENLABS_MODEL ?? "eleven_flash_v2_5";
const TIMEOUT_MS = 15_000;

/** Development only: a tone instead of a voice, so the flow can be tried without a key. */
const mock = !isProduction && process.env.TRAUM_MOCK_AI === "1";

export type Speech = { audio: ArrayBuffer; type: string };

/** Thrown when no voice is set up. The app then shows questions as text only. */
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

let chosenVoice: Promise<string> | null = null;

/**
 * The voice to speak with. Until the settings let you pick one, this is
 * ELEVENLABS_VOICE_ID or, without it, the first voice of the account.
 */
function voice(): Promise<string> {
  if (process.env.ELEVENLABS_VOICE_ID) return Promise.resolve(process.env.ELEVENLABS_VOICE_ID);
  chosenVoice ??= (async () => {
    const response = await elevenLabs("/v2/voices?page_size=1");
    const data = (await response.json()) as { voices?: { voice_id?: string }[] };
    const id = data.voices?.[0]?.voice_id;
    if (!id) throw new NoVoiceError();
    return id;
  })();
  // A failed lookup should be tried again on the next question.
  chosenVoice.catch(() => (chosenVoice = null));
  return chosenVoice;
}

export async function speak(text: string): Promise<Speech> {
  if (mock) return { audio: tone(), type: "audio/wav" };
  const response = await elevenLabs(`/v1/text-to-speech/${encodeURIComponent(await voice())}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      model_id: MODEL,
      // The multilingual model detects the language itself and does not take this.
      ...(MODEL.includes("multilingual") ? {} : { language_code: "de" }),
    }),
  });
  // ElevenLabs bills by characters, so that is what goes into the usage sheet.
  recordUsage({ service: "ElevenLabs", model: MODEL, input: text.length, output: 0 });
  return { audio: await response.arrayBuffer(), type: response.headers.get("content-type") ?? "audio/mpeg" };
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
