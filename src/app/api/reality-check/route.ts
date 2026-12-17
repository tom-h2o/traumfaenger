import { handleSchedule } from "@vercel/schedules";
import { realityCheckTick } from "@/lib/server/push";

/**
 * Called by Vercel's scheduler only (see vercel.json): this function has no
 * public address. Every quarter of an hour from 9 to 21 o'clock in Berlin.
 */
export const POST = handleSchedule(async (metadata) => {
  // After an outage every missed run is delivered; only the present counts.
  if (Date.now() - metadata.scheduledAt.getTime() > 20 * 60 * 1000) return;
  const result = await realityCheckTick();
  console.log(`Realitätscheck ${metadata.executionId}: ${result}`);
});
