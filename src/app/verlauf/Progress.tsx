"use client";

import { useEffect, useMemo, useState } from "react";
import { Failed } from "@/components/Failed";
import { Sheet } from "@/components/Sheet";
import { ApiError, getJson, goToSignIn } from "@/lib/client/api";
import type { Dream, Night } from "@/lib/dream";
import {
  compareNights,
  ENOUGH_NIGHTS,
  monthLines,
  monthName,
  outcomeLine,
  progressByMonth,
  type Outcome,
} from "@/lib/progress";
import styles from "./Progress.module.css";

type Data = { dreams: Dream[]; nights: Night[] };
type State = { name: "loading" } | { name: "failed"; message: string } | { name: "ready"; data: Data };

/** One comparison: nights sorted by what was done before them. */
function Group({ title, rows, note }: { title: string; rows: [label: string, outcome: Outcome][]; note?: string }) {
  const few = rows.some(([, outcome]) => outcome.nights < ENOUGH_NIGHTS);
  return (
    <div className={`stack ${styles.group}`}>
      <h3 className={styles.kind}>{title}</h3>
      <dl className={styles.rows}>
        {rows.map(([label, outcome]) => (
          <div key={label} className={styles.row}>
            <dt>{label}</dt>
            <dd className="dim">{outcomeLine(outcome)}</dd>
          </div>
        ))}
      </dl>
      {few && <p className="dim small">Unter {ENOUGH_NIGHTS} Nächten sind es zu wenige für einen Vergleich.</p>}
      {note && <p className="dim small">{note}</p>}
    </div>
  );
}

/**
 * Remembering, clarity and lucid dreams over the months, and what the nights
 * led to with and without practice. It only counts what the diary holds.
 */
export function Progress() {
  const [state, setState] = useState<State>({ name: "loading" });

  useEffect(() => {
    // Both or nothing: without the nights, half of the page would be wrong.
    Promise.all([getJson<{ dreams: Dream[] }>("/api/dreams"), getJson<{ nights: Night[] }>("/api/nights")])
      .then(([{ dreams }, { nights }]) => setState({ name: "ready", data: { dreams, nights } }))
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
        setState({
          name: "failed",
          message:
            error instanceof ApiError && error.offline
              ? "Ohne Verbindung lässt sich der Verlauf nicht laden."
              : "Der Verlauf konnte nicht geladen werden.",
        });
      });
  }, []);

  const data = state.name === "ready" ? state.data : null;
  const months = useMemo(() => (data ? progressByMonth(data.dreams, data.nights) : []), [data]);
  const compared = useMemo(() => (data ? compareNights(data.dreams, data.nights) : null), [data]);

  return (
    <Sheet parent="/traeume" parentName="Tagebuch">
      <h1>Verlauf</h1>
      <p className="dim">Erinnerung, Klarheit und luzide Träume, Monat für Monat.</p>

      {state.name === "loading" && <p className="dim loading" role="status">Lädt …</p>}
      {state.name === "failed" && <Failed>{state.message}</Failed>}
      {data && months.length === 0 && (
        <section className="card stack">
          <h2>Noch nichts zu zeigen</h2>
          <p className="dim">Sobald du Träume erzählst, erscheinen hier deine Monate.</p>
        </section>
      )}

      {months.map((month) => {
        const [first, ...rest] = monthLines(month);
        return (
          <section key={month.month} className={`stack ${styles.month}`}>
            <h2>{monthName(month.month)}</h2>
            <div className={`card ${styles.lines}`}>
              <p className={styles.first}>{first}</p>
              {rest.map((line) => (
                <p key={line} className="dim">
                  {line}
                </p>
              ))}
            </div>
          </section>
        );
      })}

      {compared && months.length > 0 && (
        <section className={`stack ${styles.month}`}>
          <h2>Was hilft dir?</h2>
          <p className="dim small">
            Alle Nächte, von denen die App weiß, ob du dich erinnert hast.
          </p>
          <div className={`card stack ${styles.groups}`}>
            <Group
              title="Nachtübung"
              rows={[
                ["Ohne Übung", compared.exercise.none],
                ["MILD", compared.exercise.MILD],
                ["SSILD", compared.exercise.SSILD],
              ]}
              // The practice begins with telling a dream, and the diary cannot tell that one from a later one.
              note="Die Nachtübung beginnt damit, dass du einen Traum erzählst. Er zählt hier mit, auch wenn er vor der Übung war."
            />
            <Group
              title="Vorsatz am Abend"
              rows={[
                ["Mit Vorsatz", compared.intention.with],
                ["Ohne Vorsatz", compared.intention.without],
              ]}
            />
          </div>
        </section>
      )}
    </Sheet>
  );
}
