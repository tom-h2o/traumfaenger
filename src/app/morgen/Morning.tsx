"use client";

import { useEffect, useRef, useState } from "react";
import { BackAsleep } from "@/components/BackAsleep";
import { DreamCard } from "@/components/DreamCard";
import { DreamPicture } from "@/components/DreamPicture";
import { Ear } from "@/components/Ear";
import { Interpretation } from "@/components/Interpretation";
import { Later, Leave } from "@/components/Leave";
import { Logo } from "@/components/Logo";
import stage from "@/components/Stage.module.css";
import { ApiError, getJson, goToSignIn, postJson } from "@/lib/client/api";
import { audioMode, chime, keepClipsReady, unlockAudio } from "@/lib/client/audio";
import { useAwake } from "@/lib/client/awake";
import { saveDream, transcribe, type SavedDream } from "@/lib/client/dreams";
import { enqueue, leaveOut, removeDream } from "@/lib/client/queue";
import { withoutSilentTail } from "@/lib/client/heard";
import { listenForSpeech, whenQuiet, type Verdict } from "@/lib/client/quiet";
import { Recorder, recordingSupported } from "@/lib/client/recorder";
import { cachedSettings, currentSettings } from "@/lib/client/settings";
import { openVoice, type Voice } from "@/lib/client/voice";
import { clip } from "@/lib/clips";
import { localDate, type FollowUp } from "@/lib/dream";
import { Sheet } from "@/components/Sheet";
import { useDarkHours } from "@/lib/client/clock";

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
  | { name: "kept"; why: "offline" | "signedOut" | "failed" }
  | { name: "silence" }
  | { name: "blocked"; message: string };

/**
 * When the telling counts as finished without a tap, in seconds. Remembering a
 * dream takes pauses, so the silence has to last longer than after an answer.
 * Whoever speaks again while the words are being checked is still heard. The watch for silence
 * only goes by loudness; before anything ends, the recording is checked for
 * words (see `advance`).
 *
 * `unheard`: with no clear speech noticed for this long, the words are checked anyway.
 * `restless`: the same when the sound never settles, as with snoring in the room.
 * `checking`: how often they are checked once the watch has proved deaf.
 * `limit`: then it ends in any case, so the microphone never stays open for hours.
 */
const TELLING = { quiet: 8, unheard: 60, restless: 60, limit: 1200, heard: 1.5, checking: 30 };
/** An answer to a question is shorter, and so is the wait after it. */
const ANSWERING = { quiet: 6, unheard: 40, restless: 30, limit: 180, heard: 1, checking: 12 };
/** Fewer words than this, where the watch noticed no speech, may be a mishearing. */
const CLEAR_WORDS = 3;

/** Why a telling is not an entry yet. Either way it is safe on the device. */
const KEPT = {
  offline:
    "Gerade gibt es keine Verbindung. Die Aufnahme liegt auf deinem Handy und wird zum Eintrag, sobald du die App mit Verbindung wieder öffnest.",
  signedOut:
    "Deine Anmeldung ist abgelaufen. Die Aufnahme liegt auf deinem Handy und wird zum Eintrag, sobald du wieder angemeldet bist.",
  failed:
    "Beim Verarbeiten ist etwas schiefgegangen. Die Aufnahme liegt auf deinem Handy und wird beim nächsten Öffnen erneut verarbeitet.",
};

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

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
  /** Where each piece stands among the recordings kept on the device. */
  orders: WeakMap<Blob, number>;
  /** Resolves when every piece so far is stored on the device. */
  stored: Promise<unknown>;
  transcript: string;
  followUps: FollowUp[];
  /** Cuts short what the app is saying, while it speaks. */
  hush: (() => void) | null;
  /** Calls off the watch for silence, while the app listens. */
  unwatch: (() => void) | null;
  /** What each piece says, looked up once. */
  texts: Map<Blob, Promise<string>>;
  /** How many of the pieces have been checked for words already. */
  checked: number;
  /** When listening began, in milliseconds. */
  since: number;
  /** Counts up whenever a tap or a pause takes over, so a check in flight steps back. */
  turn: number;
  /** True from the moment listening has ended until it starts again. */
  busy: boolean;
  /** The watch for silence noticed nothing although words were spoken. */
  deaf: boolean;
};

/** What the given pieces say, in order. Each piece is sent for recognition only once. */
async function textOf(current: Session, pieces: Blob[]): Promise<string> {
  const texts: string[] = [];
  for (const piece of pieces) {
    let text = current.texts.get(piece);
    if (!text) {
      text = transcribe(piece);
      current.texts.set(piece, text);
      // A failed lookup may be tried again.
      text.catch(() => current.texts.delete(piece));
    }
    texts.push(await text);
  }
  return texts.filter(Boolean).join(" ");
}

