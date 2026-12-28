// Service worker. Its job is narrow: let the app open without a connection, so
// a dream can be recorded when the Wi-Fi hangs at night. It caches the page
// shells and their scripts, and never touches /api/, where the private data is.
//
// VERSION is filled in by scripts/make-sw.mjs at build time, so each deployment
// refreshes the shells.
const VERSION = "__VERSION__";
const SHELL = `tf-shell-${VERSION}`;
const ASSETS = "tf-assets";
const PAGES = [
  "/",
  "/morgen",
  "/tippen",
  "/abend",
  "/nacht",
  "/fluestern",
  "/woche",
  "/traeume",
  "/traum",
  "/logbuch",
  "/verlauf",
  "/bilder",
  "/einstellungen",
  "/anleitung",
  "/admin",
  "/anmelden",
  "/test",
];
const EXTRAS = ["/manifest.webmanifest", "/apple-touch-icon.png", "/icon-192.png"];
const ASSET_LIST = "/__asset-list";

const isAsset = (url) =>
  url.pathname.startsWith("/_next/static/") ||
  url.pathname.startsWith("/splash/") ||
  /\.(png|svg|ico|webmanifest)$/.test(url.pathname);

function referencedAssets(text) {
  return [...new Set(text.match(/\/_next\/static\/[A-Za-z0-9_\-./%~@[\]()]+/g) ?? [])];
}

async function cacheShells() {
  const shell = await caches.open(SHELL);
  const assets = await caches.open(ASSETS);
  const wanted = new Set(EXTRAS);

  for (const page of PAGES) {
    const response = await fetch(page, { cache: "reload" });
    if (!response.ok) throw new Error(`${page}: ${response.status}`);
    referencedAssets(await response.clone().text()).forEach((asset) => wanted.add(asset));
    await shell.put(page, response);
  }

  const fetchAsset = async (asset) => {
    const cached = await assets.match(asset);
    if (cached) return cached;
    const response = await fetch(asset);
    if (response.ok) await assets.put(asset, response.clone());
    return response;
  };

  // Stylesheets point at further files (fonts); fetch those too.
  for (const asset of [...wanted]) {
    const response = await fetchAsset(asset);
    if (response.ok && asset.endsWith(".css")) {
      referencedAssets(await response.text()).forEach((nested) => wanted.add(nested));
    }
  }
  await Promise.all([...wanted].map(fetchAsset));
  await shell.put(ASSET_LIST, new Response(JSON.stringify([...wanted])));
}

async function dropOldCaches() {
  for (const name of await caches.keys()) {
    if (name.startsWith("tf-shell-") && name !== SHELL) await caches.delete(name);
  }
  // Scripts of earlier deployments are no longer referenced by any shell.
  const list = await (await caches.open(SHELL)).match(ASSET_LIST);
  if (!list) return;
  const wanted = new Set(await list.json());
  const assets = await caches.open(ASSETS);
  for (const request of await assets.keys()) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/_next/static/") && !wanted.has(url.pathname)) {
      await assets.delete(request);
    }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheShells().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(dropOldCaches().then(() => self.clients.claim()));
});

async function fromCacheThenNetwork(cacheName, key, request) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(key);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(key, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    // The shells hold no data, so the cached copy is always safe to show and
    // makes the app open at once. Unknown pages go to the network.
    if (PAGES.includes(url.pathname)) {
      event.respondWith(fromCacheThenNetwork(SHELL, url.pathname, request));
    }
    return;
  }

  if (isAsset(url)) {
    event.respondWith(fromCacheThenNetwork(ASSETS, url.pathname, request));
  }
});

// --- Notifications ------------------------------------------------------------

self.addEventListener("push", (event) => {
  let message = { title: "Traumfänger", body: "" };
  try {
    message = { ...message, ...event.data.json() };
  } catch {
    // A message without readable content still says something.
  }
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      // A newer check replaces one still showing.
      tag: "realitaetscheck",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      const app = open.find((client) => new URL(client.url).origin === self.location.origin);
      return app ? app.focus() : self.clients.openWindow("/");
    }),
  );
});
