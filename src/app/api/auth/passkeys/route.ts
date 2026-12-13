import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { listPasskeys, removePasskey } from "@/lib/server/passkeys";
import { sessionPasskey } from "@/lib/server/session";
import { parseBody } from "@/lib/server/validate";

export const GET = api(async () => json({ passkeys: await listPasskeys(await sessionPasskey()) }));

const Body = z.object({ remove: z.string().min(1).max(2000) });

export const POST = api(async ({ request }) => {
  const { remove } = await parseBody(request, Body);
  const current = await sessionPasskey();
  await removePasskey(remove);
  return json({ passkeys: await listPasskeys(current) });
});
