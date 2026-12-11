import { api } from "@/lib/server/api";
import { listDreams, listNights, listWeeks } from "@/lib/server/journal";
import { loadSettings } from "@/lib/server/settings";

/** Everything the diary holds, as one file to keep as a backup. */
export const GET = api(async () => {
  const [dreams, nights, weeks, settings] = await Promise.all([
    listDreams(),
    listNights(),
    listWeeks(),
    loadSettings(),
  ]);
  const day = new Date().toISOString().slice(0, 10);
  const body = JSON.stringify(
    { exportiert: new Date().toISOString(), traeume: dreams, naechte: nights, wochen: weeks, einstellungen: settings },
    null,
    2,
  );
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="traumfaenger-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
});