export function Morning() {
  const [phase, setPhase] = useState<Phase>({ name: "intro" });
  // Before it gets light, the dream is told on the night's dark screen.
  const theme = useDarkHours() ? "nacht" : undefined;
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
  const awake = useAwake();
  const starting = useRef(false);

  // What the night left behind. Without a connection the morning works without it.
  useEffect(() => {
    getJson<Context>(`/api/morning/context?date=${localDate()}`)
      .then(setContext)
      .catch((error) => {
        // Never away from a telling that has begun: it is kept, and signing in can wait.
        const begun = starting.current || session.current !== null || phaseRef.current.name !== "intro";
        if (error instanceof ApiError && error.unauthenticated && !begun) goToSignIn();
      });
    // Keep the settings fresh on this device; they decide whether the morning speaks.
    // The announcement must be there the moment recording starts, so fetch it now.
    void currentSettings()
      .then((settings) => {
        if (settings.speech.morgen && settings.briefing) return keepClipsReady(["morgenansage"]);
      })
      .catch(() => undefined);
  }, []);

  /**
   * Watches for the end of the telling, so that nobody has to open their eyes.
   * Its verdict is only a guess; `advance` checks it against the words.
   * `spoken`: this watch goes on from one that already heard speech, so the
   * silence alone ends it. Without that, whoever finishes right after a check
   * would have to wait as long as somebody who has not said anything yet.
   */
  function watch(current: Session, question: string | null, spoken = false) {
    const base = question === null ? TELLING : ANSWERING;
    const listened = (Date.now() - current.since) / 1000;
    current.unwatch?.();
    current.unwatch = whenQuiet(
      () => current.recorder.level(),
      {
        ...base,
        heard: spoken ? 0 : base.heard,
        unheard: current.deaf ? base.checking : base.unheard,
        limit: Math.max(1, base.limit - listened),
      },
      (verdict) => void advance(false, verdict),
    );
  }

  function record(current: Session, question: string | null) {
    current.pieces = [];
    current.checked = 0;
    current.since = Date.now();
    current.busy = false;
    current.recorder.start((audio) => {
      const order = current.order++;
      current.pieces.push(audio);
      current.orders.set(audio, order);
      current.stored = current.stored.then(() =>
        enqueue({
          dreamId: current.dreamId,
          date: current.date,
          order,
          question: question ?? "",
          source: "morgen",
          audio,
        }),
      );
    });
    watch(current, question);
  }

  async function end(current: Session) {
    session.current = null;
    current.hush?.();
    current.unwatch?.();
    current.unwatch = null;
    await current.recorder.close();
    awake.off();
    // With the microphone closed, iOS would mute the closing tone again.
    audioMode("speaker");
  }

  /**
   * Leaving in the middle: what is being recorded is handed to the device
   * first, so it becomes an entry the next time the start page opens.
   */
  async function leave() {
    const current = session.current;
    if (!current) return;
    // A check of the words that is under way steps back.
    current.turn++;
    current.busy = true;
    current.hush?.();
    current.unwatch?.();
    current.unwatch = null;
    await current.recorder.stop().catch(() => undefined);
    await current.stored.catch(() => undefined);
    await end(current);
  }

  async function fail(current: Session, error: unknown) {
    await end(current);
    await current.stored.catch(() => undefined);
    chime("problem");
    const known = error instanceof ApiError ? error : null;
    setPhase({ name: "kept", why: known?.unauthenticated ? "signedOut" : known?.offline ? "offline" : "failed" });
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
    const recorder = new Recorder();
    try {
      await recorder.open();
    } catch {
      return setPhase({
        name: "blocked",
        message: "Ohne Mikrofon geht es nicht. Erlaube es in den Einstellungen des iPhones unter Safari › Mikrofon, nicht in der App.",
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
      orders: new WeakMap(),
      stored: Promise.resolve(),
      transcript: "",
      followUps: [],
      hush: null,
      unwatch: null,
      texts: new Map(),
      checked: 0,
      since: Date.now(),
      turn: 0,
      busy: false,
      deaf: false,
    };
    session.current = current;
    awake.on();
    // The announcement must never delay the recording: if it is not there
    // almost at once, the morning starts without it.
    const briefing = settings.briefing ? await current.voice.clip("morgenansage", 1, 2500) : null;
    if (session.current !== current) return briefing?.stop();
    await sayThenRecord(current, { name: "briefing" }, null, briefing);
  }

  /**
   * The watch for silence thinks the person has finished. It only goes by
   * loudness, so the words decide: recording goes on while what was said so far
   * is looked at. True when listening should really end.
   */
  async function finished(current: Session, question: string | null, verdict: Verdict, mine: () => boolean) {
    const base = question === null ? TELLING : ANSWERING;
    let all: string;
    let fresh: string;
    let again: boolean;
    const spokeAgain = listenForSpeech(() => current.recorder.level());
    try {
      await current.recorder.cut();
      const pieces = [...current.pieces];
      fresh = await textOf(current, pieces.slice(current.checked));
      all = await textOf(current, pieces);
      again = spokeAgain();
      if (!mine()) return false;
      current.checked = pieces.length;
    } catch {
      again = spokeAgain();
      if (!mine()) return false;
      // The words cannot be checked right now. Clear speech followed by silence
      // is taken at its word; anything less keeps listening.
      if (verdict.reason === "quiet" && verdict.heard && !again) return true;
      watch(current, question, verdict.heard);
      return false;
    }

    if (verdict.reason === "unsure" && words(fresh) >= CLEAR_WORDS) {
      // New words: the person is still telling. Where the watch noticed none
      // of them, it cannot hear this microphone, and from here on the words
      // alone decide, looked at every so often.
      if (!verdict.heard) current.deaf = true;
      watch(current, question, verdict.heard);
      return false;
    }
    const said = verdict.reason === "quiet" ? words(all) > 0 : words(all) >= CLEAR_WORDS;
    if (said && verdict.reason === "quiet" && again) {
      // It was only a pause: the person went on while the words were checked.
      watch(current, question, true);
      return false;
    }
    if (said) return true;
    // Only noise, or nothing yet. The dream may still be on its way; a question
    // waits its time for an answer and then counts as left open.
    const listened = (Date.now() - current.since) / 1000;
    if (question !== null && listened >= base.unheard) return true;
    watch(current, question);
    return false;
  }

  /**
   * Called when the person has finished speaking: by a tap, or with a `verdict`
   * when the watch for silence says so. Takes in what was said, then either
   * asks the next question or writes the entry.
   */
  async function advance(finish: boolean, verdict?: Verdict) {
    const current = session.current;
    const now = phaseRef.current;
    // A tap and the silence may both end the telling; only the first counts.
    if (!current || now.name !== "listening" || now.paused || current.busy) return;
    current.unwatch?.();
    current.unwatch = null;
    const turn = ++current.turn;
    const mine = () => session.current === current && current.turn === turn;

    if (verdict && verdict.reason !== "limit") {
      if (!(await finished(current, now.question, verdict, mine))) return;
    }

    current.busy = true;
    setPhase({ name: "thinking" });
    try {
      await current.recorder.stop();
      // Nobody tapped, so a tone says that the app has stopped listening. It
      // comes after the recording has ended and so stays out of it.
      if (verdict) chime("taken");
      // When the silence ended it, the last piece was recorded while the words
      // were being checked, after the person had already finished. If the
      // microphone heard nothing in it, it is left out: speech recognition
      // handed near silence may write sentences nobody said. Not after the
      // time limit, and not when the watch has proved it cannot hear this
      // microphone.
      const pieces =
        verdict && verdict.reason !== "limit" && !current.deaf
          ? withoutSilentTail(current.pieces, current.checked, (piece) => current.recorder.silent(piece))
          : current.pieces;
      // If the words cannot be read now, the recordings wait on the device and
      // are read later without this conversation: the piece is left out then too.
      const tail = current.pieces.at(-1);
      const tailOrder = tail && pieces.length < current.pieces.length ? current.orders.get(tail) : undefined;
      if (tailOrder !== undefined) {
        current.stored = current.stored.then(() => leaveOut(current.dreamId, tailOrder).catch(() => undefined));
      }
      const text = await textOf(current, pieces);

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
        let question: string | null = null;
        try {
          ({ question } = await postJson<{ question: string | null }>("/api/morning/question", {
            transcript: current.transcript,
            followUps: current.followUps,
            nightNote: contextRef.current.nightNote,
          }));
        } catch (error) {
          // Signed out, nothing can be saved either. Otherwise the dream is
          // worth more than a question about it: the entry is written without.
          if (error instanceof ApiError && error.unauthenticated) throw error;
        }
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
    current.checked = before.length;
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
      if (now.name !== "listening" || now.paused || current.busy) return;
      current.unwatch?.();
      current.unwatch = null;
      // A check of the words that is under way steps back.
      current.turn++;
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
    // Runs once, when the page is left; `end` only uses what stays the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase.name === "intro") {
    return (
      <Sheet className={`center ${stage.screen}`} theme={theme}>
        <div className={`stack fade-in ${stage.guide}`}>
          <h1>Guten Morgen</h1>
          <p className="dim">
            Bleib liegen und lass die Augen zu. Geh den Traum von hinten nach vorn durch und achte
            darauf, wie er sich angefühlt hat. Auch Bruchstücke zählen.
          </p>
          <div className={stage.links}>
            <a href="/anleitung#morgen" className={stage.how}>
              Wie geht das?
            </a>
            <a href="/tippen" className={stage.how}>
              Lieber tippen
            </a>
          </div>
          {context.nightNote && (
            <p className={stage.note}>
              <span className="dim small">Heute Nacht notiert</span>
              <br />
              {context.nightNote}
            </p>
          )}
          {context.intention && (
            <p className={stage.note}>
              <span className="dim small">Dein Vorsatz vom Abend</span>
              <br />
              {context.intention}
            </p>
          )}
        </div>
        <button className={stage.ring} onClick={begin}>
          <Logo size="min(56vw, 14rem, 28dvh)" />
          <span className={stage.ringLabel}>Aufnahme starten</span>
        </button>
      </Sheet>
    );
  }

  if (phase.name === "listening") {
    return (
      <main className={`page center ${stage.screen}`} data-theme={theme}>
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
        <Leave before={leave} />
      </main>
    );
  }

  if (phase.name === "briefing" || phase.name === "asking") {
    const briefing = phase.name === "briefing";
    return (
      <main className={`page center ${stage.screen}`} data-theme={theme}>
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
        <Leave before={leave} />
      </main>
    );
  }

  if (phase.name === "thinking" || phase.name === "writing") {
    return (
      <main className={`page center ${stage.screen}`} data-theme={theme} aria-busy="true">
        <div className={stage.waiting}>
          <Logo size="min(44vw, 11rem)" weave="loop" />
          <p className="dim" role="status">
            {phase.name === "thinking" ? "Einen Moment …" : "Ich schreibe deinen Eintrag …"}
          </p>
          <Later seconds={12}>
            <p className={`dim small fade-in ${stage.patience}`} role="status">
              Das dauert länger als sonst. Deine Aufnahme ist sicher: Wenn du jetzt beendest, wird sie
              später von selbst zum Eintrag.
            </p>
          </Later>
        </div>
        <Leave before={leave} />
      </main>
    );
  }

  if (phase.name === "done") {
    const { saved } = phase;
    const update = (dream: SavedDream["dream"]) => setPhase({ name: "done", saved: { ...saved, dream } });
    return (
      <Sheet theme={theme}>
        <div className="stack fade-in">
          <h1 className={stage.saved}>Dein Traum ist gespeichert</h1>
          <DreamCard
            dream={saved.dream}
            picture={<DreamPicture dream={saved.dream} drawing={saved.drawing} onDream={update} />}
          />
          {!saved.complete && (
            <p className="dim small">
              Der Eintrag konnte noch nicht ausformuliert werden. Was du erzählt hast, ist vollständig
              gespeichert. Im Tagebuch kannst du ihn später ausformulieren lassen.
            </p>
          )}
          {saved.complete && <Interpretation dream={saved.dream} onDream={update} />}
          {context.askBackAsleep && <BackAsleep date={saved.dream.date} />}
        </div>
        <a href="/traeume" className="btn btn-primary btn-wide">
          Zum Tagebuch
        </a>
      </Sheet>
    );
  }

  const message =
    phase.name === "kept"
      ? {
          title: "Deine Aufnahme ist sicher",
          text: KEPT[phase.why],
        }
      : phase.name === "silence"
        ? { title: "Ich habe nichts gehört", text: "Vielleicht war es zu leise. Versuch es gern noch einmal." }
        : { title: "Aufnahme nicht möglich", text: phase.message };

  return (
    <Sheet className={`center ${stage.screen}`} theme={theme}>
      <div className={`stack fade-in ${stage.guide}`}>
        <h2>{message.title}</h2>
        <p className="dim">{message.text}</p>
      </div>
      {phase.name === "kept" && phase.why === "signedOut" && (
        // The start page hands in what waits.
        <button className="btn btn-primary" onClick={() => goToSignIn("/")}>
          Anmelden
        </button>
      )}
      {phase.name !== "kept" && (
        <button className="btn btn-primary" onClick={() => setPhase({ name: "intro" })}>
          Noch einmal
        </button>
      )}
    </Sheet>
  );
}
