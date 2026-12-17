"use client";

import { useState } from "react";
import { postJson } from "@/lib/client/api";
import type { Dream } from "@/lib/dream";
import { Fold } from "./Fold";

/**
 * The reading of a dream. Written only when asked for, kept apart from the
 * entry and marked as what it is: a speculation.
 */
export function Interpretation({ dream, onDream }: { dream: Dream; onDream: (dream: Dream) => void }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  async function ask() {
    setState("busy");
    try {
      onDream((await postJson<{ dream: Dream }>("/api/dreams/interpret", { id: dream.id }, { slow: true })).dream);
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  if (dream.interpretation) {
    return (
      <section className="card stack">
        <div>
          <h2>Deutung</h2>
          <p className="dim small">Eine Spekulation, kein Befund.</p>
        </div>
        <Fold text={dream.interpretation} />
        <button className="btn btn-quiet" onClick={ask} disabled={state === "busy"}>
          {state === "busy" ? "Schreibe …" : "Andere Deutung"}
        </button>
        {state === "failed" && (
          <p className="small error" role="alert">
            Das hat gerade nicht geklappt.
          </p>
        )}
      </section>
    );
  }
  return (
    <div className="stack" style={{ gap: "0.25rem", alignItems: "center" }}>
      <button className="btn btn-tonal btn-wide" onClick={ask} disabled={state === "busy"}>
        {state === "busy" ? "Schreibe eine Deutung …" : "Deutung anfragen"}
      </button>
      {state === "failed" && (
        <p className="small error" role="alert">
          Die Deutung konnte gerade nicht geschrieben werden.
        </p>
      )}
    </div>
  );
}
