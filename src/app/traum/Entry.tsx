"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { DreamCard } from "@/components/DreamCard";
import { DreamPicture } from "@/components/DreamPicture";
import { Interpretation } from "@/components/Interpretation";
import { DeleteButton } from "@/components/DeleteButton";
import { EditDream } from "@/components/EditDream";
import { ApiError, deleteJson, getJson, goToSignIn, postJson } from "@/lib/client/api";
import { goBackTo } from "@/lib/client/back";
import { forget, keep, kept } from "@/lib/client/kept";
import { useSwipeSideways } from "@/lib/client/swipe";
import { isNightNote, isUnwritten, type Dream } from "@/lib/dream";
import { Sheet } from "@/components/Sheet";
import { Failed } from "@/components/Failed";
import { Fold } from "@/components/Fold";
import styles from "./Entry.module.css";

type State = { name: "loading" | "missing" | "failed" } | { name: "ready"; dream: Dream };

/** Where an entry is opened from, besides the diary: closing leads back there. */
const OPENED_FROM = { "/": "", "/logbuch": "Logbuch" };

/**
 * One dream in full, including what was originally said. A swipe to the side
 * turns to the next entry of the diary: to the left the older one, to the
 * right the newer one.
 */
export function Entry() {
  const [state, setState] = useState<State>({ name: "loading" });
  const [writing, setWriting] = useState<"" | "busy" | "failed">("");
  /** Corrected by hand right now. */
  const [editing, setEditing] = useState(false);
  const editingNow = useRef(false);
  useEffect(() => {
    editingNow.current = editing;
  }, [editing]);
  /** What was said has been corrected: the entry may be written from it afresh. */
  const [retell, setRetell] = useState(false);
  /** The dream whose lucidity was set by hand here: writing afresh keeps it. */
  const [lucidByHand, setLucidByHand] = useState("");
  /** The diary, newest first: what there is to turn to. */
  const [all, setAll] = useState<Dream[]>([]);
  const pages = useRef<HTMLDivElement>(null);

  const show = (dream: Dream) => {
    setState({ name: "ready", dream });
    setAll((list) => list.map((other) => (other.id === dream.id ? dream : other)));
  };

  /** Shows the dream as it is stored now, unless another one is on the page by then. */
  const refresh = (id: string) =>
    getJson<{ dream: Dream }>(`/api/dreams?id=${encodeURIComponent(id || "-")}`).then(({ dream }) => {
      setState((now) => (now.name === "ready" && now.dream.id !== dream.id ? now : { name: "ready", dream }));
      setAll((list) => list.map((other) => (other.id === dream.id ? dream : other)));
    });

  useEffect(() => {
    // The ID is read here rather than from the route, so this page stays one
    // static shell that also opens from the offline cache.
    const id = new URLSearchParams(window.location.search).get("id") ?? "";
    // The diary as it was last shown: the entry is there at once, and so are its neighbours.
    const list = kept<{ dreams: Dream[] }>("traeume")?.dreams ?? [];
    const known = list.find((dream) => dream.id === id);
    /* The device's memory is only known after loading: the page shell holds no dreams. */
    /* eslint-disable react-hooks/set-state-in-effect */
    setAll(list);
    if (known) setState({ name: "ready", dream: known });
    /* eslint-enable react-hooks/set-state-in-effect */
    refresh(id).catch((error) => {
      if (error instanceof ApiError && error.unauthenticated) {
        // Never away from what is being corrected: saving it says that the sign-in has ended.
        return editingNow.current ? undefined : goToSignIn();
      }
      if (error instanceof ApiError && error.status === 404) return setState({ name: "missing" });
      // What the diary last showed is better than nothing.
      if (!known) setState({ name: "failed" });
    });
    // Opened from somewhere else than the diary: the neighbours are an extra.
    if (!known) {
      getJson<{ dreams: Dream[] }>("/api/dreams")
        .then(({ dreams }) => setAll(dreams))
        .catch(() => undefined);
    }
  }, []);

  async function write(id: string) {
    setWriting("busy");
    try {
      const keepLucid = lucidByHand === id;
      show((await postJson<{ dream: Dream }>("/api/dreams/complete", { id, keepLucid }, { slow: true })).dream);
      forget("traeume");
      setWriting("");
      setRetell(false);
    } catch {
      setWriting("failed");
    }
  }

  async function remove(id: string, what: string) {
    await deleteJson(`/api/dreams?id=${id}`).catch((error) => {
      // Already gone: nothing left to do.
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    });
    forget("traeume");
    keep("geloescht", { id, what });
    goBackTo("/traeume");
  }

  const dream = state.name === "ready" ? state.dream : null;
  const note = dream ? isNightNote(dream) : false;
  const at = dream ? all.findIndex((other) => other.id === dream.id) : -1;
  /** The entry one step on: 1 is the older one, -1 the newer one. */
  const beside = (step: 1 | -1) => (at < 0 ? undefined : all[at + step]);

  useSwipeSideways(
    pages,
    // While correcting, a sideways drag belongs to the text.
    (step) => !editing && Boolean(beside(step)),
    (step) => {
      const next = beside(step);
      if (!next) return;
      // The address follows, so that a reload shows the same entry; it is no step in the history.
      window.history.replaceState(window.history.state, "", `/traum?id=${next.id}`);
      setWriting("");
      setRetell(false);
      setState({ name: "ready", dream: next });
      window.scrollTo(0, 0);
      void refresh(next.id).catch(() => undefined);
    },
  );

  return (
    <Sheet parent="/traeume" parentName="Tagebuch" from={OPENED_FROM} className={styles.turns}>
      <h1 className="sr-only">Traum</h1>
      {state.name === "loading" && <p className="dim loading" role="status">Lädt …</p>}
      {state.name === "missing" && <p className="dim">Dieser Traum wurde nicht gefunden.</p>}
      {state.name === "failed" && <Failed>Der Traum konnte nicht geladen werden.</Failed>}

      {dream && (
        <div ref={pages} className="stack">
          {/* Whatever was open or half done belongs to the entry that was on the page. */}
          <Fragment key={dream.id}>
          {editing ? (
            <EditDream
              dream={dream}
              onCancel={() => setEditing(false)}
              onSaved={(saved, changed) => {
                show(saved);
                forget("traeume");
                setEditing(false);
                if (changed.lucid) setLucidByHand(saved.id);
                setRetell(changed.told && !isUnwritten(saved));
                window.scrollTo(0, 0);
              }}
            />
          ) : (
          <>
          {retell && (
            <section className="card stack">
              <h2>Neu schreiben?</h2>
              <p className="dim">
                Du hast geändert, was du erzählt hast. Die App kann Titel, Zusammenfassung und Stichworte daraus neu
                schreiben. Deutung und Bild bleiben.
              </p>
              <button className="btn btn-primary btn-wide" disabled={writing === "busy"} onClick={() => write(dream.id)}>
                {writing === "busy" ? "Schreibe den Eintrag …" : "Eintrag neu schreiben"}
              </button>
              <button className="btn btn-quiet" disabled={writing === "busy"} onClick={() => setRetell(false)}>
                So lassen
              </button>
              {writing === "failed" && (
                <p className="small error" role="alert">
                  Das hat gerade nicht geklappt. Versuch es später noch einmal.
                </p>
              )}
            </section>
          )}

          <DreamCard
            dream={dream}
            picture={note ? undefined : <DreamPicture dream={dream} controls onDream={show} />}
          />

          {note && (
            <a href="/morgen" className="btn btn-primary btn-wide">
              Traum jetzt erzählen
            </a>
          )}

          {isUnwritten(dream) && (
            <section className="card stack">
              <h2>Noch nicht ausformuliert</h2>
              <p className="dim">
                Dieser Traum wurde so gespeichert, wie du ihn erzählt hast. Zusammenfassung und
                Stichworte fehlen noch.
              </p>
              <button className="btn btn-primary btn-wide" disabled={writing === "busy"} onClick={() => write(dream.id)}>
                {writing === "busy" ? "Schreibe den Eintrag …" : "Eintrag ausformulieren"}
              </button>
              {writing === "failed" && (
                <p className="small error" role="alert">
                  Das hat gerade nicht geklappt. Versuch es später noch einmal.
                </p>
              )}
            </section>
          )}

          {!note && !isUnwritten(dream) && <Interpretation dream={dream} onDream={show} />}

          {dream.nightNote && !note && (
            <section className="card stack">
              <h2>Nachtnotiz</h2>
              <p className="dim">{dream.nightNote}</p>
            </section>
          )}
          {dream.transcript && (
            <section className="card stack">
              <h2>Was du erzählt hast</h2>
              <Fold text={dream.transcript} className="dim" />
            </section>
          )}

          {!note && (
            <button
              className="btn btn-quiet"
              onClick={() => {
                setRetell(false);
                setEditing(true);
                window.scrollTo(0, 0);
              }}
            >
              Eintrag korrigieren
            </button>
          )}

          <DeleteButton
            className={styles.delete}
            label={note ? "Nachtnotiz löschen" : "Eintrag löschen"}
            onDelete={() => remove(dream.id, note ? "Nachtnotiz" : `„${dream.title || "Traum"}“`)}
          />

          {all.length > 1 && at >= 0 && (
            <p className={`dim small ${styles.where}`}>
              Eintrag {all.length - at} von {all.length} · Seitwärts wischen blättert
            </p>
          )}
          </>
          )}
          </Fragment>
        </div>
      )}
    </Sheet>
  );
}
