"use client";

import { useEffect, useRef, useState } from "react";
import { Ear } from "@/components/Ear";
import { Later, Leave } from "@/components/Leave";
import { Logo } from "@/components/Logo";
import stage from "@/components/Stage.module.css";
import { ApiError, getJson, goToSignIn, postJson } from "@/lib/client/api";
import { audioMode, unlockAudio } from "@/lib/client/audio";
import { useAwake } from "@/lib/client/awake";
import { transcribeAll } from "@/lib/client/dreams";
import { Mic } from "@/lib/client/mic";
import { recordingSupported } from "@/lib/client/recorder";
import { whenQuiet } from "@/lib/client/quiet";
import { cachedSettings } from "@/lib/client/settings";
import { openVoice, wait, type Voice } from "@/lib/client/voice";
import { readingSeconds } from "@/lib/clips";
import { formatDate, localDate, shiftDate, weekStart, type Week } from "@/lib/dream";
import { Sheet } from "@/components/Sheet";
import { Failed } from "@/components/Failed";

type Phase =
  | { name: "loading" }
  | { name: "failed"; message: string }
  /** No review yet for this week, or one that still waits for its answer. */
  | { name: "open"; start: string }
  | { name: "thinking" }
  /** The summary is read; afterwards the question follows. */
  | { name: "telling"; week: Week }
  | { name: "listening"; week: Week }
  /** The answer is given but could not be handed in; it is kept for another try. */
  | { name: "stuck"; week: Week; why: "offline" | "signedOut" | "failed" }
  | { name: "done"; week: Week };

/**
 * When the answer counts as finished without a tap. It is a question to think
 * about, so the silence may last a little longer than in the evening.
 */
const ANSWER = { quiet: 5, unheard: 30, limit: 180 };

/** Why the answer could not be handed in. */
const STUCK = {
  offline: "Gerade gibt es keine Verbindung",
  signedOut: "Deine Anmeldung ist abgelaufen",
  failed: "Das hat gerade nicht geklappt",
};

/**
 * The week a review is about: on Sundays the one ending today, otherwise the
 * last one that is over.
 */
function reviewWeek(): string {
  const today = new Date();
  const thisWeek = weekStart(localDate(today));
  return today.getDay() === 0 ? thisWeek : shiftDate(thisWeek, -7);
}

const range = (start: string) => `${formatDate(start)} bis ${formatDate(shiftDate(start, 6))}`;
const finished = (week: Week) => Boolean(week.closing) || !week.question;

/** The spoken parts stay below the length one request may carry. */
function sentences(text: string, limit = 500): string[] {
  const parts: string[] = [];
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const last = parts.at(-1);
    if (last !== undefined && last.length + sentence.length < limit) parts[parts.length - 1] = `${last} ${sentence}`;
    else parts.push(sentence.slice(0, limit));
  }
  return parts.filter(Boolean);
}

function Review({ week }: { week: Week }) {
  return (
    <section className="card stack">
      <h2>{range(week.start)}</h2>
      <p>{week.summary}</p>
      {week.newSigns.length > 0 && (
        <div className="stack" style={{ gap: "0.35rem" }}>
          <span className="dim small">Neu in dieser Woche</span>
          <div className="chips">
            {week.newSigns.map((sign) => (
              <span key={sign} className="chip">
                {sign}
              </span>
            ))}
          </div>
        </div>
      )}
      {week.recurringSigns.length > 0 && (
        <div className="stack" style={{ gap: "0.35rem" }}>
          <span className="dim small">Wiedergekehrt</span>
          <div className="chips">
            {week.recurringSigns.map((sign) => (
              <span key={sign} className="chip">
                {sign}
              </span>
            ))}
          </div>
        </div>
      )}
      {week.exercise && <p className="dim">{week.exercise}</p>}
      {week.answer && (
        <p className="dim small">
          <span className="amber">{week.question}</span>
          <br />
          {week.answer}
        </p>
      )}
      {week.closing && <p>{week.closing}</p>}
      {week.nextSign && (
        <p>
          <span className="dim small">Dein Traumzeichen für die nächste Woche</span>
          <br />
          <span className="amber" style={{ fontSize: "1.25rem" }}>
            {week.nextSign}
          </span>
        </p>
      )}
    </section>
  );
}

