import { api, HttpError, json } from "@/lib/server/api";
import { transcribe, type RecordingKind } from "@/lib/server/ai";

// Vercel accepts request bodies up to 4.5 MB; the browser records in segments
// that stay below this.
const MAX_BYTES = 4.4 * 1024 * 1024;

const KINDS: RecordingKind[] = ["traum", "fluestern", "satz"];

export const POST = api(async ({ request }) => {
  const mimeType = (request.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!mimeType.startsWith("audio/")) throw new HttpError(415, "Es wird eine Audioaufnahme erwartet.");
  const wanted = new URL(request.url).searchParams.get("art");
  const kind = KINDS.find((candidate) => candidate === wanted) ?? "traum";
  const audio = Buffer.from(await request.arrayBuffer());
  if (audio.length === 0) throw new HttpError(400, "Die Aufnahme ist leer.");
  if (audio.length > MAX_BYTES) throw new HttpError(413, "Die Aufnahme ist zu groß.");
  return json({ text: await transcribe(audio, mimeType, kind) });
});
