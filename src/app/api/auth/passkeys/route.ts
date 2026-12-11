import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { listPasskeys, removePasskey } from "@/lib/server/passkeys";
import { parseBody } from "@/lib/server/validate";

export const GET = api(async () => json({ passkeys: await listPasskeys() }));

const Body = z.object({ remove: z.string().min(1).max(2000) });

export const POST = api(async ({ request }) => {
  const { remove } = await parseBody(request, Body);
  await removePasskey(remove);
  return json({ passkeys: await listPasskeys() });
});
