"use client";

import { useEffect } from "react";
import { keepFresh } from "@/lib/client/pforte";

/**
 * Renews the access while the app is open, ahead of the calls that cannot do
 * it themselves: pictures, and what is sent while a page is being left.
 */
export function KeepSignedIn() {
  useEffect(() => keepFresh(), []);
  return null;
}
