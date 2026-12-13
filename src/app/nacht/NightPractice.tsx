"use client";

import { useEffect, useRef, useState } from "react";
import { Ear } from "@/components/Ear";
import { Leave } from "@/components/Leave";
import { Logo } from "@/components/Logo";
import stage from "@/components/Stage.module.css";
import { postJson } from "@/lib/client/api";
import { audioMode, unlockAudio } from "@/lib/client/audio";
import { useAwake } from "@/lib/client/awake";
import { uploadOne } from "@/lib/client/dreams";
import { Mic } from "@/lib/client/mic";
import { enqueue } from "@/lib/client/queue";
import { whenQuiet } from "@/lib/client/quiet";
import { recordingSupported } from "@/lib/client/recorder";
import { cachedSettings } from "@/lib/client/settings";
import { openVoice, runExercise, type Run, type Voice } from "@/lib/client/voice";
import { clip, EXERCISES } from "@/lib/clips";
import { nightDate } from "@/lib/dream";
import type { Exercise } from "@/lib/settings";
import styles from "./Night.module.css";

type Phase =
  | { name: "intro" }
  | { name: "asking" }
  | { name: "listening" }
  /** `silent`: the voice is on, but this line could not be played. */
  | { name: "exercise"; kind: Exercise; index: number; silent: boolean }
  | { name: "end" };

const other = (kind: Exercise): Exercise => (kind === "MILD" ? "SSILD" : "MILD");
const QUESTION = "nacht-frage";
/**
 * When the dream counts as told without a tap. Half asleep, people speak
 * slowly and with long gaps, so the silence has to last.
 */
const TELLING = { quiet: 8, unheard: 40, limit: 300 };

/**
 * Wake back to bed: after the alarm, a short question about the dream just
 * left, then a guided exercise that grows quieter and ends in silence.
 */
