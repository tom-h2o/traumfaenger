import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { api, HttpError, json, readBody } from "@/lib/server/api";
import { finishRegistration } from "@/lib/server/passkeys";
import { startSession, takeChallenge } from "@/lib/server/session";

export const POST = api(
  async ({ request, origin }) => {
    const response = await readBody<RegistrationResponseJSON>(request);
    const pending = await takeChallenge();
    if (!pending || pending.grant === "login") {
      throw new HttpError(400, "Die Registrierung ist abgelaufen. Bitte erneut starten.");
    }
    const { recoveryCode } = await finishRegistration(origin, {
      response,
      challenge: pending.challenge,
      grant: pending.grant,
    });
    await startSession();
    return json({ recoveryCode });
  },
  { auth: false },
);
