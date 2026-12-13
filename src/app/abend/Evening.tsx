"use client";

import { useEffect, useRef, useState } from "react";
import { Ear } from "@/components/Ear";
import { Later, Leave } from "@/components/Leave";
import { Logo } from "@/components/Logo";
import stage from "@/components/Stage.module.css";
import { ApiError, goToSignIn, postJson } from "@/lib/client/api";
import { audioMode, chime, unlockAudio } from "@/lib/client/audio";
import { useAwake } from "@/lib/client/awake";
import { transcribeAll } from "@/lib/client/dreams";
import { Mic } from "@/lib/client/mic";
import { recordingSupported } from "@/lib/client/recorder";
import { cachedSettings } from "@/lib/client/settings";
import { whenQuiet } from "@/lib/client/quiet";
import { openVoice, runExercise, wait, type Run, type Voice } from "@/lib/client/voice";
import { clip, EXERCISES, readingSeconds } from "@/lib/clips";
import { nightDate } from "@/lib/dream";

/** The two things the evening asks about. */
type Topic = "tag" | "wunsch";

const QUESTIONS: Record<Topic, { clip: string; title: string; hint: string }> = {
  tag: {
    clip: "abend-rueckblick",
    title: "Was hat dich heute beschäftigt?",
    hint: "Ein Satz genügt.",
  },
  wunsch: {
    clip: "abend-wunsch",
    title: "Wovon möchtest du heute Nacht träumen?",
    hint: "Sag es, wie es dir einfällt.",
  },
};

type Plan = { intention: string; signs: string[]; saved: boolean };

/**
 * When an answer counts as finished without a tap: a few seconds of silence
 * after speaking. Whoever says nothing at all is not kept waiting for long.
 */
const ANSWER = { quiet: 4, unheard: 25, limit: 120 };
/** Seconds between the last word about the night and the exercise. */
const BEFORE_EXERCISE = 3;

type Phase =
  | { name: "intro" }
  | { name: "asking"; topic: Topic }
  | { name: "listening"; topic: Topic }
  | { name: "thinking" }
  | { name: "plan"; plan: Plan }
  /** `silent`: the voice is on, but this line could not be played. */
  | { name: "exercise"; plan: Plan; index: number; silent: boolean }
  | { name: "end"; plan: Plan }
  | { name: "blocked"; message: string };

/** When to set the alarm for a night practice: after about five hours of sleep. */
function alarmTime(): string {
  const at = new Date(Date.now() + (5 * 60 + 15) * 60 * 1000);
  at.setMinutes(Math.round(at.getMinutes() / 5) * 5, 0, 0);
  return at.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}

