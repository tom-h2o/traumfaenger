"use client";

import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { unlockAudio } from "@/lib/client/audio";
import { useHomeAfterAway } from "@/lib/client/away";
import { useAwake } from "@/lib/client/awake";
import { uploadOne } from "@/lib/client/dreams";
import { Mic } from "@/lib/client/mic";
import { enqueue } from "@/lib/client/queue";
import { whenQuiet } from "@/lib/client/quiet";
import { recordingSupported } from "@/lib/client/recorder";
import { nightDate } from "@/lib/dream";
import styles from "../nacht/Night.module.css";
import { BackLink } from "@/components/BackLink";

type Phase = "ready" | "recording" | "saved" | "blocked";

/**
 * Whoever falls asleep before tapping must not be recorded all night. In
 * seconds: half a minute after the last whisper, two minutes when none was
 * noticed (opened without a tap, the app cannot measure), five at most.
 */
const NOTE = { quiet: 30, unheard: 120, limit: 300 };

/**
 * For waking in the middle of the night: one tap, a few whispered words, and
 * the app is silent again. No questions, no voice, a black screen. The morning
 * mode picks the words up.
 */
export function Whisper() {
  const [phase, setPhase] = useState<Phase>("ready");
  const awake = useAwake();
  const mic = useRef<Mic | null>(null);
  const note = useRef({ id: "", order: 0, stored: Promise.resolve() as Promise<unknown> });
  const dot = useRef<HTMLSpanElement>(null);
  const unwatch = useRef<(() => void) | null>(null);
  // Left on "Notiert" over night, a tap in the morning would record again.
  useHomeAfterAway(phase !== "recording");

  async function start(fromTap: boolean) {
    if (mic.current) return;
    if (!recordingSupported()) return setPhase("blocked");
    // Only for measuring the voice; whisper mode never makes a sound. Without a
    // tap the browser would not allow it anyway, and the dot simply stays still.
    if (fromTap) unlockAudio("conversation");
    const current = { id: crypto.randomUUID(), order: 0, stored: Promise.resolve() as Promise<unknown> };
    note.current = current;
    const date = nightDate();
    const opened = new Mic({ whisper: true });
    mic.current = opened;
    try {
      await opened.start((audio) => {
        current.stored = current.stored.then(() =>
          enqueue({ dreamId: current.id, date, order: current.order++, question: "", source: "fluestern", audio }),
        );
      });
    } catch {
      mic.current = null;
      // Opened by a link, the browser may want a tap first; then wait for it.
      return setPhase(fromTap ? "blocked" : "ready");
    }
    awake.on();
    setPhase("recording");
    unwatch.current = whenQuiet(() => mic.current?.level() ?? 0, NOTE, () => void stop());
  }

  async function stop() {
    const opened = mic.current;
    if (!opened) return;
    mic.current = null;
    unwatch.current?.();
    unwatch.current = null;
    const current = note.current;
    await opened.stop();
    await opened.close();
    await current.stored;
    // Back to sleep: the phone may lock itself.
    awake.off();
    setPhase("saved");
    // If this fails, the recording stays on the phone and is sent at the next start.
    void uploadOne(current.id).catch(() => undefined);
  }

  // Opened with "?los=1" (from the start page or a Shortcut), recording begins
  // without another tap. The mark is removed so that going back does not record again.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("los") !== "1") return;
    window.history.replaceState(null, "", window.location.pathname);
    void start(false);
    // Runs once on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      unwatch.current?.();
      void mic.current?.close();
    };
  }, []);

  // The dot follows the whisper.
  useEffect(() => {
    if (phase !== "recording") return;
    let frame = requestAnimationFrame(function follow() {
      dot.current?.style.setProperty("--level", (mic.current?.level() ?? 0).toFixed(2));
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  if (phase === "recording") {
    return (
      <main>
        <button className={styles.black} onClick={stop} aria-label="Aufnahme beenden">
          <span ref={dot} className={styles.dot} />
          <span className={styles.blackText}>Flüstere deine Stichworte</span>
          <span>Tippe, wenn du fertig bist.</span>
        </button>
      </main>
    );
  }

  if (phase === "saved") {
    return (
      <main>
        <button className={styles.black} onClick={() => start(true)} aria-label="Noch eine Notiz aufnehmen">
          <span className={`${styles.fade} ${styles.blackText}`}>Notiert. Schlaf weiter.</span>
        </button>
        {/* The way out, for whoever is awake anyway; everything else on the screen records again. */}
        <BackLink className={styles.blackLink}>Schließen</BackLink>
      </main>
    );
  }

  return (
    <main>
      <button
        className={styles.black}
        onClick={() => start(true)}
        disabled={phase === "blocked"}
        aria-label="Aufnahme starten"
      >
        <Logo size={96} className={styles.dimLogo} />
        <span className={styles.blackText}>
          {phase === "blocked" ? "Ohne Mikrofon geht es nicht" : "Tippe und flüstere"}
        </span>
        <span>
          {phase === "blocked"
            ? "Erlaube es in den Einstellungen des iPhones unter Safari › Mikrofon."
            : "Ein paar Stichworte genügen. Am Morgen fragt die App danach."}
        </span>
      </button>
      {/* Out of the thumb's way at the top: everything below it records. */}
      <a href="/anleitung#fluestern" className={styles.blackHelp}>
        Wie geht das?
      </a>
      <BackLink className={styles.blackLink}>Schließen</BackLink>
    </main>
  );
}
