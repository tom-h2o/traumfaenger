"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useHomeAfterAway } from "@/lib/client/away";
import { goBackTo, openedFrom } from "@/lib/client/back";
import { usePullDown } from "@/lib/client/pull";

/** How long the surface takes to slide away before the next page opens, in milliseconds. */
const SLIDE_MS = 240;

/**
 * A view that lies on top of the start screen: it rises from the bottom, has
 * a grabber, and closes by being pulled down from the top or with the one
 * button pinned at the bottom. Closing leads one level up: to the start
 * screen, or to `parent` when the view was opened from another view. It goes
 * back there, so that the closed view is not a step in the history. A view
 * that is reached from several places names them in `from` and then closes
 * to the one it was opened from.
 */
export function Sheet({
  parent = "/",
  parentName,
  from,
  className = "",
  theme,
  children,
}: {
  /** Where closing leads. */
  parent?: string;
  /** Named when closing leads to another view and not to the start screen. */
  parentName?: string;
  /** Other views this one is opened from, each with its name: closing leads back to that one. */
  from?: Record<string, string>;
  className?: string;
  theme?: string;
  children: ReactNode;
}) {
  const surface = useRef<HTMLElement>(null);
  const exit = useRef<HTMLAnchorElement>(null);
  const closing = useRef(false);
  const [via, setVia] = useState<{ path: string; name: string } | null>(null);
  const to = via?.path ?? parent;
  const toName = via ? via.name : parentName;

  useEffect(() => {
    const path = from && Object.keys(from).find(openedFrom);
    // Where the view was opened from is only known in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (from && path) setVia({ path, name: from[path] });
  }, [from]);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const node = surface.current;
    if (node && !calm) {
      node.style.transition = `transform ${SLIDE_MS}ms cubic-bezier(0.4, 0, 0.9, 0.6)`;
      node.style.transform = "translateY(100dvh)";
      if (exit.current) exit.current.style.opacity = "0";
    }
    window.setTimeout(() => goBackTo(to), calm ? 0 : SLIDE_MS - 30);
  }, [to]);

  usePullDown(surface, close);
  useHomeAfterAway();

  useEffect(() => {
    // Coming back to a page the browser kept as it was left: put the surface back.
    const restore = () => {
      closing.current = false;
      if (surface.current) {
        surface.current.style.transition = "none";
        surface.current.style.transform = "";
      }
      if (exit.current) exit.current.style.opacity = "";
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select")) return;
      close();
    };
    // Jumping within the view is not a step in the history either.
    const onJump = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
      const id = link?.getAttribute("href")?.slice(1);
      const goal = id ? document.getElementById(id) : null;
      if (!goal || event.defaultPrevented) return;
      event.preventDefault();
      goal.scrollIntoView();
      window.history.replaceState(window.history.state, "", `#${id}`);
    };
    const node = surface.current;
    window.addEventListener("pageshow", restore);
    window.addEventListener("keydown", onKey);
    node?.addEventListener("click", onJump);
    return () => {
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("keydown", onKey);
      node?.removeEventListener("click", onJump);
    };
  }, [close]);

  return (
    <>
      <main ref={surface} className={`page sheet ${className}`} data-theme={theme}>
        {children}
      </main>
      <a
        ref={exit}
        href={to}
        className="exit"
        data-theme={theme}
        onClick={(event) => {
          // Opening in a new tab and the like stay what they are.
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          close();
        }}
      >
        {toName ? (
          <>
            <svg viewBox="0 0 8 14" width="8" height="14" aria-hidden="true">
              <path d="M7 1L1 7l6 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {toName}
          </>
        ) : (
          "Schließen"
        )}
      </a>
    </>
  );
}
