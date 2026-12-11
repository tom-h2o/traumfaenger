"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { DreamCard } from "@/components/DreamCard";
import { Logo } from "@/components/Logo";
import { ApiError, goToSignIn, postJson } from "@/lib/client/api";
import { audioMode, chime, loadSpeech, play, unlockAudio } from "@/lib/client/audio";
import { saveDream, transcribeAll, type SavedDream } from "@/lib/client/dreams";
import { enqueue, removeDream } from "@/lib/client/queue";
import { keepAwake, Recorder, recordingSupported } from "@/lib/client/recorder";
import { localDate, type FollowUp } from "@/lib/dream";
import styles from "./Morning.module.css";

type Phase =
  | { name: "intro" }
  /** The app reads a question aloud; recording starts when it has finished. */
  | { name: "asking"; question: string }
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
  /** Cuts the spoken question short, while one is playing. */
  hush: (() => void) | null;
};

/**
 * Shows that the microphone hears something: a glow behind the dreamcatcher
 * that follows the voice. The level is written straight to the element, so
 * sixty readings a second do not re-render the page.
 */
function Ear({ level, active, children }: { level: () => number; active: boolean; children: ReactNode }) {
  const element = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const target = element.current;
    if (!target || !active) return;
    let shown = 0;
    let frame = requestAnimationFrame(function follow() {
      const heard = level();
      // Rise at once, fall slowly: the glow should not flicker between words.
      shown += (heard - shown) * (heard > shown ? 0.55 : 0.1);
      target.style.setProperty("--level", shown.toFixed(3));
      frame = requestAnimationFrame(follow);
    });
    return () => {
      cancelAnimationFrame(frame);
      target.style.setProperty("--level", "0");
    };
  }, [active, level]);

  return (
    <span className={styles.ear} data-active={active} ref={element}>
      <span className={styles.halo} />
      <span className={styles.breath} />
      {children}
    </span>
  );
}

export function Morning() {
  const [phase, setPhase] = useState<Phase>({ name: "intro" });
  const session = useRef<Session | null>(null);
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  const [level] = useState(() => () => session.current?.recorder.level() ?? 0);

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
    session.current = null;
    current.hush?.();
    await current.recorder.close();
    current.release();
    // With the microphone closed, iOS would mute the closing tone again.
    audioMode("speaker");
  }

  async function fail(current: Session, error: unknown) {
    await end(current);
    if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
    chime("problem");
    setPhase({ name: "kept", offline: error instanceof ApiError && error.offline });
  }

  /**
   * Puts a question to the person: read aloud if a voice is set up, otherwise
   * shown with a tone. Recording starts only afterwards, so the app's own
   * voice does not end up in the answer.
   */
  async function ask(current: Session, question: string) {
    const speech = await loadSpeech(question);
    if (session.current !== current) return;
    if (speech) {
      setPhase({ name: "asking", question });
      const playing = play(speech);
      current.hush = playing.stop;
      await playing.done;
      current.hush = null;
      if (session.current !== current) return;
    }
    if (document.visibilityState === "hidden") {
      // The app went to the background meanwhile; wait for the person.
      current.pieces = [];
      return setPhase({ name: "listening", question, paused: true });
    }
    record(current, question);
    if (!speech) chime("listen");
    setPhase({ name: "listening", question, paused: false });
  }

  async function begin() {
    // First thing in the tap, before anything waits: iOS allows sound only then.
    unlockAudio("conversation");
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
      hush: null,
    };
    session.current = current;
    record(current, null);
    chime("listen");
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
          chime("problem");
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
        if (question) return await ask(current, question);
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
      chime("done");
      setPhase({ name: "done", saved });
    } catch (error) {
      await fail(current, error);
    }
  }

  async function resume() {
    const current = session.current;
    const now = phaseRef.current;
    if (!current || now.name !== "listening") return;
    unlockAudio("conversation");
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
      // A question being read is cut short; `ask` then waits in the paused state.
      current.hush?.();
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
          <Ear level={level} active={!phase.paused}>
            <Logo size="min(52vw, 13rem)" weave={phase.paused ? "none" : "loop"} className={styles.earLogo} />
          </Ear>
          <p className="dim">
            {phase.paused ? (
              "Pausiert. Tippe, um weiterzuerzählen."
            ) : (
              <>
                <span className={styles.live}>Ich höre zu</span>
                Tippe, wenn du alles gesagt hast.
              </>
            )}
          </p>
        </button>
        <button className={`btn glass ${styles.finish}`} onClick={() => advance(true)} disabled={phase.paused}>
          Fertig
        </button>
      </main>
    );
  }

  if (phase.name === "asking") {
    return (
      <main className={`page center ${styles.morning}`}>
        <button
          className={styles.stage}
          onClick={() => session.current?.hush?.()}
          aria-label="Frage überspringen und gleich antworten"
        >
          <p className={`fade-in ${styles.question}`} aria-live="polite">
            {phase.question}
          </p>
          <Logo size="min(52vw, 13rem)" />
          <p className="dim">Tippe, um gleich zu antworten.</p>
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
