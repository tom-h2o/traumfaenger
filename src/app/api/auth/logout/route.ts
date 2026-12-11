import { api, json } from "@/lib/server/api";
import { endSession } from "@/lib/server/session";

export const POST = api(
  async () => {
    await endSession();
    return json({ ok: true });
  },
  { auth: false },
);
