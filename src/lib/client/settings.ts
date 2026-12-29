import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { getJson, postJson } from "./api";
import { ownFetch } from "./pforte";

const KEY = "tf-einstellungen";

/**
 * The settings as last seen on this device. They decide at once whether the
 * app speaks, without waiting for the server or needing a connection.
 */
export function cachedSettings(): Settings {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) return { ...DEFAULT_SETTINGS, ...(JSON.parse(stored) as Settings) };
  } catch {
    // Unreadable storage is the same as none.
  }
  return DEFAULT_SETTINGS;
}

function remember(settings: Settings): Settings {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Without storage the settings are simply fetched each time.
  }
  return settings;
}

/** The settings from the sheet. */
export async function fetchSettings(): Promise<Settings> {
  return remember((await getJson<{ settings: Settings }>("/api/settings")).settings);
}

/** The settings from the sheet, or the last known ones without a connection. */
export const currentSettings = (): Promise<Settings> => fetchSettings().catch(() => cachedSettings());

export async function storeSettings(settings: Settings): Promise<Settings> {
  remember(settings);
  return remember((await postJson<{ settings: Settings }>("/api/settings", settings)).settings);
}

/**
 * Stores the settings while the page is being left. The device has them at
 * once; the request to the server is one the browser finishes on its own.
 */
export function storeSettingsOnLeaving(settings: Settings): void {
  remember(settings);
  void ownFetch("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
    credentials: "same-origin",
    keepalive: true,
  }).catch(() => undefined);
}
