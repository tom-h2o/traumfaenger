"use client";

import { useEffect, useState } from "react";
import { darkAt, useDarkHours } from "@/lib/client/clock";
import { Sky, type SkyMode } from "./Sky";

export function skyAt(hour: number): SkyMode {
  if (darkAt(hour)) return "nacht";
  if (hour < 11) return "morgen";
  if (hour < 18) return "standard";
  return "abend";
}

/** The sky of the start page follows the clock of the device. */
export function TimedSky() {
  const [mode, setMode] = useState<SkyMode>("standard");
  useEffect(() => {
    // The hour is only known on the device, so it is applied after loading,
    // and again whenever the page is looked at: it may stay open overnight.
    const look = () => {
      if (document.visibilityState === "visible") setMode(skyAt(new Date().getHours()));
    };
    look();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pageshow", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pageshow", look);
    };
  }, []);
  return <Sky mode={mode} />;
}

/** The morning's sky, which stays the night's for whoever tells a dream before it gets light. */
export function MorningSky() {
  return <Sky mode={useDarkHours() ? "nacht" : "morgen"} />;
}
