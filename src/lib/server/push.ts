import "server-only";
import { generateVAPIDKeys, sendNotification, WebPushError, type PushSubscription } from "web-push";
import { berlinClock, due, pickText, planDay, REMINDERS, type DayPlan } from "@/lib/reality";
import { changeJson, readJson } from "./store";

/**
 * Notifications to the owner's devices. The keys that sign them are made
 * here on first use and kept in the private store, so no secret has to be
 * set up or handed around.
 */

const KEYS = "push/keys.json";
const DEVICES = "push/devices.json";
const PLAN = "push/plan.json";

type Keys = { publicKey: string; privateKey: string };
export type Device = PushSubscription & { added: string };

export async function publicKey(): Promise<string> {
  return (await keys()).publicKey;
}

async function keys(): Promise<Keys> {
  // Made once: should two first calls race, the one stored first counts for both.
  const stored = await changeJson<Keys>(KEYS, (current) => (current ? undefined : generateVAPIDKeys()));
  if (!stored) throw new Error("Schlüssel für Mitteilungen fehlen.");
  return stored;
}

const devices = async () => (await readJson<Device[]>(DEVICES)) ?? [];

export async function addDevice(subscription: PushSubscription): Promise<void> {
  await changeJson<Device[]>(DEVICES, (all) => [
    ...(all ?? []).filter((device) => device.endpoint !== subscription.endpoint),
    { ...subscription, added: new Date().toISOString() },
  ]);
}

export async function removeDevice(endpoint: string): Promise<void> {
  await changeJson<Device[]>(DEVICES, (all) => {
    const rest = (all ?? []).filter((device) => device.endpoint !== endpoint);
    return rest.length === (all ?? []).length ? undefined : rest;
  });
}

/** Whom the push services ask to contact about the notifications: the app itself. */
const contact = () =>
  process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://localhost";

/**
 * Sends a notification to the devices, or to one of them. A device its push
 * service no longer knows (the app was removed, or allowed no notifications
 * any more) is forgotten. Returns how many received it.
 */
export async function notify(message: { title: string; body: string }, only?: string): Promise<number> {
  const { publicKey, privateKey } = await keys();
  const targets = (await devices()).filter((device) => !only || device.endpoint === only);
  let reached = 0;
  for (const device of targets) {
    try {
      await sendNotification(device, JSON.stringify(message), {
        vapidDetails: { subject: contact(), publicKey, privateKey },
        // A reality check is worth nothing hours later.
        TTL: 30 * 60,
        urgency: "normal",
      });
      reached += 1;
    } catch (error) {
      if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
        await removeDevice(device.endpoint);
      } else {
        console.error("Benachrichtigung konnte nicht gesendet werden", error);
      }
    }
  }
  return reached;
}

/**
 * Runs every quarter of an hour during the day. Plans the day's checks on its
 * first run and sends one when its time has come. What is due is marked done
 * before sending, so a run delivered twice, even at the same moment, does not
 * send twice.
 */
export async function realityCheckTick(now = new Date()): Promise<"sent" | "waiting" | "nobody"> {
  if ((await devices()).length === 0) return "nobody";
  const { date, minutes } = berlinClock(now);
  // Decided and marked done in one step: of two runs at the same moment, only
  // the one whose change is stored sends.
  let text = -1;
  await changeJson<DayPlan>(PLAN, (stored) => {
    const plan: DayPlan =
      stored?.date === date ? stored : { date, times: planDay(), done: [], last: stored?.last ?? -1 };
    const { send, done } = due(plan, minutes);
    text = send ? pickText(plan.last) : -1;
    if (plan === stored && done.length === plan.done.length) return undefined;
    return { ...plan, done, last: send ? text : plan.last };
  });
  if (text < 0) return "waiting";
  await notify({ title: "Realitätscheck", body: REMINDERS[text] });
  return "sent";
}
