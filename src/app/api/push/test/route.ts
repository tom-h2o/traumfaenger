import { z } from "zod";
import { api, HttpError, json } from "@/lib/server/api";
import { notify } from "@/lib/server/push";
import { parseBody } from "@/lib/server/validate";

const Body = z.object({ endpoint: z.url().max(2000) });

/** Sends one reality check to this device right away, to see that it arrives. */
export const POST = api(async ({ request }) => {
  const { endpoint } = await parseBody(request, Body);
  const reached = await notify({ title: "Realitätscheck", body: "So sieht ein Realitätscheck aus. Träumst du gerade?" }, endpoint);
  if (reached === 0) throw new HttpError(502, "Die Probe kam nicht an.");
  return json({ ok: true });
});