export function WeekReview() {
  const [phase, setPhase] = useState<Phase>({ name: "loading" });
  const [earlier, setEarlier] = useState<Week[]>([]);
  /** The week in question. Known only in the browser: the page shell holds no dates. */
  const chosen = useRef("");
  const awake = useAwake();
  const starting = useRef(false);
  const mic = useRef<Mic | null>(null);
  const voice = useRef<Voice | null>(null);
  const hush = useRef<(() => void) | null>(null);
  const gone = useRef(false);
  /** Calls off the watch for silence while the question is being answered. */
  const unwatch = useRef<(() => void) | null>(null);
  /** The answer as it was recorded, and its words once they are known: kept until the server has them. */
  const given = useRef<{ pieces: Blob[]; said: string | null } | null>(null);
  const [level] = useState(() => () => mic.current?.level() ?? 0);

  useEffect(() => {
    gone.current = false;
    const start = (chosen.current = reviewWeek());
    getJson<{ weeks: Week[] }>("/api/week")
      .then(({ weeks }) => {
        const current = weeks.find((week) => week.start === start);
        setEarlier(weeks.filter((week) => week.start !== start && finished(week)));
        setPhase(current && finished(current) ? { name: "done", week: current } : { name: "open", start });
      })
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
        setPhase({
          name: "failed",
          message:
            error instanceof ApiError && error.offline
              ? "Ohne Verbindung lässt sich der Rückblick nicht laden."
              : "Der Rückblick konnte nicht geladen werden.",
        });
      });
    return () => {
      gone.current = true;
      unwatch.current?.();
      hush.current?.();
      void mic.current?.close();
    };
  }, []);

  /** Reads a text aloud piece by piece. Stops when the person taps. */
  async function say(text: string): Promise<void> {
    let skipped = false;
    for (const part of sentences(text)) {
      if (gone.current || skipped) return;
      // Without a voice the text stays on screen for as long as reading it takes.
      const playback = (await voice.current?.text(part)) ?? wait(readingSeconds(part));
      if (gone.current) return playback.stop();
      hush.current = () => ((skipped = true), playback.stop());
      await playback.done;
      hush.current = null;
    }
  }

  function fail(error: unknown) {
    awake.off();
    void mic.current?.close();
    if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
    setPhase({
      name: "failed",
      message: error instanceof ApiError ? error.message : "Das hat gerade nicht geklappt.",
    });
  }

  /** A second tap while everything is being set up must not start a second time. */
  async function begin() {
    if (starting.current) return;
    starting.current = true;
    try {
      await start();
    } finally {
      starting.current = false;
    }
  }

  async function start() {
    // First thing in the tap, before anything waits: iOS allows sound only then.
    unlockAudio("conversation");
    awake.on();
    voice.current = openVoice("morgen", cachedSettings(), []);
    mic.current = new Mic();
    if (recordingSupported()) await mic.current.open().catch(() => (mic.current = null));
    else mic.current = null;

    setPhase({ name: "thinking" });
    try {
      const { week } = await postJson<{ week: Week }>("/api/week", { step: "beginnen", start: chosen.current }, { slow: true });
      if (gone.current) return;
      if (finished(week)) return close(week);

      setPhase({ name: "telling", week });
      await say([week.summary, week.exercise].filter(Boolean).join(" "));
      await say(week.question);
      if (gone.current) return;
      // Without a microphone the review ends without an answer.
      if (!mic.current) return answer(week, true);
      await mic.current.start();
      given.current = null;
      setPhase({ name: "listening", week });
      // Nobody has to tap: once the answer is followed by silence, the review goes on.
      unwatch.current = whenQuiet(() => mic.current?.level() ?? 0, ANSWER, () => void answer(week, false));
    } catch (error) {
      fail(error);
    }
  }

  async function answer(week: Week, skip: boolean) {
    // A tap and the silence may both end the answer; only the first counts.
    unwatch.current?.();
    unwatch.current = null;
    if (given.current) return;
    given.current = { pieces: [], said: skip ? "" : null };
    setPhase({ name: "thinking" });
    const pieces = (await mic.current?.stop().catch(() => [])) ?? [];
    if (!skip) given.current.pieces = pieces;
    await mic.current?.close();
    audioMode("speaker");
    await handIn(week);
  }

  /**
   * Hands the answer in. If that fails, the review stays where it is with the
   * answer kept, and can be tried again.
   */
  async function handIn(week: Week) {
    const mine = given.current;
    if (!mine) return;
    setPhase({ name: "thinking" });
    try {
      mine.said ??= await transcribeAll(mine.pieces, "satz");
      const result = await postJson<{ week: Week }>(
        "/api/week",
        { step: "abschliessen", start: chosen.current, answer: mine.said },
        { slow: true },
      );
      given.current = null;
      await close(result.week);
    } catch (error) {
      if (gone.current) return;
      const known = error instanceof ApiError ? error : null;
      setPhase({ name: "stuck", week, why: known?.unauthenticated ? "signedOut" : known?.offline ? "offline" : "failed" });
    }
  }

  /** Leaving in the middle: the review stays open and can be taken up again. */
  async function leave() {
    gone.current = true;
    unwatch.current?.();
    unwatch.current = null;
    hush.current?.();
    await mic.current?.close();
  }

  async function close(week: Week) {
    void mic.current?.close();
    audioMode("speaker");
    setPhase({ name: "done", week });
    await say(week.closing);
    awake.off();
  }

  if (phase.name === "telling" || phase.name === "listening") {
    const listening = phase.name === "listening";
    return (
      <main className={`page center ${stage.screen}`}>
        <button
          className={stage.stage}
          onClick={() => (listening ? answer(phase.week, false) : hush.current?.())}
          aria-label={listening ? "Ich bin fertig" : "Vorlesen überspringen"}
        >
          <p className={`fade-in ${listening ? stage.question : stage.line}`} aria-live="polite">
            {listening ? phase.week.question : phase.week.summary}
          </p>
          <Ear level={level} active={listening}>
            <Logo size="min(36vw, 9rem)" weave={listening ? "loop" : "none"} />
          </Ear>
          <p className="dim">
            {listening ? (
              <>
                <span className={stage.live}>Ich höre zu</span>
                Lass dir Zeit. Es geht von selbst weiter, wenn du nichts mehr sagst.
              </>
            ) : (
              "Tippe, um gleich zur Frage zu kommen."
            )}
          </p>
        </button>
        {listening && (
          <div className={stage.bar}>
            <button className="btn glass" onClick={() => answer(phase.week, true)}>
              Überspringen
            </button>
          </div>
        )}
        <Leave before={leave} />
      </main>
    );
  }

  if (phase.name === "thinking") {
    return (
      <main className={`page center ${stage.screen}`} aria-busy="true">
        <div className={stage.waiting}>
          <Logo size="min(40vw, 10rem)" weave="loop" />
          <p className="dim" role="status">
            Ich sehe mir deine Woche an …
          </p>
          <Later seconds={20}>
            <p className={`dim small fade-in ${stage.patience}`} role="status">
              Das dauert länger als sonst.
            </p>
          </Later>
        </div>
        <Leave before={leave} />
      </main>
    );
  }

  if (phase.name === "stuck") {
    const { week, why } = phase;
    return (
      <main className={`page center ${stage.screen}`}>
        <div className={`stack fade-in ${stage.guide}`}>
          <h2>{STUCK[why]}</h2>
          <p className="dim" role="status">
            {why === "signedOut"
              ? "Deine Antwort ist nur auf dieser Seite. Meldest du dich jetzt neu an, geht sie verloren, und du gibst sie danach noch einmal."
              : "Deine Antwort ist noch da. Versuch es gleich noch einmal, du musst nichts neu sagen."}
          </p>
          <p className="dim small">
            Beendest du jetzt, bleibt der Rückblick offen. Die Antwort gibst du dann beim nächsten Mal neu.
          </p>
        </div>
        <div className="stack" style={{ alignItems: "center" }}>
          <button className="btn btn-primary" onClick={() => handIn(week)}>
            Erneut versuchen
          </button>
          {why === "signedOut" && (
            <button className="btn btn-quiet" onClick={() => goToSignIn()}>
              Neu anmelden
            </button>
          )}
        </div>
        <Leave before={leave} />
      </main>
    );
  }

  return (
    <Sheet>
      <h1>Wochenrückblick</h1>

      {phase.name === "loading" && <p className="dim loading" role="status">Lädt …</p>}
      {phase.name === "failed" && <Failed>{phase.message}</Failed>}

      {phase.name === "open" && (
        <section className="card stack">
          <h2>{range(phase.start)}</h2>
          <p className="dim">
            Ein kurzes Gespräch von zwei, drei Minuten: Ich fasse deine Träume der Woche zusammen,
            nenne neue und wiederkehrende Traumzeichen und stelle dir eine Frage. Am Ende steht ein
            Traumzeichen für die nächste Woche.
          </p>
          <a href="/anleitung#woche" className={`${stage.how} ${stage.howStart}`}>
            Wie geht das?
          </a>
          <button className="btn btn-primary btn-wide" onClick={begin}>
            Rückblick beginnen
          </button>
        </section>
      )}

      {phase.name === "done" && <Review week={phase.week} />}

      {earlier.length > 0 && (
        <>
          <h2 style={{ marginTop: "1rem" }}>Frühere Wochen</h2>
          {earlier.map((week) => (
            <Review key={week.start} week={week} />
          ))}
        </>
      )}
    </Sheet>
  );
}
