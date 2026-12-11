"use client";

import { useEffect, useState } from "react";
import { Sky, type SkyMode } from "./Sky";

export function skyAt(hour: number): SkyMode {
  if (hour < 4) return "nacht";
  if (hour < 11) return "morgen";
  if (hour < 18) return "standard";
  return "abend";
}

/** The sky of the start page follows the clock of the device. */
export function TimedSky() {
  const [mode, setMode] = useState<SkyMode>("standard");
  // The hour is only known on the device, so it is applied after loading.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMode(skyAt(new Date().getHours())), []);
  return <Sky mode={mode} />;
}
