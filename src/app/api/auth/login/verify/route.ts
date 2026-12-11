import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { api, HttpError, json, readBody } from "@/lib/server/api";
import { finishLogin } from "@/lib/server/passkeys";
import { startSession, takeChallenge } from "@/lib/server/session";

export const POST = api(
  async ({ request, origin }) => {
    const response = await readBody<AuthenticationResponseJSON>(request);
    const pending = await takeChallenge();
    if (!pending || pending.grant !== "login") {
      throw new HttpError(400, "Die Anmeldung ist abgelaufen. Bitte erneut starten.");
    }
    await finishLogin(origin, { response, challenge: pending.challenge });
    await startSession();
    return json({ ok: true });
  },
  { auth: false },
);
