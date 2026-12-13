"use client";

import { useEffect, useRef, type RefObject } from "react";

/** How far the finger has to go before letting go turns the page, in pixels. */
const FAR_PX = 80;
/** A quick flick turns from less far. */
const FLICK_PX = 30;
const FLICK_PX_PER_MS = 0.5;
/** A swipe from the very edge belongs to the system: it goes back. */
const EDGE_PX = 28;
const OUT_MS = 150;
const IN_MS = 240;

/** Things that take a sideways drag for themselves. */
const OWN_GESTURE = "input, textarea, select, [data-no-swipe]";

function scrollsSideways(from: Element, upTo: Element): boolean {
  for (let node: Element | null = from; node && node !== upTo; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

/**
 * Lets what is in `content` be swiped sideways to the next or the previous
 * one, like pages. `step` is 1 for the next (the finger goes left) and -1 for
 * the one before. The content follows the finger; where there is nothing to
 * turn to, it gives a little and settles back. The arrow keys do the same.
 */
export function useSwipeSideways(
  content: RefObject<HTMLElement | null>,
  can: (step: 1 | -1) => boolean,
  turn: (step: 1 | -1) => void,
) {
  // The newest of both, without starting the listeners afresh on every render.
  const latest = useRef({ can, turn });
  useEffect(() => {
    latest.current = { can, turn };
  });

  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    let swiping = false;
    let offset = 0;
    let speed = 0;
    let last = { x: 0, time: 0 };
    let turning = false;

    const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const settle = () => {
      const node = content.current;
      if (!node) return;
      node.style.transition = "transform 0.3s cubic-bezier(0.22, 0.61, 0.36, 1), opacity 0.3s";
      node.style.transform = "";
      node.style.opacity = "";
    };

    /** The old one leaves to the side it was pushed to; the new one comes in from the other. */
    const go = (step: 1 | -1) => {
      const node = content.current;
      if (turning || !latest.current.can(step)) return settle();
      if (!node || calm()) return latest.current.turn(step);
      turning = true;
      node.style.transition = `transform ${OUT_MS}ms ease-in, opacity ${OUT_MS}ms ease-in`;
      node.style.transform = `translateX(${-step * 60}%)`;
      node.style.opacity = "0";
      window.setTimeout(() => {
        latest.current.turn(step);
        node.style.transition = "none";
        node.style.transform = `translateX(${step * 18}%)`;
        // Two frames: the new content has to be on the page before it moves in.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            node.style.transition = `transform ${IN_MS}ms cubic-bezier(0.22, 0.61, 0.36, 1), opacity ${IN_MS}ms`;
            node.style.transform = "";
            node.style.opacity = "";
            turning = false;
          }),
        );
      }, OUT_MS);
    };

    const onStart = (event: TouchEvent) => {
      start = null;
      swiping = false;
      const node = content.current;
      if (!node || turning || event.touches.length !== 1 || document.querySelector("dialog[open]")) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !node.contains(target) || target.closest(OWN_GESTURE) || scrollsSideways(target, node)) return;
      const touch = event.touches[0];
      if (touch.clientX < EDGE_PX || touch.clientX > window.innerWidth - EDGE_PX) return;
      start = { x: touch.clientX, y: touch.clientY };
      last = { x: touch.clientX, time: event.timeStamp };
      speed = 0;
    };

    const onMove = (event: TouchEvent) => {
      const node = content.current;
      if (!start || !node) return;
      if (event.touches.length !== 1) {
        start = null;
        if (swiping) settle();
        swiping = false;
        return;
      }
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (!swiping) {
        if (Math.abs(dx) + Math.abs(dy) < 8) return;
        // Anything that is not clearly sideways is reading and scrolling.
        if (Math.abs(dx) < Math.abs(dy) * 1.5) {
          start = null;
          return;
        }
        swiping = true;
        node.style.transition = "none";
      }
      if (event.cancelable) event.preventDefault();
      // Nothing there: the content gives a little and no more.
      offset = latest.current.can(dx < 0 ? 1 : -1) ? dx : dx * 0.2;
      node.style.transform = `translateX(${offset}px)`;
      const elapsed = event.timeStamp - last.time;
      if (elapsed > 0) speed = (touch.clientX - last.x) / elapsed;
      last = { x: touch.clientX, time: event.timeStamp };
    };

    const onEnd = () => {
      if (!start || !swiping) {
        start = null;
        return;
      }
      start = null;
      swiping = false;
      const far = Math.abs(offset) > FAR_PX || (Math.abs(offset) > FLICK_PX && Math.abs(speed) > FLICK_PX_PER_MS);
      if (far) go(offset < 0 ? 1 : -1);
      else settle();
    };

    const onCancel = () => {
      if (swiping) settle();
      start = null;
      swiping = false;
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (document.querySelector("dialog[open]")) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(OWN_GESTURE)) return;
      go(event.key === "ArrowRight" ? 1 : -1);
    };

    // Not passive: while the content is being swiped, the page must not scroll with it.
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onCancel);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onCancel);
      window.removeEventListener("keydown", onKey);
    };
  }, [content]);
}
