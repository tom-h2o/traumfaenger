"use client";

import { useEffect, useState } from "react";
import { DreamCard } from "@/components/DreamCard";
import { DreamPicture } from "@/components/DreamPicture";
import { Interpretation } from "@/components/Interpretation";
import { DeleteButton } from "@/components/DeleteButton";
import { ApiError, deleteJson, getJson, goToSignIn, postJson } from "@/lib/client/api";
import { forget, keep } from "@/lib/client/kept";
import { isNightNote, isUnwritten, type Dream } from "@/lib/dream";
import { Sheet } from "@/components/Sheet";
import { Failed } from "@/components/Failed";

type State = { name: "loading" | "missing" | "failed" } | { name: "ready"; dream: Dream };

/** One dream in full, including what was originally said. */
export function Entry() {
  const [state, setState] = useState<State>({ name: "loading" });
  const [writing, setWriting] = useState<"" | "busy" | "failed">("");

  useEffect(() => {
    // The ID is read here rather than from the route, so this page stays one
    // static shell that also opens from the offline cache.
    const id = new URLSearchParams(window.location.search).get("id") ?? "";
    getJson<{ dream: Dream }>(`/api/dreams?id=${encodeURIComponent(id || "-")}`)
      .then(({ dream }) => setState({ name: "ready", dream }))
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
        setState({ name: error instanceof ApiError && error.status === 404 ? "missing" : "failed" });
      });
  }, []);

  const show = (dream: Dream) => setState({ name: "ready", dream });

  async function write(id: string) {
    setWriting("busy");
    try {
      show((await postJson<{ dream: Dream }>("/api/dreams/complete", { id }, { slow: true })).dream);
      setWriting("");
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
    keep("geloescht", what);
    // A full page load on purpose: pages are opened from the offline cache.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/traeume");
  }

  const dream = state.name === "ready" ? state.dream : null;
  const note = dream ? isNightNote(dream) : false;

  return (
    <Sheet parent="/traeume" parentName="Übersicht">
      <h1 className="sr-only">Traum</h1>
      {state.name === "loading" && <p className="dim loading" role="status">Lädt …</p>}
      {state.name === "missing" && <p className="dim">Dieser Traum wurde nicht gefunden.</p>}
      {state.name === "failed" && <Failed>Der Traum konnte nicht geladen werden.</Failed>}

      {dream && (
        <>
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
            <section className="glass card stack">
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
            <section className="glass card stack">
              <h2>Nachtnotiz</h2>
              <p className="dim">{dream.nightNote}</p>
            </section>
          )}
          {dream.transcript && (
            <section className="glass card stack">
              <h2>Was du erzählt hast</h2>
              <p className="dim" style={{ whiteSpace: "pre-wrap" }}>
                {dream.transcript}
              </p>
            </section>
          )}

          <DeleteButton
            label={note ? "Nachtnotiz löschen" : "Eintrag löschen"}
            onDelete={() => remove(dream.id, note ? "Nachtnotiz" : `„${dream.title || "Traum"}“`)}
          />
        </>
      )}
    </Sheet>
  );
}
