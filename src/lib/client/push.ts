import { deleteJson, getJson, postJson } from "./api";

/**
 * Notifications on this device. On an iPhone they only work for the app on
 * the Home Screen, and only once the person has allowed them with a tap.
 */

export type PushState = "unsupported" | "denied" | "off" | "on";

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}

export async function pushState(): Promise<PushState> {
  const worker = await registration();
  if (!worker) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return (await worker.pushManager.getSubscription()) ? "on" : "off";
}

/** The key as the push manager wants it. */
function bytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Asks for permission and signs this device up. Must be called from a tap. */
export async function turnOn(): Promise<PushState> {
  const worker = await registration();
  if (!worker) return "unsupported";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const { publicKey } = await getJson<{ publicKey: string }>("/api/push");
  const existing = await worker.pushManager.getSubscription();
  const subscription =
    existing ?? (await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) }));
  await postJson("/api/push", subscription.toJSON());
  return "on";
}

export async function turnOff(): Promise<PushState> {
  const subscription = await (await registration())?.pushManager.getSubscription();
  if (subscription) {
    await deleteJson(`/api/push?endpoint=${encodeURIComponent(subscription.endpoint)}`);
    await subscription.unsubscribe();
  }
  return "off";
}

/** Sends one reality check to this device now. */
export async function sendTest(): Promise<void> {
  const subscription = await (await registration())?.pushManager.getSubscription();
  if (!subscription) throw new Error("Nicht angemeldet.");
  await postJson("/api/push/test", { endpoint: subscription.endpoint });
}