const listed = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} und ${names.at(-1)}`;

export function Evening() {
  const [phase, setPhase] = useState<Phase>({ name: "intro" });
  const awake = useAwake();
  const starting = useRef(false);
  const mic = useRef<Mic | null>(null);
  const voice = useRef<Voice | null>(null);
  /** Cuts short what the app is saying. */
  const hush = useRef<(() => void) | null>(null);
  const run = useRef<Run | null>(null);
  /** The day note is put into words while the next question is already asked. */
  const dayNote = useRef<Promise<string>>(Promise.resolve(""));
  /** Set when the page is left, so nothing starts speaking afterwards. */
  const gone = useRef(false);
  /** Set once the exercise has begun, so the plan is not read on over it. */
  const moved = useRef(false);
  /** The question being answered, and what calls off the watch for silence. */
  const open = useRef<{ topic: Topic; unwatch: () => void } | null>(null);
  /** The time to set the alarm for a night practice; known only on the device. */
  const [alarm, setAlarm] = useState("");
  // The page shell holds no time of day, so it is worked out after loading.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setAlarm(alarmTime()), []);
  const [level] = useState(() => () => mic.current?.level() ?? 0);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      open.current?.unwatch();
      hush.current?.();
      run.current?.stop();
      void mic.current?.close();
    };
  }, []);

  async function say(playback: Awaited<ReturnType<Voice["clip"]>>) {
    if (!playback) return;
    hush.current = playback.stop;
    await playback.done;
    hush.current = null;
  }

  /** Speaks a line; without a voice it stays on screen for as long as reading it takes. */
  async function tell(line: string) {
    const playback = (await voice.current?.text(line)) ?? null;
    if (gone.current || moved.current) return playback?.stop();
    await say(playback ?? wait(readingSeconds(line)));
  }

  async function ask(topic: Topic): Promise<void> {
    setPhase({ name: "asking", topic });
    const question = (await voice.current?.clip(QUESTIONS[topic].clip)) ?? null;
    await say(question);
    if (gone.current) return;
    try {
      await mic.current?.start();
    } catch {
      // Without a microphone the evening goes on without this answer.
      return topic === "tag" ? ask("wunsch") : finish("");
    }
    // With closed eyes, the voice falling silent is the cue to answer. Without a voice a tone is.
    if (!question) chime("listen");
    setPhase({ name: "listening", topic });
    // Nobody has to tap: once the answer is followed by silence, the evening goes on.
    // Unheard answers are still listened to; the microphone may just be too quiet to judge.
    open.current = {
      topic,
      unwatch: whenQuiet(() => mic.current?.level() ?? 0, ANSWER, () => void answer(topic, false)),
    };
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
    if (!recordingSupported()) {
      return setPhase({ name: "blocked", message: "Dieser Browser kann keinen Ton aufnehmen." });
    }
    mic.current = new Mic();
    try {
      await mic.current.open();
    } catch {
      return setPhase({
        name: "blocked",
        message: "Ohne Mikrofon geht es nicht. Bitte erlaube den Zugriff in den Einstellungen.",
      });
    }
    awake.on();
    voice.current = openVoice("abend", cachedSettings(), [
      QUESTIONS.tag.clip,
      QUESTIONS.wunsch.clip,
      ...EXERCISES.abend.map((step) => step.clip),
    ]);
    await ask("tag");
  }

  /** The person has finished answering, or skipped the question. */
  async function answer(topic: Topic, skip: boolean) {
    // A tap and the silence may both end the same answer; only the first counts.
    if (open.current?.topic !== topic) return;
    open.current.unwatch();
    open.current = null;
    const pieces = (await mic.current?.stop()) ?? [];
    const text = skip ? Promise.resolve("") : transcribeAll(pieces, "satz").catch(() => "");
    if (topic === "tag") {
      dayNote.current = text;
      return ask("wunsch");
    }
    setPhase({ name: "thinking" });
    await finish(await text);
  }

  /** Stores the evening and tells the person what to take into the night. */
  async function finish(wish: string): Promise<void> {
    setPhase({ name: "thinking" });
    // The microphone is done; with it closed, iOS plays the voice at full strength.
    await mic.current?.close();
    audioMode("speaker");

    let plan: Plan = { intention: "", signs: [], saved: false };
    try {
      const result = await postJson<{ intention: string; signs: string[] }>(
        "/api/evening",
        { date: nightDate(), dayNote: await dayNote.current, wish },
        { slow: true },
      );
      plan = { ...plan, ...result, saved: true };
    } catch (error) {
      if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
    }
    if (gone.current) return;
    setPhase({ name: "plan", plan });

    const lines = [
      plan.intention && `Dein Satz für heute Nacht: ${plan.intention}`,
      plan.signs.length > 0 && `Achte heute Nacht auf deine Traumzeichen: ${listed(plan.signs)}.`,
    ].filter((line): line is string => Boolean(line));
    for (const line of lines) {
      if (gone.current || moved.current) return;
      await tell(line);
    }
    // The exercise follows by itself, so the eyes can stay closed.
    if (gone.current || moved.current) return;
    await say(wait(lines.length > 0 ? BEFORE_EXERCISE : 6));
    if (document.visibilityState === "hidden") {
      // The app is in the background, where nothing can be heard: wait for the return.
      await new Promise<void>((resolve) => {
        const onShow = () => {
          if (document.visibilityState !== "visible") return;
          document.removeEventListener("visibilitychange", onShow);
          resolve();
        };
        document.addEventListener("visibilitychange", onShow);
      });
    }
    if (gone.current || moved.current) return;
    exercise(plan);
  }

  /** Leaving in the middle: the microphone closes, and nothing more is said. */
  async function leave() {
    gone.current = true;
    open.current?.unwatch();
    open.current = null;
    hush.current?.();
    await mic.current?.close();
  }

  /** The exercise ends early; the night begins all the same. */
  function endExercise(plan: Plan) {
    run.current?.stop();
    run.current = null;
    awake.off();
    setPhase({ name: "end", plan });
  }

  function exercise(plan: Plan) {
    moved.current = true;
    hush.current?.();
    // After a tap this also wakes the sound, should the system have paused it.
    unlockAudio("speaker");
    const current = runExercise(
      EXERCISES.abend,
      voice.current ?? openVoice("abend", cachedSettings(), []),
      (index) => setPhase({ name: "exercise", plan, index, silent: false }),
      (index) => setPhase({ name: "exercise", plan, index, silent: true }),
    );
    run.current = current;
    void current.done.then(() => {
      if (gone.current || run.current !== current) return;
      run.current = null;
      // The evening is over: let the phone lock itself.
      awake.off();
      setPhase({ name: "end", plan });
    });
  }

  if (phase.name === "intro") {
    return (
      <main className={`page center ${stage.screen}`} data-theme="abend">
        <div className={`stack fade-in ${stage.guide}`}>
          <h1>Guten Abend</h1>
          <p className="dim">
            Ein paar Minuten für die Nacht: ein Satz zum Tag, dein Wunschtraum, deine Traumzeichen
            und eine kurze Übung. Nach dem Start kannst du die Augen schließen: Du antwortest per
            Stimme, und wenn du nichts mehr sagst, geht es von selbst weiter.
          </p>
          {alarm && (
            <p className={stage.note}>
              <span className="dim small">Nachtübung geplant?</span>
              <br />
              Stell vorher den Wecker auf {alarm} Uhr, nach etwa fünf Stunden Schlaf. Ein- bis zweimal
              pro Woche genügt.
            </p>
          )}
        </div>
        <button className={stage.ring} onClick={begin}>
          <Logo size="min(50vw, 12rem)" />
          <span className={stage.ringLabel}>Beginnen</span>
        </button>
        <a href="/" className="btn btn-quiet">
          Zurück
        </a>
      </main>
    );
  }

  if (phase.name === "asking" || phase.name === "listening") {
    const { topic } = phase;
    const listening = phase.name === "listening";
    return (
      <main className={`page center ${stage.screen}`} data-theme="abend">
        <button
          className={stage.stage}
          onClick={() => (listening ? answer(topic, false) : hush.current?.())}
          aria-label={listening ? "Ich bin fertig" : "Gleich antworten"}
        >
          <p className={`fade-in ${stage.question}`} aria-live="polite">
            {QUESTIONS[topic].title}
          </p>
          <Ear level={level} active={listening}>
            <Logo size="min(44vw, 11rem)" weave={listening ? "loop" : "none"} />
          </Ear>
          <p className="dim">
            {listening ? (
              <>
                <span className={stage.live}>Ich höre zu</span>
                {QUESTIONS[topic].hint} Es geht von selbst weiter, wenn du nichts mehr sagst.
              </>
            ) : (
              "Tippe, um gleich zu antworten."
            )}
          </p>
        </button>
        {listening && (
          <div className={stage.bar}>
            <button className="btn glass" onClick={() => answer(topic, true)}>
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
      <main className={`page center ${stage.screen}`} data-theme="abend" aria-busy="true">
        <div className={stage.waiting}>
          <Logo size="min(40vw, 10rem)" weave="loop" />
          <p className="dim" role="status">
            Einen Moment …
          </p>
          <Later seconds={12}>
            <p className={`dim small fade-in ${stage.patience}`} role="status">
              Das dauert länger als sonst.
            </p>
          </Later>
        </div>
        <Leave before={leave} />
      </main>
    );
  }

  if (phase.name === "plan") {
    const { plan } = phase;
    return (
      <main className={`page center ${stage.screen}`} data-theme="abend">
        <div className={`stack fade-in ${stage.guide}`}>
          {plan.intention ? (
            <>
              <p className="dim small">Dein Satz für heute Nacht</p>
              <p className={stage.question}>{plan.intention}</p>
            </>
          ) : (
            <h2>Für heute Nacht</h2>
          )}
          {plan.signs.length > 0 && (
            <p className={stage.note}>
              <span className="dim small">Achte heute Nacht auf</span>
              <br />
              {listed(plan.signs)}
            </p>
          )}
          <p className="dim small">Die Übung beginnt gleich von selbst.</p>
          {!plan.saved && (
            <p className="dim small" role="status">
              Gerade gibt es keine Verbindung. Heute Abend wurde nichts gespeichert, die Übung geht trotzdem.
            </p>
          )}
        </div>
        <div className="stack" style={{ alignItems: "center" }}>
          <button className="btn btn-primary" onClick={() => exercise(plan)}>
            Gleich zur Übung
          </button>
          <a href="/" className="btn btn-quiet">
            Ohne Übung schließen
          </a>
        </div>
      </main>
    );
  }

  if (phase.name === "exercise") {
    const step = EXERCISES.abend[phase.index];
    return (
      <main className={`page center ${stage.screen}`} data-theme="nacht">
        <button className={stage.stage} onClick={() => run.current?.skip()} aria-label="Weiter">
          <p key={step.clip} className={`fade-in ${stage.line}`} aria-live="polite">
            {clip(step.clip).text}
          </p>
          <Logo size="min(30vw, 7rem)" />
          <p className="dim small">
            {phase.silent
              ? "Der Ton ist gerade nicht zu hören. Tippe einmal auf den Bildschirm."
              : "Schließ die Augen. Es geht von selbst weiter."}
          </p>
        </button>
        <Leave to={() => endExercise(phase.plan)} />
      </main>
    );
  }

  if (phase.name === "end") {
    return (
      <main className={`page center ${stage.screen}`} data-theme="nacht">
        <div className={`stack fade-in ${stage.guide}`}>
          <h1>Gute Nacht</h1>
          {phase.plan.intention && <p className="dim">{phase.plan.intention}</p>}
          <p className="dim small">Leg das Handy weg. Der Bildschirm geht gleich von selbst aus.</p>
        </div>
        <a href="/" className="btn btn-quiet">
          Schließen
        </a>
      </main>
    );
  }

  return (
    <main className={`page center ${stage.screen}`} data-theme="abend">
      <div className={`stack fade-in ${stage.guide}`}>
        <h2>Aufnahme nicht möglich</h2>
        <p className="dim">{phase.message}</p>
      </div>
      <a href="/" className="btn btn-primary">
        Zur Startseite
      </a>
    </main>
  );
}
