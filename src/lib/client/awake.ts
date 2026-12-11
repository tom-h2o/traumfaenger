import { useEffect, useMemo, useRef } from "react";
import { keepAwake } from "./recorder";

/**
 * Keeps the screen on while a mode runs. The browser drops the lock whenever
 * the app goes to the background, so it is taken again on return. Turning it
 * off lets the phone lock itself, which is how every night mode ends.
 */
export function useAwake(): { on: () => void; off: () => void } {
  const wanted = useRef(false);
  const release = useRef<(() => void) | null>(null);

  const control = useMemo(() => {
    const acquire = async () => {
      release.current?.();
      release.current = null;
      const lock = await keepAwake();
      if (wanted.current) release.current = lock;
      else lock();
    };
    return {
      acquire,
      on: () => {
        wanted.current = true;
        void acquire();
      },
      off: () => {
        wanted.current = false;
        release.current?.();
        release.current = null;
      },
    };
  }, []);

  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible" && wanted.current) void control.acquire();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      control.off();
    };
  }, [control]);

  return control;
}
