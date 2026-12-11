import { z } from "zod";
import { api, json } from "@/lib/server/api";
import { loadSettings, saveSettings } from "@/lib/server/settings";
import { parseBody } from "@/lib/server/validate";
import { clampSpeed, SPEED_MAX, SPEED_MIN } from "@/lib/settings";

export const GET = api(async () => json({ settings: await loadSettings() }));

const perMode = <T extends z.ZodType>(value: T) => z.object({ morgen: value, abend: value, nacht: value });

const Body = z.object({
  voiceId: z.string().max(100),
  voiceName: z.string().max(100),
  speech: perMode(z.boolean()),
  speed: perMode(z.number().min(SPEED_MIN).max(SPEED_MAX)),
  briefing: z.boolean(),
  exercise: z.enum(["MILD", "SSILD"]),
  images: z.boolean(),
});

export const POST = api(async ({ request }) => {
  const body = await parseBody(request, Body);
  const speed = {
    morgen: clampSpeed(body.speed.morgen),
    abend: clampSpeed(body.speed.abend),
    nacht: clampSpeed(body.speed.nacht),
  };
  return json({ settings: await saveSettings({ ...body, speed }) });
});
