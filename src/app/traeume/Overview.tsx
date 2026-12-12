"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { DreamCard } from "@/components/DreamCard";
import { PictureViewer } from "@/components/PictureViewer";
import { ApiError, getJson, goToSignIn } from "@/lib/client/api";
import { isNightNote, localDate, shiftDate, type Dream, type Night } from "@/lib/dream";
import { picturesOf } from "@/lib/pictures";
import { dreamsPerWeek, tagsOf, topSigns } from "@/lib/stats";
import styles from "./Overview.module.css";

const WEEKS = 6;
const DAYS = 30;

/** Of the nights with a record in the last 30 days: how many left a dream behind. */
function recall(nights: Night[]): { remembered: number; of: number } | null {
  if (nights.length === 0) return null;
  const from = shiftDate(localDate(), -DAYS);
  const known = nights.filter((night) => night.date >= from && night.remembered !== null);
  if (known.length < 3) return null;
  return { remembered: known.filter((night) => night.remembered).length, of: known.length };
}

type State = { name: "loading" } | { name: "failed"; message: string } | { name: "ready"; dreams: Dream[] };

export function Overview() {
  const [state, setState] = useState<State>({ name: "loading" });
  const [tag, setTag] = useState<string | null>(null);
  const [nights, setNights] = useState<Night[]>([]);
  /** The dream whose picture is shown large. */
  const [large, setLarge] = useState<string | null>(null);

  useEffect(() => {
    // The recall rate is an extra; the page works without it.
    getJson<{ nights: Night[] }>("/api/nights")
      .then((result) => setNights(result.nights))
      .catch(() => undefined);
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
  // A whispered note alone is not yet a remembered dream.
  // Nothing is counted before the data is there: the page shell holds no dates.
  const told = useMemo(() => dreams?.filter((dream) => !isNightNote(dream)) ?? null, [dreams]);
  const weeks = useMemo(() => (told ? dreamsPerWeek(told, WEEKS) : []), [told]);
  const signs = useMemo(() => (told ? topSigns(told, DAYS, 8) : []), [told]);
  const rate = useMemo(() => recall(nights), [nights]);
  const brightest = Math.max(2, ...signs.map((sign) => sign.count));
  const shown = useMemo(
    () => (dreams ?? []).filter((dream) => !tag || tagsOf(dream).includes(tag)),
    [dreams, tag],
  );
  // Leafing through the large view follows the list as it is filtered right now.
  const pictures = useMemo(() => picturesOf(shown), [shown]);
  const largeIndex = pictures.findIndex((picture) => picture.id === large);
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
      <nav className={styles.more} aria-label="Mehr">
        <a href="/bilder" className="btn glass">
          Traumbilder
        </a>
        <a href="/logbuch" className="btn glass">
          Logbuch
        </a>
      </nav>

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
            <p className="dim small">
              Erinnerte Träume in den letzten {WEEKS} Wochen
              {rate && (
                <>
                  <br />
                  In {rate.remembered} von {rate.of} Nächten der letzten {DAYS} Tage hast du dich erinnert.
                </>
              )}
            </p>
            <a href="/woche" className="btn glass btn-wide">
              Wochenrückblick
            </a>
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
                    <span
                      className={styles.star}
                      style={{ "--shine": (sign.count - 1) / (brightest - 1) } as CSSProperties}
                      aria-hidden="true"
                    />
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
                thumb
                onPicture={() => setLarge(dream.id)}
                onTag={toggle}
                activeTag={tag}
              />
            ))}
          </section>
        </>
      )}

      {largeIndex >= 0 && (
        <PictureViewer
          pictures={pictures}
          index={largeIndex}
          onIndex={(index) => setLarge(pictures[index].id)}
          onClose={() => setLarge(null)}
        />
      )}
    </main>
  );
}
