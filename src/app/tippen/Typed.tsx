"use client";

import { useEffect, useRef, useState } from "react";
import { BackAsleep } from "@/components/BackAsleep";
import { DreamCard } from "@/components/DreamCard";
import { DreamPicture } from "@/components/DreamPicture";
import { Interpretation } from "@/components/Interpretation";
import { Logo } from "@/components/Logo";
import { Sheet } from "@/components/Sheet";
import stage from "@/components/Stage.module.css";
import { ApiError, getJson, goToSignIn, postJson } from "@/lib/client/api";
import { useDarkHours } from "@/lib/client/clock";
import { saveDream, type SavedDream } from "@/lib/client/dreams";
import { formatDate, localDate, type FollowUp } from "@/lib/dream";
import { clearDraft, loadDraft, storeDraft, type Draft } from "./draft";

type Context = { nightNote: string; intention: string; askBackAsleep: boolean };
const NO_CONTEXT: Context = { nightNote: "", intention: "", askBackAsleep: false };

/** At most this many questions, as when telling the dream aloud. */
const QUESTIONS = 3;

type Phase =
  | { name: "telling" }
  | { name: "asking"; question: string }
  | { name: "thinking" }
  | { name: "writing" }
  | { name: "failed"; offline: boolean }
  | { name: "done"; saved: SavedDream };

const fresh = (): Draft => ({ id: crypto.randomUUID(), date: localDate(), transcript: "", followUps: [], question: "" });

/**
 * The morning in writing: for when speaking is not possible. The dream is
 * typed, a few questions are answered or skipped, and the entry is written as
 * after telling it. Until it is saved, what was typed stays on the device.
 */
export function Typed() {
  const theme = useDarkHours() ? "nacht" : undefined;
  const [context, setContext] = useState<Context>(NO_CONTEXT);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [phase, setPhase] = useState<Phase>({ name: "telling" });
  const [answer, setAnswer] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // A draft not saved yet carries on where it was left; the device's storage is only known here.
    const kept = loadDraft();
    /* eslint-disable react-hooks/set-state-in-effect */
    const start = kept ?? fresh();
    setDraft(start);
    if (kept?.question) {
      setAnswer(kept.answer ?? "");
      setPhase({ name: "asking", question: kept.question });
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    // What is known about the night of the draft, which may be an earlier one.
    getJson<Context>(`/api/morning/context?date=${start.date}`)
      .then(setContext)
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) goToSignIn();
      });
  }, []);

  useEffect(() => {
    if (draft) storeDraft({ ...draft, answer: draft.question ? answer : "" });
  }, [draft, answer]);

  useEffect(() => {
    field.current?.focus();
  }, [phase.name]);

  async function ask(now: Draft) {
    if (now.followUps.length >= QUESTIONS) return write(now);
    setPhase({ name: "thinking" });
    let question: string | null = null;
    try {
      ({ question } = await postJson<{ question: string | null }>("/api/morning/question", {
        transcript: now.transcript,
        followUps: now.followUps,
        nightNote: context.nightNote,
      }));
    } catch (error) {
      if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
      // Without questions the entry can still be written.
    }
    if (!question) return write(now);
    setAnswer("");
    setDraft({ ...now, question });
    setPhase({ name: "asking", question });
  }

  async function write(now: Draft) {
    setDraft({ ...now, question: "" });
    setPhase({ name: "writing" });
    try {
      const saved = await saveDream({
        id: now.id,
        date: now.date,
        transcript: now.transcript.trim(),
        followUps: now.followUps,
        source: "morgen",
      });
      clearDraft();
      setPhase({ name: "done", saved });
    } catch (error) {
      if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
      setPhase({ name: "failed", offline: error instanceof ApiError && error.offline });
    }
  }

  if (!draft) return <main className={`page center ${stage.screen}`} data-theme={theme} aria-busy="true" />;

  if (phase.name === "telling") {
    return (
      <Sheet theme={theme}>
        <form
          className="stack fade-in"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.transcript.trim()) void ask(draft);
          }}
        >
          <h1>Traum tippen</h1>
          <EarlierDay date={draft.date} />
          {context.nightNote && (
            <p className={stage.note}>
              <span className="dim small">{draft.date === localDate() ? "Heute Nacht notiert" : "In der Nacht notiert"}</span>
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
          <label htmlFor="traum" className="dim">
            Schreib auf, was dir einfällt. Auch Bruchstücke zählen.
          </label>
          <textarea
            id="traum"
            ref={field}
            className="field"
            style={{ minHeight: "14rem" }}
            value={draft.transcript}
            onChange={(event) => setDraft({ ...draft, transcript: event.target.value })}
          />
          <button className="btn btn-primary btn-wide" disabled={!draft.transcript.trim()}>
            Weiter
          </button>
          <a href="/morgen" className="btn btn-quiet">
            Lieber erzählen
          </a>
        </form>
      </Sheet>
    );
  }

  if (phase.name === "asking") {
    const answered = (followUp: FollowUp) => ({ ...draft, followUps: [...draft.followUps, followUp], question: "" });
    return (
      <Sheet theme={theme}>
        <form
          className="stack fade-in"
          onSubmit={(event) => {
            event.preventDefault();
            if (answer.trim()) void ask(answered({ question: phase.question, answer: answer.trim() }));
          }}
        >
          <EarlierDay date={draft.date} />
          <p className={`dim small`}>
            Rückfrage {draft.followUps.length + 1} von höchstens {QUESTIONS}
          </p>
          <label htmlFor="antwort">
            <h1 className={stage.question}>{phase.question}</h1>
          </label>
          <textarea
            id="antwort"
            ref={field}
            className="field"
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
          />
          <button className="btn btn-primary btn-wide" disabled={!answer.trim()}>
            Antworten
          </button>
          {/* As when speaking: no answer means there is nothing more to tell. */}
          <button type="button" className="btn btn-quiet" onClick={() => void write(draft)}>
            Überspringen und Eintrag schreiben
          </button>
        </form>
      </Sheet>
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
        </div>
      </main>
    );
  }

  if (phase.name === "failed") {
    return (
      <Sheet className={`center ${stage.screen}`} theme={theme}>
        <div className={`stack fade-in ${stage.guide}`}>
          <h2>Noch nicht gespeichert</h2>
          <p className="dim">
            {phase.offline
              ? "Gerade gibt es keine Verbindung. Dein Text bleibt auf dem Handy; versuch es gleich noch einmal."
              : "Beim Speichern ist etwas schiefgegangen. Dein Text bleibt auf dem Handy; versuch es gleich noch einmal."}
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => void write(draft)}>
          Erneut versuchen
        </button>
      </Sheet>
    );
  }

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
            Der Eintrag konnte noch nicht ausformuliert werden. Was du geschrieben hast, ist vollständig gespeichert. Im
            Tagebuch kannst du ihn später ausformulieren lassen.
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

/** Says so when the draft is left over from an earlier morning: it is saved for that one. */
function EarlierDay({ date }: { date: string }) {
  if (date === localDate()) return null;
  return <p className="dim small">Noch nicht gespeichert: dein Traum vom {formatDate(date)}.</p>;
}
