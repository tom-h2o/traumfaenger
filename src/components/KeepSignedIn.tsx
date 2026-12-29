"use client";

import { useEffect } from "react";
import { keepFresh } from "@/lib/client/pforte";

/**
 * Looks at the access whenever the app is opened again and every few minutes,
 * and renews it if it has run out. That mostly spares the calls that cannot
 * renew it themselves: pictures, and what is sent while a page is being left.
 */
export function KeepSignedIn() {
  useEffect(() => keepFresh(), []);
  return null;
}
