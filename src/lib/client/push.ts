import { deleteJson, getJson, postJson } from "./api";

/**
 * Notifications on this device. On an iPhone they only work for the app on
 * the Home Screen, and only once the person has allowed them with a tap.
 */

export type PushState = "unsupported" | "denied" | "off" | "on";

function supported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/**
 * The service worker once it runs. Right after the app opens it may still be
 * starting up, so this waits a little for it before giving up.
 */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!supported()) return null;
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000));
  return Promise.race([navigator.serviceWorker.ready, late]);
}

/**
 * Whether this device gets reality checks. When it does, the server is told
 * once more, so a device it had lost (or never heard of) is signed up again.
 */
export async function pushState(): Promise<PushState> {
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const worker = await registration();
  if (!worker) return "unsupported";
  const subscription = await worker.pushManager.getSubscription();
  if (!subscription) return "off";
  if (Notification.permission !== "granted") return "off";
  postJson("/api/push", subscription.toJSON()).catch(() => {});
  return "on";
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
  if (!supported()) return "unsupported";
  // First thing, while the tap still counts: the iPhone only asks during one.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const worker = await registration();
  if (!worker) return "unsupported";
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
