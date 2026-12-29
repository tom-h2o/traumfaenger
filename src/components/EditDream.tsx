"use client";

import { useId, useState } from "react";
import { ApiError, goToSignIn, patchJson } from "@/lib/client/api";
import type { Dream } from "@/lib/dream";
import { changesOf, formOf, type DreamForm } from "@/lib/edit";
import styles from "./EditDream.module.css";

const GROUPS = [
  { key: "people", label: "Personen" },
  { key: "places", label: "Orte" },
  { key: "feelings", label: "Gefühle" },
  { key: "oddities", label: "Seltsames" },
] as const;

/**
 * Corrects an entry by hand: title, summary, keywords, whether it was lucid,
 * and what was said. Only what was changed is saved. `onSaved` receives the
 * dream as stored, and what of it was changed.
 */
export function EditDream({
  dream,
  onSaved,
  onCancel,
}: {
  dream: Dream;
  onSaved: (dream: Dream, changed: { told: boolean; lucid: boolean }) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<DreamForm>(() => formOf(dream));
  const [state, setState] = useState<"" | "busy" | "failed" | "signedOut">("");
  const id = useId();
  const set = <K extends keyof DreamForm>(key: K, value: DreamForm[K]) => setForm((now) => ({ ...now, [key]: value }));

  async function save() {
    const changes = changesOf(dream, form);
    if (Object.keys(changes).length === 0) return onCancel();
    setState("busy");
    try {
      const saved = await patchJson<{ dream: Dream }>("/api/dreams", { id: dream.id, ...changes });
      onSaved(saved.dream, { told: changes.transcript !== undefined, lucid: changes.lucid !== undefined });
    } catch (error) {
      setState(error instanceof ApiError && error.unauthenticated ? "signedOut" : "failed");
    }
  }

  // A summary may be written where there was none, but not taken away.
  const missing = !form.title.trim() || !form.transcript.trim() || (!!dream.summary.trim() && !form.summary.trim());

  return (
    <form
      className="card stack"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h2>Eintrag korrigieren</h2>

      <div className={styles.pair}>
        <label htmlFor={`${id}-title`}>
          <span className="dim small">Titel</span>
        </label>
        <input
          id={`${id}-title`}
          className="field"
          value={form.title}
          maxLength={200}
          onChange={(event) => set("title", event.target.value)}
        />
      </div>

      <div className={styles.pair}>
        <label htmlFor={`${id}-summary`}>
          <span className="dim small">Zusammenfassung</span>
        </label>
        <textarea
          id={`${id}-summary`}
          className="field"
          value={form.summary}
          maxLength={5000}
          onChange={(event) => set("summary", event.target.value)}
        />
      </div>

      {GROUPS.map((group) => (
        <div key={group.key} className={styles.pair}>
          <label htmlFor={`${id}-${group.key}`}>
            <span className="dim small">{group.label}</span>
          </label>
          <input
            id={`${id}-${group.key}`}
            className="field"
            value={form[group.key]}
            placeholder="Mit Komma getrennt"
            autoCapitalize="words"
            onChange={(event) => set(group.key, event.target.value)}
          />
        </div>
      ))}

      <div className="row spread">
        <span id={`${id}-lucid`}>Luzid</span>
        <button
          type="button"
          className="switch"
          role="switch"
          aria-checked={form.lucid}
          aria-labelledby={`${id}-lucid`}
          onClick={() => set("lucid", !form.lucid)}
        />
      </div>

      <div className={styles.pair}>
        <label htmlFor={`${id}-transcript`}>
          <span className="dim small">Was du erzählt hast</span>
        </label>
        <textarea
          id={`${id}-transcript`}
          className={`field ${styles.transcript}`}
          value={form.transcript}
          onChange={(event) => set("transcript", event.target.value)}
        />
      </div>
      <p className="dim small">
        Stimmt hier etwas nicht, etwa ein Satz, den du nie gesagt hast, streich ihn. Danach kann die App den
        Eintrag daraus neu schreiben.
      </p>

      {state === "failed" && (
        <p className="small error" role="alert">
          Das Speichern hat nicht geklappt. Versuch es noch einmal.
        </p>
      )}
      {state === "signedOut" && (
        <div className="stack" role="alert">
          <p className="small error">
            Deine Anmeldung ist abgelaufen, deshalb ist noch nichts gespeichert. Beim Anmelden gehen deine Änderungen
            verloren. Kopiere dir vorher, was du behalten willst.
          </p>
          <button type="button" className="btn btn-quiet" onClick={() => goToSignIn()}>
            Neu anmelden
          </button>
        </div>
      )}
      {missing && <p className="small dim">Titel, Zusammenfassung und Erzähltext dürfen nicht leer sein.</p>}
      <div className={styles.actions}>
        <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={state === "busy"}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={state === "busy" || missing}>
          {state === "busy" ? "Speichere …" : "Speichern"}
        </button>
      </div>
    </form>
  );
}
