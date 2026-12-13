"use client";

import { useEffect, useRef, type RefObject } from "react";

/** How far a surface has to be pulled before letting go closes it, in pixels. */
const FAR_PX = 110;
/** A quick flick closes from less far. */
const FLICK_PX = 36;
const FLICK_PX_PER_MS = 0.55;

/** Things that take a downward drag for themselves. */
const OWN_GESTURE = "input[type=range], textarea, select, [data-no-pull]";

/**
 * Lets a surface be pulled down with one finger and closed by letting go.
 * Only a drag that starts at the very top and goes down counts, so reading
 * and scrolling stay what they are. The surface follows the finger; let go
 * early and it settles back.
 */
export function usePullDown(
  surface: RefObject<HTMLElement | null>,
  close: () => void,
  { atTop = () => window.scrollY <= 0, within }: { atTop?: () => boolean; within?: RefObject<HTMLElement | null> } = {},
) {
  // The newest of both, without starting the listeners afresh on every render.
  const latest = useRef({ close, atTop });
  useEffect(() => {
    latest.current = { close, atTop };
  });

  useEffect(() => {
    const node = surface.current;
    if (!node) return;
    const area: HTMLElement | Document = within?.current ?? document;
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let offset = 0;
    let speed = 0;
    let last = { y: 0, time: 0 };

    const settle = () => {
      node.style.transition = "transform 0.3s cubic-bezier(0.22, 0.61, 0.36, 1)";
      node.style.transform = "";
    };

    const onStart = (event: TouchEvent) => {
      start = null;
      pulling = false;
      if (event.touches.length !== 1 || !latest.current.atTop()) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(OWN_GESTURE)) return;
      // An overlay on top of the surface, such as a large picture, has its own gestures.
      if (!within && document.querySelector("dialog[open]")) return;
      const touch = event.touches[0];
      start = { x: touch.clientX, y: touch.clientY };
      last = { y: touch.clientY, time: event.timeStamp };
      speed = 0;
    };

    const onMove = (event: TouchEvent) => {
      if (!start) return;
      if (event.touches.length !== 1) {
        // A second finger: somebody is zooming.
        start = null;
        if (pulling) settle();
        pulling = false;
        return;
      }
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (!pulling) {
        if (Math.abs(dx) + Math.abs(dy) < 3) return;
        if (dy <= 0 || Math.abs(dx) > dy || !latest.current.atTop()) {
          start = null;
          return;
        }
        pulling = true;
        node.style.transition = "none";
      }
      if (event.cancelable) event.preventDefault();
      offset = Math.max(0, dy);
      node.style.transform = `translateY(${offset}px)`;
      const elapsed = event.timeStamp - last.time;
      if (elapsed > 0) speed = (touch.clientY - last.y) / elapsed;
      last = { y: touch.clientY, time: event.timeStamp };
    };

    const onEnd = () => {
      if (!start || !pulling) {
        start = null;
        return;
      }
      start = null;
      pulling = false;
      if (offset > FAR_PX || (offset > FLICK_PX && speed > FLICK_PX_PER_MS)) latest.current.close();
      else settle();
    };

    const onCancel = () => {
      if (pulling) settle();
      start = null;
      pulling = false;
    };

    // Not passive: while the surface is being pulled, the page must not scroll with it.
    area.addEventListener("touchstart", onStart as EventListener, { passive: true });
    area.addEventListener("touchmove", onMove as EventListener, { passive: false });
    area.addEventListener("touchend", onEnd);
    area.addEventListener("touchcancel", onCancel);
    return () => {
      area.removeEventListener("touchstart", onStart as EventListener);
      area.removeEventListener("touchmove", onMove as EventListener);
      area.removeEventListener("touchend", onEnd);
      area.removeEventListener("touchcancel", onCancel);
    };
  }, [surface, within]);
}
