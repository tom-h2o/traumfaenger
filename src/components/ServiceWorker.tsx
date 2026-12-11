"use client";

import { useEffect } from "react";

/** Registers the service worker that lets the app open without a connection. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Without it the app still works, just not offline.
    });
  }, []);
  return null;
}
