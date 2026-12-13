"use client";

import { useEffect, useRef, useState } from "react";
import { BackAsleep } from "@/components/BackAsleep";
import { DreamCard } from "@/components/DreamCard";
import { DreamPicture } from "@/components/DreamPicture";
import { Ear } from "@/components/Ear";
import { Interpretation } from "@/components/Interpretation";
import { Logo } from "@/components/Logo";
import stage from "@/components/Stage.module.css";
import { ApiError, getJson, goToSignIn, postJson } from "@/lib/client/api";
import { audioMode, chime, unlockAudio } from "@/lib/client/audio";
import { saveDream, transcribeAll, type SavedDream } from "@/lib/client/dreams";
import { enqueue, removeDream } from "@/lib/client/queue";
import { whenQuiet } from "@/lib/client/quiet";
import { keepAwake, Recorder, recordingSupported } from "@/lib/client/recorder";
import { cachedSettings, currentSettings } from "@/lib/client/settings";
import { openVoice, type Voice } from "@/lib/client/voice";
import { clip } from "@/lib/clips";
import { localDate, type FollowUp } from "@/lib/dream";

type Phase =
  | { name: "intro" }
  /** The announcement is read aloud; recording starts when it has finished. */
  | { name: "briefing" }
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

/**
 * When the telling counts as finished without a tap. Remembering a dream takes
 * long pauses, so the silence has to last, and a rustle of the blanket must
 * not pass for the beginning of the story.
 */
const TELLING = { quiet: 15, unheard: 180, limit: 3600, heard: 2 };
/** An answer to a question is shorter, and so is the wait after it. */
const ANSWERING = { quiet: 6, unheard: 30, limit: 600 };

/** What the night left for the morning. */
type Context = { nightNote: string; intention: string; askBackAsleep: boolean };
const NO_CONTEXT: Context = { nightNote: "", intention: "", askBackAsleep: false };

/** One conversation: everything that must survive between taps. */
type Session = {
  dreamId: string;
  date: string;
  recorder: Recorder;
  voice: Voice;
  /** Pieces of the recording in progress. */
  pieces: Blob[];
  order: number;
  /** Resolves when every piece so far is stored on the device. */
  stored: Promise<unknown>;
  transcript: string;
  followUps: FollowUp[];
  release: () => void;
  /** Cuts short what the app is saying, while it speaks. */
  hush: (() => void) | null;
  /** Calls off the watch for silence, while the app listens. */
  unwatch: (() => void) | null;
};

