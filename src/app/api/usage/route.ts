import { api, json } from "@/lib/server/api";
import { speechQuota } from "@/lib/server/speech";
import { monthlyUsage } from "@/lib/server/usage";

/** What the app consumed in the current month, and the speech allowance if readable. */
export const GET = api(async () => {
  const month = new Date().toISOString().slice(0, 7);
  const [lines, quota] = await Promise.all([monthlyUsage(month), speechQuota()]);
  return json({ month, lines, quota });
});
