import { api, json } from "@/lib/server/api";
import { authStatus } from "@/lib/server/passkeys";
import { hasSession } from "@/lib/server/session";

export const GET = api(
  async () => {
    const authenticated = await hasSession({ refresh: true });
    // Only look the passkey up when it matters: a signed-in visit skips the read.
    const registered = authenticated || (await authStatus()).registered;
    return json({ authenticated, registered });
  },
  { auth: false },
);
