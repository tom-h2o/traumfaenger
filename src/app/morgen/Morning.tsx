"use client";

import { useEffect, useRef, useState } from "react";
import { DreamCard } from "@/components/DreamCard";
import { Logo } from "@/components/Logo";
import { ApiError, goToSignIn, postJson } from "@/lib/client/api";
import { saveDream, transcribeAll, type SavedDream } from "@/lib/client/dreams";
import { enqueue, removeDream } from "@/lib/client/queue";
import { keepAwake, Recorder, recordingSupported } from "@/lib/client/recorder";
import { localDate, type FollowUp } from "@/lib/dream";
import styles from "./Morning.module.css";

type Phase =
  | { name: "intro" }
  /** Recording. `question` is null while the dream itself is being told. */
  | { name: "listening"; question: string | null; paused: boolean }
  | { name: "thinking" }
  | { name: "writing" }
  | { name: "done"; saved: SavedDream }
  /** Something failed, but the recordings are safe on this device. */
  | { name: "kept"; offline: boolean }
  | { name: "silence" }
  | { name: "blocked"; message: string };

/** One conversation: everything that must survive between taps. */
type Session = {
  dreamId: string;
  date: string;
  recorder: Recorder;
  /** Pieces of the recording in progress. */
  pieces: Blob[];
  order: number;
  /** Resolves when every piece so far is stored on the device. */
  stored: Promise<unknown>;
  transcript: string;
  followUps: FollowUp[];
  release: () => void;
};

