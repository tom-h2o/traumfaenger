"use client";

import { useEffect, useState } from "react";

/** Until this hour the app stays in its dark night look: whoever wakes before it wants to sleep on. */
export const BRIGHT_FROM = 6;

export const darkAt = (hour: number) => hour < BRIGHT_FROM;

/** Whether it is still dark by the device's clock; only known after loading. */
export function useDarkHours(): boolean {
  const [dark, setDark] = useState(false);
  // The hour is only known on the device, so it is applied after loading.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setDark(darkAt(new Date().getHours())), []);
  return dark;
}
