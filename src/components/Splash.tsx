"use client";

import { useEffect, useState } from "react";
import { Logo } from "./Logo";
import styles from "./Splash.module.css";

// Runs while the page is still being parsed, before anything is painted: on a
// later page load within the same visit the splash is skipped entirely.
// It hides the element rather than removing it, so React still finds it.
const SKIP_IF_SEEN = `try{if(sessionStorage.getItem("tf-splash")){document.getElementById("splash").style.display="none"}else{sessionStorage.setItem("tf-splash","1")}}catch(e){}`;

/**
 * Bridges the moment between the iOS start-up image and the app being ready:
 * the web weaves itself, then the splash fades. It leaves as soon as the app
 * can be used and never holds the start back; CSS removes it after 1.5 s even
 * if scripts fail.
 */
export function Splash() {
  const [ready, setReady] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    // Mounting this effect means the page is interactive.
    const fade = requestAnimationFrame(() => setReady(true));
    const remove = setTimeout(() => setGone(true), 500);
    return () => {
      cancelAnimationFrame(fade);
      clearTimeout(remove);
    };
  }, []);

  if (gone) return null;
  return (
    <>
      <div id="splash" className={styles.splash} data-ready={ready} aria-hidden="true" suppressHydrationWarning>
        <Logo size={160} weave="once" />
      </div>
      <script
        type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: SKIP_IF_SEEN }}
      />
    </>
  );
}
