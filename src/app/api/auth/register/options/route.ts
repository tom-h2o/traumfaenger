import { api, json, readBody } from "@/lib/server/api";
import { registrationOptions } from "@/lib/server/passkeys";
import { hasSession, rememberChallenge } from "@/lib/server/session";

export const POST = api(
  async ({ request, origin }) => {
    const { code } = await readBody<{ code?: string }>(request);
    const { options, grant } = await registrationOptions(origin, {
      code: typeof code === "string" ? code : undefined,
      hasSession: await hasSession(),
    });
    await rememberChallenge(options.challenge, grant);
    return json(options);
  },
  { auth: false },
);