export function Morning() {
  const [phase, setPhase] = useState<Phase>({ name: "intro" });
  const [context, setContext] = useState<Context>(NO_CONTEXT);
  const session = useRef<Session | null>(null);
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  const contextRef = useRef(context);
  useEffect(() => {
    contextRef.current = context;
  }, [context]);
  const [level] = useState(() => () => session.current?.recorder.level() ?? 0);

  // What the night left behind. Without a connection the morning works without it.
  useEffect(() => {
    getJson<Context>(`/api/morning/context?date=${localDate()}`)
      .then(setContext)
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) goToSignIn();
      });
    // Keep the settings fresh on this device; they decide whether the morning speaks.
    void currentSettings();
  }, []);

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
          source: "morgen",
          audio,
        }),
      );
    });
    // Nobody has to open their eyes: once the telling is followed by silence, the
    // morning goes on. What the watch did not hear is still listened to afterwards.
    current.unwatch?.();
    current.unwatch = whenQuiet(
      () => current.recorder.level(),
      question === null ? TELLING : ANSWERING,
      () => void advance(false),
    );
  }

  async function end(current: Session) {
    session.current = null;
    current.hush?.();
    current.unwatch?.();
    current.unwatch = null;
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
   * Says something and then starts recording, so the app's own voice does not
   * end up in the recording. `speech` is null when there is nothing to play;
   * a tone then marks the start instead.
   */
  async function sayThenRecord(
    current: Session,
    speaking: Phase,
    question: string | null,
    speech: Awaited<ReturnType<Voice["clip"]>>,
  ) {
    if (speech) {
      setPhase(speaking);
      current.hush = speech.stop;
      await speech.done;
      current.hush = null;
      if (session.current !== current) return;
    }
    if (document.visibilityState === "hidden") {
      // The app went to the background meanwhile; wait for the person.
      current.pieces = [];
      return setPhase({ name: "listening", question, paused: true });
    }
    record(current, question);
    // After a question the voice itself was the signal; otherwise a tone is.
    if (!speech || question === null) chime("listen");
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
    const settings = cachedSettings();
    const current: Session = {
      dreamId: crypto.randomUUID(),
      date: localDate(),
      recorder,
      voice: openVoice("morgen", settings, settings.briefing ? ["morgenansage"] : []),
      pieces: [],
      order: 0,
      stored: Promise.resolve(),
      transcript: "",
      followUps: [],
      release: await keepAwake(),
      hush: null,
      unwatch: null,
    };
    session.current = current;
    // The announcement must never delay the recording: if it is not there
    // almost at once, the morning starts without it.
    const briefing = settings.briefing ? await current.voice.clip("morgenansage", 1, 2500) : null;
    if (session.current !== current) return briefing?.stop();
    await sayThenRecord(current, { name: "briefing" }, null, briefing);
  }

  /**
   * Called when the person signals they have finished speaking. Takes in what
   * was just said, then either asks the next question or writes the entry.
   */
  async function advance(finish: boolean) {
    const current = session.current;
    const now = phaseRef.current;
    if (!current || now.name !== "listening") return;
    // A tap and the silence may both end the telling; only the first counts.
    if (!current.unwatch) return;
    current.unwatch();
    current.unwatch = null;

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
          nightNote: contextRef.current.nightNote,
        });
        if (question) {
          const speech = await current.voice.text(question);
          if (session.current !== current) return speech?.stop();
          return await sayThenRecord(current, { name: "asking", question }, question, speech);
        }
      }

      setPhase({ name: "writing" });
      await current.stored;
      const saved = await saveDream({
        id: current.dreamId,
        date: current.date,
        transcript: current.transcript,
        followUps: current.followUps,
        source: "morgen",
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
      // Whatever is being read is cut short; recording then waits in the paused state.
      current.hush?.();
      if (now.name !== "listening" || now.paused) return;
      current.unwatch?.();
      current.unwatch = null;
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
      <main className={`page center ${stage.screen}`}>
        <div className={`stack fade-in ${stage.guide}`}>
          <h1>Guten Morgen</h1>
          <p className="dim">
            Bleib liegen und lass die Augen zu. Geh den Traum von hinten nach vorn durch und achte
            darauf, wie er sich angefühlt hat. Auch Bruchstücke zählen.
          </p>
          {context.nightNote && (
            <p className={stage.note}>
              <span className="dim small">Heute Nacht notiert</span>
              <br />
              {context.nightNote}
            </p>
          )}
          {context.intention && (
            <p className={stage.note}>
              <span className="dim small">Deine Absicht vom Abend</span>
              <br />
              {context.intention}
            </p>
          )}
        </div>
        <button className={stage.ring} onClick={begin}>
          <Logo size="min(56vw, 14rem)" />
          <span className={stage.ringLabel}>Aufnahme starten</span>
        </button>
        <div className="stack" style={{ alignItems: "center", gap: "0.25rem" }}>
          <a href="/" className="btn btn-quiet">
            Zurück
          </a>
        </div>
      </main>
    );
  }

  if (phase.name === "listening") {
    return (
      <main className={`page center ${stage.screen}`}>
        <button
          className={stage.stage}
          onClick={() => (phase.paused ? resume() : advance(false))}
          aria-label={phase.paused ? "Weitererzählen" : "Ich bin fertig mit Erzählen"}
        >
          {phase.question ? (
            <p className={`fade-in ${stage.question}`} aria-live="polite">
              {phase.question}
            </p>
          ) : (
            <p className={`fade-in ${stage.prompt}`}>Erzähl, was dir einfällt.</p>
          )}
          <Ear level={level} active={!phase.paused}>
            <Logo size="min(52vw, 13rem)" weave={phase.paused ? "none" : "loop"} />
          </Ear>
          <p className="dim">
            {phase.paused ? (
              "Pausiert. Tippe, um weiterzuerzählen."
            ) : (
              <>
                <span className={stage.live}>Ich höre zu</span>
                {phase.question
                  ? "Wenn du nichts mehr sagst, geht es von selbst weiter."
                  : "Lass dir Zeit. Wenn du eine Weile nichts mehr sagst, geht es von selbst weiter."}
              </>
            )}
          </p>
        </button>
        <div className={stage.bar}>
          <button className="btn glass" onClick={() => advance(true)} disabled={phase.paused}>
            Fertig
          </button>
        </div>
      </main>
    );
  }

  if (phase.name === "briefing" || phase.name === "asking") {
    const briefing = phase.name === "briefing";
    return (
      <main className={`page center ${stage.screen}`}>
        <button
          className={stage.stage}
          onClick={() => session.current?.hush?.()}
          aria-label={briefing ? "Ansage überspringen und gleich erzählen" : "Frage überspringen und gleich antworten"}
        >
          {briefing ? (
            <p className={`fade-in ${stage.line}`}>{clip("morgenansage").text}</p>
          ) : (
            <p className={`fade-in ${stage.question}`} aria-live="polite">
              {phase.question}
            </p>
          )}
          <Logo size={briefing ? "min(36vw, 9rem)" : "min(52vw, 13rem)"} />
          <p className="dim">{briefing ? "Tippe, um gleich zu erzählen." : "Tippe, um gleich zu antworten."}</p>
        </button>
      </main>
    );
  }

  if (phase.name === "thinking" || phase.name === "writing") {
    return (
      <main className={`page center ${stage.screen}`} aria-busy="true">
        <div className={stage.waiting}>
          <Logo size="min(44vw, 11rem)" weave="loop" />
          <p className="dim" role="status">
            {phase.name === "thinking" ? "Einen Moment …" : "Ich schreibe deinen Eintrag …"}
          </p>
        </div>
      </main>
    );
  }

  if (phase.name === "done") {
    const { saved } = phase;
    const update = (dream: SavedDream["dream"]) => setPhase({ name: "done", saved: { ...saved, dream } });
    return (
      <main className={`page ${stage.result}`}>
        <div className="stack fade-in">
          <p className="dim small">Gespeichert</p>
          <DreamCard
            dream={saved.dream}
            picture={<DreamPicture dream={saved.dream} drawing={saved.drawing} onDream={update} />}
          />
          {!saved.complete && (
            <p className="dim small">
              Der Eintrag konnte noch nicht ausformuliert werden. Was du erzählt hast, ist vollständig
              gespeichert. In der Übersicht kannst du ihn später ausformulieren lassen.
            </p>
          )}
          {saved.complete && <Interpretation dream={saved.dream} onDream={update} />}
          {context.askBackAsleep && <BackAsleep date={saved.dream.date} />}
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
    <main className={`page center ${stage.screen}`}>
      <div className={`stack fade-in ${stage.guide}`}>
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
