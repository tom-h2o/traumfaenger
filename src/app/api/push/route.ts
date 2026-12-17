import { z } from "zod";
import { api, HttpError, json } from "@/lib/server/api";
import { addDevice, publicKey, removeDevice } from "@/lib/server/push";
import { parseBody } from "@/lib/server/validate";

/** The key a device needs to sign up for notifications. */
export const GET = api(async () => json({ publicKey: await publicKey() }));

const Subscription = z.object({
  endpoint: z.url().startsWith("https://").max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

/** Signs this device up for reality checks. */
export const POST = api(async ({ request }) => {
  await addDevice(await parseBody(request, Subscription));
  return json({ ok: true });
});

/** Signs a device off again. */
export const DELETE = api(async ({ request }) => {
  const endpoint = new URL(request.url).searchParams.get("endpoint");
  if (!endpoint) throw new HttpError(400, "Ungültige Anfrage.");
  await removeDevice(endpoint);
  return json({ ok: true });
});