export function NightPractice() {
  const [phase, setPhase] = useState<Phase>({ name: "intro" });
  // The exercise from the settings; a tap switches to the other one.
  const [kind, setKind] = useState<Exercise>("MILD");
  const awake = useAwake();
  const starting = useRef(false);
  const mic = useRef<Mic | null>(null);
  const voice = useRef<Voice | null>(null);
  const hush = useRef<(() => void) | null>(null);
  const run = useRef<Run | null>(null);
  const gone = useRef(false);
  /** Calls off the watch for silence while the dream is being told. */
  const unwatch = useRef<(() => void) | null>(null);
  /** The dream told tonight, and when its last piece is stored on the device. */
  const dream = useRef({ id: "", order: 0, stored: Promise.resolve() as Promise<unknown> });
  const [level] = useState(() => () => mic.current?.level() ?? 0);

  // The stored exercise is only known on the device, so it is applied after loading.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setKind(cachedSettings().exercise), []);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      unwatch.current?.();
      hush.current?.();
      run.current?.stop();
      void mic.current?.close();
    };
  }, []);

  function startExercise(which: Exercise) {
    run.current?.stop();
    void postJson("/api/nights", { date: nightDate(), exercise: which }).catch(() => undefined);
    const current = runExercise(
      EXERCISES[which],
      voice.current ?? openVoice("nacht", cachedSettings(), []),
      (index) => setPhase({ name: "exercise", kind: which, index, silent: false }),
      (index) => setPhase({ name: "exercise", kind: which, index, silent: true }),
    );
    run.current = current;
    void current.done.then(() => {
      // A stopped run was replaced by the other exercise, or ended by hand.
      if (gone.current || run.current !== current) return;
      finish();
    });
  }

  function finish() {
    run.current?.stop();
    run.current = null;
    // Done: the phone may lock itself now.
    awake.off();
    setPhase({ name: "end" });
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
    const settings = cachedSettings();
    voice.current = openVoice("nacht", settings, [
      QUESTION,
      ...EXERCISES.MILD.map((step) => step.clip),
      ...EXERCISES.SSILD.map((step) => step.clip),
    ]);

    mic.current = new Mic();
    try {
      if (!recordingSupported()) throw new Error("Keine Aufnahme möglich.");
      await mic.current.open();
    } catch {
      // Without a microphone there is no dream to record, but the exercise still helps.
      mic.current = null;
      audioMode("speaker");
      return startExercise(kind);
    }

    setPhase({ name: "asking" });
    const question = await voice.current.clip(QUESTION);
    if (question) {
      hush.current = question.stop;
      await question.done;
      hush.current = null;
    }
    if (gone.current) return;

    const current = { id: crypto.randomUUID(), order: 0, stored: Promise.resolve() as Promise<unknown> };
    dream.current = current;
    const date = nightDate();
    await mic.current.start((audio) => {
      current.stored = current.stored.then(() =>
        enqueue({ dreamId: current.id, date, order: current.order++, question: "", source: "nacht", audio }),
      );
    });
    setPhase({ name: "listening" });
    // Nobody has to open their eyes: once the telling is followed by silence, the
    // exercise begins. What the watch did not hear is still listened to afterwards.
    unwatch.current = whenQuiet(() => mic.current?.level() ?? 0, TELLING, () => void told());
  }

  /**
   * The dream is told, or there was none. Either way the exercise follows at
   * once. Nothing is thrown away here, whichever way it ended: half asleep, a
   * thumb finds the wrong button. A recording without words is dropped later,
   * when it is listened to.
   */
  async function told() {
    // A tap and the silence may both end the telling; only the first counts.
    if (!unwatch.current) return;
    unwatch.current();
    unwatch.current = null;
    const current = dream.current;
    await mic.current?.stop();
    await mic.current?.close();
    audioMode("speaker");
    startExercise(kind);

    // The entry is written while the exercise runs. If that fails, the
    // recording stays on the phone and is picked up at the next start.
    await current.stored;
    void uploadOne(current.id).catch(() => undefined);
  }

  /** Leaving in the middle: what was said so far is handed to the device first. */
  async function leave() {
    gone.current = true;
    unwatch.current?.();
    unwatch.current = null;
    hush.current?.();
    await mic.current?.stop();
    await dream.current.stored;
    await mic.current?.close();
  }

  function switchExercise() {
    const next = other(phase.name === "exercise" ? phase.kind : kind);
    setKind(next);
    if (phase.name === "exercise") startExercise(next);
  }

  if (phase.name === "intro") {
    return (
      <main className={`page center ${stage.screen}`} data-theme="nacht">
        <button className={stage.stage} onClick={begin} aria-label="Nachtübung beginnen">
          <Logo size="min(36vw, 9rem)" className={styles.dimLogo} />
          <p className={stage.prompt}>Tippe, um zu beginnen</p>
          <p className="dim small">
            Erst erzählst du leise, woran du dich erinnerst. Dann folgt die Übung {kind}.
          </p>
        </button>
        <div className={stage.bar}>
          <button className="btn glass" onClick={switchExercise}>
            Lieber {other(kind)}
          </button>
          <a href="/" className="btn btn-quiet">
            Zurück
          </a>
        </div>
      </main>
    );
  }

  if (phase.name === "asking" || phase.name === "listening") {
    const listening = phase.name === "listening";
    return (
      <main className={`page center ${stage.screen}`} data-theme="nacht">
        <button
          className={stage.stage}
          onClick={() => (listening ? told() : hush.current?.())}
          aria-label={listening ? "Ich bin fertig" : "Gleich erzählen"}
        >
          <p className={`fade-in ${stage.line}`}>An welchen Traum erinnerst du dich gerade?</p>
          <Ear level={level} active={listening}>
            <Logo size="min(36vw, 9rem)" className={styles.dimLogo} />
          </Ear>
          <p className="dim small">
            {listening
              ? "Erzähl leise. Wenn du nichts mehr sagst, beginnt die Übung von selbst."
              : "Tippe, um gleich zu erzählen."}
          </p>
        </button>
        {listening && (
          <div className={stage.bar}>
            <button className="btn glass" onClick={() => told()}>
              Weiter zur Übung
            </button>
          </div>
        )}
        <Leave before={leave} />
      </main>
    );
  }

  if (phase.name === "exercise") {
    const step = EXERCISES[phase.kind][phase.index];
    return (
      <main className={`page center ${stage.screen}`} data-theme="nacht">
        <div className={styles.quiet}>
          <p key={`${phase.kind}-${phase.index}`} className={`fade-in ${stage.line}`} aria-live="polite">
            {clip(step.clip).text}
          </p>
          <p className="dim small">Lass die Augen zu. Die Übung endet von selbst.</p>
          {phase.silent && (
            <p className="dim small">Der Ton ist gerade nicht zu hören. Tippe einmal auf den Bildschirm.</p>
          )}
        </div>
        <div className={stage.bar}>
          <button className="btn glass" onClick={switchExercise}>
            Zu {other(phase.kind)} wechseln
          </button>
        </div>
        <Leave to={finish} />
      </main>
    );
  }

  return (
    <main className={`page center ${stage.screen}`} data-theme="nacht">
      <div className={styles.fade}>
        <p className={stage.prompt}>Schlaf weiter.</p>
        <p className="dim small">Der Bildschirm geht gleich von selbst aus.</p>
      </div>
      <a href="/" className={`btn btn-quiet ${styles.fade}`}>
        Schließen
      </a>
    </main>
  );
}
