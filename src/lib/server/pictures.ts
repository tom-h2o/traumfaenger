import "server-only";
import { GoogleGenAI } from "@google/genai";
import sharp from "sharp";
import type { Dream } from "@/lib/dream";
import { describeScene } from "./ai";
import { HttpError } from "./api";
import { isProduction, requireEnv, requireModel } from "./env";
import { updateDream } from "./journal";
import { REFERENCE_IMAGE } from "./reference-image";
import { readFileBytes, removeFile, writeFileBytes, type StoredFile } from "./store";
import { recordUsage } from "./usage";

// Which model draws stands in the deployment's settings, see `requireModel`.
const imageModel = () => requireModel("GEMINI_IMAGE_MODEL");

/**
 * How long drawing may take. After a dream is saved, the picture is drawn in
 * what is left of that request's time; one that hangs must not use it all up.
 */
const PICTURE_SECONDS = 60;

/** Added to every picture, so all of them look like pages of one diary. */
const STYLE = "feine Bernstein-Linien auf Nachthimmel, wie eine Tagebuchskizze";

/** Development only: a drawn placeholder, so the flow can be tried without a key. */
const mock = !isProduction && process.env.TRAUM_MOCK_AI === "1";

let google: GoogleGenAI | null = null;
const gemini = () => (google ??= new GoogleGenAI({ apiKey: requireEnv("GOOGLE_API_KEY") }));

const fileName = (id: string, version: string) => `bilder/${id}/${version}.webp`;
const PICTURE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PICTURE_VERSION = /^[a-z0-9]{1,16}$/;

/** The stored file a dream's picture link points at. */
function storedVersion(dream: Dream): string | null {
  try {
    return new URL(dream.imageUrl, "https://app.invalid").searchParams.get("v");
  } catch {
    return null;
  }
}

async function generate(description: string): Promise<Buffer> {
  if (mock) {
    // Differs from call to call, like a real second version would.
    const x = 200 + Math.round(Math.random() * 600);
    return sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="#12163a"/><circle cx="${x}" cy="380" r="150" fill="none" stroke="#E8B86B" stroke-width="5"/><path d="M0 760 C300 660 700 840 1024 720" fill="none" stroke="#E8B86B" stroke-width="5"/></svg>`,
      ),
    )
      .png()
      .toBuffer();
  }

  const model = imageModel();
  // Only this short description goes to Google, never the dream itself.
  const interaction = await gemini().interactions.create({
    model,
    input: [
      {
        type: "text",
        text: `Zeichne diese Traumszene: ${description}

Stil: ${STYLE}. Übernimm Linienführung, Farben und Stimmung des beigefügten Bildes, aber nicht sein Motiv. Keine Schrift, keine Buchstaben, kein Rahmen.`,
      },
      { type: "image", mime_type: REFERENCE_IMAGE.mimeType, data: REFERENCE_IMAGE.data },
    ],
    response_format: { type: "image", aspect_ratio: "1:1", image_size: "1K" },
    // Nothing of this is kept at Google for later retrieval.
    store: false,
  }, { timeout_ms: PICTURE_SECONDS * 1000 });
  recordUsage({
    service: "Google",
    model,
    input: interaction.usage?.total_input_tokens ?? 0,
    output: interaction.usage?.total_output_tokens ?? 0,
  });
  const image = interaction.output_image;
  if (!image?.data) throw new HttpError(502, "Das Bild konnte gerade nicht gezeichnet werden.");
  return Buffer.from(image.data, "base64");
}

/**
 * Draws a picture for a dream, stores it and notes its link in the sheet.
 * Calling it again draws another version and removes the old file.
 */
export async function drawPicture(dream: Dream, origin: string): Promise<Dream> {
  if (!dream.summary) throw new HttpError(409, "Zu diesem Traum gibt es noch keinen Eintrag.");
  const description = dream.imagePrompt || (await describeScene(dream));
  if (!description) throw new HttpError(502, "Das Bild konnte gerade nicht gezeichnet werden.");

  const drawn = await generate(description);
  const webp = await sharp(drawn).webp({ quality: 80 }).toBuffer();
  const version = Date.now().toString(36);
  await writeFileBytes(fileName(dream.id, version), new Uint8Array(webp).buffer, "image/webp");

  const updated = await updateDream(dream.id, {
    imagePrompt: description,
    // The picture is private: the link leads through this app's sign-in.
    imageUrl: `${origin}/api/image?id=${dream.id}&v=${version}`,
  });
  if (!updated) throw new HttpError(404, "Dieser Traum wurde nicht gefunden.");

  const before = storedVersion(dream);
  if (before) await removeFile(fileName(dream.id, before)).catch(() => undefined);
  return updated;
}

/** Removes the stored picture a dream's link points at, if there is one. */
export async function removePicture(dream: Dream): Promise<void> {
  if (!dream.imageUrl) return;
  let params: URLSearchParams;
  try {
    params = new URL(dream.imageUrl, "https://app.invalid").searchParams;
  } catch {
    // A link written by hand that is no address: there is nothing to remove.
    return;
  }
  const id = params.get("id");
  const version = params.get("v");
  // The link stands in a sheet that can be edited by hand: only what looks like
  // one of our own pictures is removed.
  if (id && version && PICTURE_ID.test(id) && PICTURE_VERSION.test(version)) {
    await removeFile(fileName(id, version));
  }
}

export function readPicture(id: string, version: string): Promise<StoredFile | null> {
  return readFileBytes(fileName(id, version));
}
