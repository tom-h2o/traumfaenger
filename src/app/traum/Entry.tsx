"use client";

import { useEffect, useState } from "react";
import { DreamCard } from "@/components/DreamCard";
import { ApiError, getJson, goToSignIn } from "@/lib/client/api";
import type { Dream } from "@/lib/dream";

type State = { name: "loading" } | { name: "missing" } | { name: "failed" } | { name: "ready"; dream: Dream };

/** One dream in full, including what was originally said. */
export function Entry() {
  const [state, setState] = useState<State>({ name: "loading" });

  useEffect(() => {
    // The ID is read here rather than from the route, so this page stays one
    // static shell that also opens from the offline cache.
    const id = new URLSearchParams(window.location.search).get("id");
    getJson<{ dreams: Dream[] }>("/api/dreams")
      .then(({ dreams }) => {
        const dream = dreams.find((candidate) => candidate.id === id);
        setState(dream ? { name: "ready", dream } : { name: "missing" });
      })
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
        setState({ name: "failed" });
      });
  }, []);

  return (
    <main className="page">
      <header className="row">
        <a href="/traeume" className="btn btn-quiet" style={{ paddingLeft: 0 }}>
          ‹ Übersicht
        </a>
      </header>

      {state.name === "loading" && <p className="dim" role="status">Lädt …</p>}
      {state.name === "missing" && <p className="dim">Dieser Traum wurde nicht gefunden.</p>}
      {state.name === "failed" && <p className="error" role="alert">Der Traum konnte nicht geladen werden.</p>}

      {state.name === "ready" && (
        <>
          <DreamCard dream={state.dream} />
          {state.dream.nightNote && (
            <section className="glass card stack">
              <h2>Nachtnotiz</h2>
              <p className="dim">{state.dream.nightNote}</p>
            </section>
          )}
          <section className="glass card stack">
            <h2>Was du erzählt hast</h2>
            <p className="dim" style={{ whiteSpace: "pre-wrap" }}>
              {state.dream.transcript}
            </p>
          </section>
        </>
      )}
    </main>
  );
}
