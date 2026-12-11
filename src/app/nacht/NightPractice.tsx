"use client";

import { useEffect, useRef, useState } from "react";
import { Ear } from "@/components/Ear";
import { Logo } from "@/components/Logo";
import stage from "@/components/Stage.module.css";
import { postJson } from "@/lib/client/api";
import { audioMode, unlockAudio } from "@/lib/client/audio";
import { useAwake } from "@/lib/client/awake";
import { uploadOne } from "@/lib/client/dreams";
import { Mic } from "@/lib/client/mic";
import { enqueue, removeDream } from "@/lib/client/queue";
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
  | { name: "exercise"; kind: Exercise; index: number }
  | { name: "end" };

const other = (kind: Exercise): Exercise => (kind === "MILD" ? "SSILD" : "MILD");
const QUESTION = "nacht-frage";

/**
 * Wake back to bed: after the alarm, a short question about the dream just
 * left, then a guided exercise that grows quieter and ends in silence.
 */
export function NightPractice() {
  const [phase, setPhase] = useState<Phase>({ name: "intro" });
  // The exercise from the settings; a tap switches to the other one.
  const [kind, setKind] = useState<Exercise>("MILD");
  const [missing, setMissing] = useState(false);
  const awake = useAwake();
  const mic = useRef<Mic | null>(null);
  const voice = useRef<Voice | null>(null);
  const hush = useRef<(() => void) | null>(null);
  const run = useRef<Run | null>(null);
  const gone = useRef(false);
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
      (index) => setPhase({ name: "exercise", kind: which, index }),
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

  async function begin() {
    // First thing in the tap, before anything waits: iOS allows sound only then.
    unlockAudio("conversation");
    awake.on();
    const settings = cachedSettings();
    voice.current = openVoice("nacht", settings, [
      QUESTION,
      ...EXERCISES.MILD.map((step) => step.clip),
      ...EXERCISES.SSILD.map((step) => step.clip),
    ]);
    void voice.current.missing().then((some) => !gone.current && setMissing(some));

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
  }

  /** The dream is told, or there was none. Either way the exercise follows at once. */
  async function told(nothing: boolean) {
    const current = dream.current;
    await mic.current?.stop();
    await mic.current?.close();
    audioMode("speaker");
    startExercise(kind);

    // The entry is written while the exercise runs. If that fails, the
    // recording stays on the phone and is picked up at the next start.
    await current.stored;
    if (nothing) await removeDream(current.id);
    else void uploadOne(current.id).catch(() => undefined);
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
          onClick={() => (listening ? told(false) : hush.current?.())}
          aria-label={listening ? "Ich bin fertig" : "Gleich erzählen"}
        >
          <p className={`fade-in ${stage.line}`}>An welchen Traum erinnerst du dich gerade?</p>
          <Ear level={level} active={listening}>
            <Logo size="min(36vw, 9rem)" className={styles.dimLogo} />
          </Ear>
          <p className="dim small">
            {listening ? "Erzähl leise. Tippe, wenn du fertig bist." : "Tippe, um gleich zu erzählen."}
          </p>
        </button>
        {listening && (
          <div className={stage.bar}>
            <button className="btn glass" onClick={() => told(true)}>
              Kein Traum
            </button>
          </div>
        )}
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
          {missing && (
            <p className="dim small">
              Für deine Stimme fehlen noch Audiotexte, deshalb bleibt manches stumm. Du erzeugst sie im
              Admin-Bereich.
            </p>
          )}
        </div>
        <div className={stage.bar}>
          <button className="btn glass" onClick={switchExercise}>
            Zu {other(phase.kind)} wechseln
          </button>
          <button className="btn btn-quiet" onClick={finish}>
            Beenden
          </button>
        </div>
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