export function Morning() {
  const [phase, setPhase] = useState<Phase>({ name: "intro" });
  const session = useRef<Session | null>(null);
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  function record(current: Session, question: string | null) {
    current.pieces = [];
    current.recorder.start((audio) => {
      current.pieces.push(audio);
      current.stored = current.stored.then(() =>
        enqueue({
          dreamId: current.dreamId,
          date: current.date,
          order: current.order++,
          question: question ?? "",
          audio,
        }),
      );
    });
  }

  async function end(current: Session) {
    await current.recorder.close();
    current.release();
    session.current = null;
  }

  async function fail(current: Session, error: unknown) {
    await end(current);
    if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
    setPhase({ name: "kept", offline: error instanceof ApiError && error.offline });
  }

  async function begin() {
    if (!recordingSupported()) {
      return setPhase({ name: "blocked", message: "Dieser Browser kann keinen Ton aufnehmen." });
    }
    const recorder = new Recorder();
    try {
      await recorder.open();
    } catch {
      return setPhase({
        name: "blocked",
        message: "Ohne Mikrofon geht es nicht. Bitte erlaube den Zugriff in den Einstellungen.",
      });
    }
    const current: Session = {
      dreamId: crypto.randomUUID(),
      date: localDate(),
      recorder,
      pieces: [],
      order: 0,
      stored: Promise.resolve(),
      transcript: "",
      followUps: [],
      release: await keepAwake(),
    };
    session.current = current;
    record(current, null);
    setPhase({ name: "listening", question: null, paused: false });
  }

  /**
   * Called when the person signals they have finished speaking. Takes in what
   * was just said, then either asks the next question or writes the entry.
   */
  async function advance(finish: boolean) {
    const current = session.current;
    const now = phaseRef.current;
    if (!current || now.name !== "listening") return;

    setPhase({ name: "thinking" });
    try {
      await current.recorder.stop();
      const text = await transcribeAll(current.pieces);

      if (now.question === null) {
        if (!text) {
          await current.stored;
          await removeDream(current.dreamId);
          await end(current);
          return setPhase({ name: "silence" });
        }
        current.transcript = text;
      } else if (text) {
        current.followUps.push({ question: now.question, answer: text });
      } else {
        // No answer means there is nothing more to tell.
        finish = true;
      }

      if (!finish) {
        const { question } = await postJson<{ question: string | null }>("/api/morning/question", {
          transcript: current.transcript,
          followUps: current.followUps,
        });
        if (question) {
          record(current, question);
          return setPhase({ name: "listening", question, paused: false });
        }
      }

      setPhase({ name: "writing" });
      await current.stored;
      const saved = await saveDream({
        id: current.dreamId,
        date: current.date,
        transcript: current.transcript,
        followUps: current.followUps,
      });
      await end(current);
      setPhase({ name: "done", saved });
    } catch (error) {
      await fail(current, error);
    }
  }

  async function resume() {
    const current = session.current;
    const now = phaseRef.current;
    if (!current || now.name !== "listening") return;
    try {
      await current.recorder.open();
    } catch {
      return fail(current, null);
    }
    // Keep what was recorded before the pause.
    const before = current.pieces;
    record(current, now.question);
    current.pieces.unshift(...before);
    setPhase({ ...now, paused: false });
  }

  // When the app goes to the background, iOS cuts the microphone. Hand what
  // was recorded so far to the device store and wait for the person to return.
  useEffect(() => {
    function onHide() {
      const current = session.current;
      const now = phaseRef.current;
      if (document.visibilityState !== "hidden" || !current) return;
      if (now.name !== "listening" || now.paused) return;
      void current.recorder.stop();
      setPhase({ ...now, paused: true });
    }
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);

  // Leaving the page mid-conversation releases the microphone; the recordings
  // stay in the device store and are uploaded from the start page.
  useEffect(() => {
    return () => {
      const current = session.current;
      if (current) void end(current);
    };
  }, []);

  if (phase.name === "intro") {
    return (
      <main className={`page center ${styles.morning}`}>
        <div className={`stack fade-in ${styles.guide}`}>
          <h1>Guten Morgen</h1>
          <p className="dim">
            Bleib liegen und lass die Augen zu. Geh den Traum von hinten nach vorn durch und achte
            darauf, wie er sich angefühlt hat. Auch Bruchstücke zählen.
          </p>
        </div>
        <button className={styles.ring} onClick={begin}>
          <Logo size="min(62vw, 16rem)" />
          <span className={styles.ringLabel}>Aufnahme starten</span>
        </button>
        <a href="/" className="btn btn-quiet">
          Zurück
        </a>
      </main>
    );
  }

  if (phase.name === "listening") {
    return (
      <main className={`page center ${styles.morning}`}>
        <button
          className={styles.stage}
          onClick={() => (phase.paused ? resume() : advance(false))}
          aria-label={phase.paused ? "Weitererzählen" : "Ich bin fertig mit Erzählen"}
        >
          {phase.question ? (
            <p className={`fade-in ${styles.question}`} aria-live="polite">
              {phase.question}
            </p>
          ) : (
            <p className={`fade-in ${styles.prompt}`}>Erzähl, was dir einfällt.</p>
          )}
          <Logo size="min(52vw, 13rem)" weave={phase.paused ? "none" : "loop"} />
          <p className="dim">
            {phase.paused ? "Pausiert. Tippe, um weiterzuerzählen." : "Tippe, wenn du alles gesagt hast."}
          </p>
        </button>
        <button className={`btn glass ${styles.finish}`} onClick={() => advance(true)} disabled={phase.paused}>
          Fertig
        </button>
      </main>
    );
  }

  if (phase.name === "thinking" || phase.name === "writing") {
    return (
      <main className={`page center ${styles.morning}`} aria-busy="true">
        <div className={styles.waiting}>
          <Logo size="min(44vw, 11rem)" weave="loop" />
          <p className="dim" role="status">
            {phase.name === "thinking" ? "Einen Moment …" : "Ich schreibe deinen Eintrag …"}
          </p>
        </div>
      </main>
    );
  }

  if (phase.name === "done") {
    return (
      <main className={`page ${styles.result}`}>
        <div className="stack fade-in">
          <p className="dim small">Gespeichert</p>
          <DreamCard dream={phase.saved.dream} />
          {!phase.saved.complete && (
            <p className="dim small">
              Der Eintrag konnte noch nicht ausformuliert werden. Was du erzählt hast, ist vollständig
              gespeichert.
            </p>
          )}
        </div>
        <div className="stack">
          <a href="/traeume" className="btn btn-primary btn-wide">
            Zur Übersicht
          </a>
          <a href="/" className="btn btn-quiet">
            Schließen
          </a>
        </div>
      </main>
    );
  }

  const message =
    phase.name === "kept"
      ? {
          title: "Deine Aufnahme ist sicher",
          text: phase.offline
            ? "Gerade gibt es keine Verbindung. Die Aufnahme liegt auf deinem Handy und wird zum Eintrag, sobald du die App mit Verbindung wieder öffnest."
            : "Beim Verarbeiten ist etwas schiefgegangen. Die Aufnahme liegt auf deinem Handy und wird beim nächsten Öffnen erneut verarbeitet.",
        }
      : phase.name === "silence"
        ? { title: "Ich habe nichts gehört", text: "Vielleicht war es zu leise. Versuch es gern noch einmal." }
        : { title: "Aufnahme nicht möglich", text: phase.message };

  return (
    <main className={`page center ${styles.morning}`}>
      <div className={`stack fade-in ${styles.guide}`}>
        <h2>{message.title}</h2>
        <p className="dim">{message.text}</p>
      </div>
      <div className="stack">
        {phase.name !== "kept" && (
          <button className="btn btn-primary" onClick={() => setPhase({ name: "intro" })}>
            Noch einmal
          </button>
        )}
        <a href="/" className={phase.name === "kept" ? "btn btn-primary" : "btn btn-quiet"}>
          Zur Startseite
        </a>
      </div>
    </main>
  );
}
