import { api, json } from "@/lib/server/api";
import { loginOptions } from "@/lib/server/passkeys";
import { rememberChallenge } from "@/lib/server/session";

export const POST = api(
  async ({ origin }) => {
    const options = await loginOptions(origin);
    await rememberChallenge(options.challenge, "login");
    return json(options);
  },
  { auth: false },
);
