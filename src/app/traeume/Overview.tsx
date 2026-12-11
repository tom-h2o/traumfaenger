"use client";

import { useEffect, useMemo, useState } from "react";
import { DreamCard } from "@/components/DreamCard";
import { ApiError, getJson, goToSignIn } from "@/lib/client/api";
import type { Dream } from "@/lib/dream";
import { dreamsPerWeek, tagsOf, topSigns } from "@/lib/stats";
import styles from "./Overview.module.css";

const WEEKS = 6;

type State = { name: "loading" } | { name: "failed"; message: string } | { name: "ready"; dreams: Dream[] };

export function Overview() {
  const [state, setState] = useState<State>({ name: "loading" });
  const [tag, setTag] = useState<string | null>(null);

  useEffect(() => {
    getJson<{ dreams: Dream[] }>("/api/dreams")
      .then(({ dreams }) => setState({ name: "ready", dreams }))
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
        setState({
          name: "failed",
          message:
            error instanceof ApiError && error.offline
              ? "Ohne Verbindung lässt sich die Übersicht nicht laden."
              : "Die Übersicht konnte nicht geladen werden.",
        });
      });
  }, []);

  const dreams = state.name === "ready" ? state.dreams : null;
  const weeks = useMemo(() => (dreams ? dreamsPerWeek(dreams, WEEKS) : []), [dreams]);
  const signs = useMemo(() => (dreams ? topSigns(dreams, 30, 8) : []), [dreams]);
  const shown = useMemo(
    () => (dreams ?? []).filter((dream) => !tag || tagsOf(dream).includes(tag)),
    [dreams, tag],
  );
  const toggle = (name: string) => setTag((current) => (current === name ? null : name));
  const most = Math.max(1, ...weeks.map((week) => week.count));

  return (
    <main className="page">
      <header className="row spread">
        <h1>Übersicht</h1>
        <a href="/" className="btn btn-quiet">
          Schließen
        </a>
      </header>

      {state.name === "loading" && <p className="dim" role="status">Lädt …</p>}
      {state.name === "failed" && <p className="error" role="alert">{state.message}</p>}

      {dreams && dreams.length === 0 && (
        <section className="glass card stack">
          <h2>Noch keine Träume</h2>
          <p className="dim">Erzähl morgen früh deinen ersten Traum, dann erscheint er hier.</p>
        </section>
      )}

      {dreams && dreams.length > 0 && (
        <>
          <section className="glass card stack" aria-label="Erinnerte Träume pro Woche">
            <div className="row spread">
              <h2>Diese Woche</h2>
              <p className={styles.count}>{weeks.at(-1)?.count ?? 0}</p>
            </div>
            <div className={styles.weeks} aria-hidden="true">
              {weeks.map((week, index) => (
                <div key={week.start} className={styles.week}>
                  <div
                    className={styles.bar}
                    data-current={index === weeks.length - 1}
                    style={{ height: `${(week.count / most) * 100}%` }}
                  />
                  <span className="small dim">{week.count}</span>
                </div>
              ))}
            </div>
            <p className="dim small">Erinnerte Träume in den letzten {WEEKS} Wochen</p>
          </section>

          {signs.length > 0 && (
            <section className="glass card stack">
              <h2>Deine Traumzeichen</h2>
              <p className="dim small">Was in den letzten 30 Tagen mehrfach vorkam</p>
              <div className="chips">
                {signs.map((sign) => (
                  <button
                    key={`${sign.kind}:${sign.name}`}
                    className="chip"
                    aria-pressed={tag === sign.name}
                    onClick={() => toggle(sign.name)}
                  >
                    {sign.name} <span className={styles.times}>{sign.count}×</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="stack" aria-label="Einträge">
            {tag && (
              <p className="row spread">
                <span className="dim">
                  {shown.length === 1 ? "1 Traum" : `${shown.length} Träume`} mit „{tag}“
                </span>
                <button className="btn btn-quiet" onClick={() => setTag(null)}>
                  Alle zeigen
                </button>
              </p>
            )}
            {shown.map((dream) => (
              <DreamCard
                key={dream.id}
                dream={dream}
                href={`/traum?id=${dream.id}`}
                onTag={toggle}
                activeTag={tag}
              />
            ))}
          </section>
        </>
      )}
    </main>
  );
}
