import { z } from "zod";
import { api, HttpError, json } from "@/lib/server/api";
import { findDream } from "@/lib/server/journal";
import { drawPicture, readPicture } from "@/lib/server/pictures";
import { parseBody } from "@/lib/server/validate";

export const maxDuration = 180;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A dream's picture. Only the signed-in owner gets it. */
export const GET = api(async ({ request }) => {
  const params = new URL(request.url).searchParams;
  const id = params.get("id") ?? "";
  const version = params.get("v") ?? "";
  if (!UUID.test(id) || !/^[a-z0-9]{1,16}$/.test(version)) throw new HttpError(400, "Ungültige Anfrage.");
  const picture = await readPicture(id, version);
  if (!picture) throw new HttpError(404, "Dieses Bild gibt es nicht mehr.");
  return new Response(picture.data, {
    headers: {
      "Content-Type": picture.type,
      // Every version has its own address, so it can be kept on the device.
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
});

const Body = z.object({ id: z.uuid() });

/** Draws a picture for a dream, or another version if it already has one. */
export const POST = api(async ({ request, origin }) => {
  const { id } = await parseBody(request, Body);
  const dream = await findDream(id);
  if (!dream) throw new HttpError(404, "Dieser Traum wurde nicht gefunden.");
  return json({ dream: await drawPicture(dream, origin) });
});
