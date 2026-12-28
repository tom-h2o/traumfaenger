"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ApiError, getJson, goToSignIn } from "@/lib/client/api";
import { cameBack, onShownAgain } from "@/lib/client/back";
import { cameFrom, forget, keep, kept } from "@/lib/client/kept";
import { imagePath, isNightNote, localDate, shiftDate, type Dream, type Night } from "@/lib/dream";
import { dreamsPerWeek, tagsOf, topSigns } from "@/lib/stats";
import styles from "./Overview.module.css";
import { Sheet } from "@/components/Sheet";
import { Failed } from "@/components/Failed";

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

const at = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const monthOf = (date: string) => at(date).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
const dayOf = (date: string) => at(date).toLocaleDateString("de-DE", { weekday: "short", day: "numeric" });

/** Everything of a dream that a search may find it by. */
const wordsOf = (dream: Dream) =>
  [dream.title, dream.summary, dream.transcript, dream.nightNote, ...tagsOf(dream)].join(" ").toLowerCase();

type State = { name: "loading" } | { name: "failed"; message: string } | { name: "ready"; dreams: Dream[] };
/** What the list held when it was last seen, and where the reader was in it. */
type Kept = { dreams: Dream[]; nights: Night[] };
type Place = { query: string; tag: string | null; scroll: number };

function Row({ dream }: { dream: Dream }) {
  const note = isNightNote(dream);
  const image = imagePath(dream);
  return (
    <li>
      <a href={`/traum?id=${dream.id}`} className={styles.row}>
        {image ? (
          // A plain image: it is private and comes through the app's own sign-in.
          // eslint-disable-next-line @next/next/no-img-element
          <img className={styles.thumb} src={image} alt="" loading="lazy" />
        ) : (
          <span className={styles.bead} data-note={note || undefined} aria-hidden="true" />
        )}
        <span className={styles.words}>
          <span className="dim small">
            {dayOf(dream.date)}
            {dream.lucid && <span className={styles.lucid}>luzid</span>}
          </span>
          <span className={styles.title}>{note ? "Nachtnotiz" : dream.title || "Traum"}</span>
          <span className={`dim ${styles.summary}`}>{note ? dream.nightNote : dream.summary || dream.transcript}</span>
        </span>
        <svg className={styles.chevron} viewBox="0 0 8 14" width="8" height="14" aria-hidden="true">
          <path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </a>
    </li>
  );
}

/** The diary: every dream as a row, newest first, with the numbers folded away above. */
export function Overview() {
  const [state, setState] = useState<State>({ name: "loading" });
  const [nights, setNights] = useState<Night[]>([]);
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  /** The server could not be reached, and an older list is shown. */
  const [stale, setStale] = useState(false);
  /** What was deleted on the page before this one. */
  const [gone, setGone] = useState("");
  /** Counts the times the page was looked at afresh. */
  const [visit, setVisit] = useState(0);
  /** Where to scroll once the list is drawn: only on the way back from an entry. */
  const scrollTo = useRef<number | null>(null);
  const place = useRef({ query, tag });
  useEffect(() => {
    place.current = { query, tag };
  }, [query, tag]);

  useEffect(() => {
    // What was shown last time is there at once; the fresh list follows.
    const before = kept<Kept>("traeume");
    const back = cameFrom("/traum") || (visit === 0 && cameBack()) ? kept<Place>("traeume-ort") : null;
    /* The device's memory is only known after loading: the page shell holds no dreams. */
    /* eslint-disable react-hooks/set-state-in-effect */
    if (before) {
      setState({ name: "ready", dreams: before.dreams });
      setNights(before.nights);
    }
    const deleted = kept<{ id: string; what: string }>("geloescht");
    if (deleted) {
      forget("geloescht");
      setGone(deleted.what);
      // The page may still show the list as it was left: the deleted dream goes from it at once.
      setState((now) =>
        now.name === "ready" ? { ...now, dreams: now.dreams.filter((dream) => dream.id !== deleted.id) } : now,
      );
    }
    if (back) {
      setQuery(back.query);
      setTag(back.tag);
      scrollTo.current = back.scroll;
    }
    /* eslint-enable react-hooks/set-state-in-effect */

    Promise.all([
      getJson<{ dreams: Dream[] }>("/api/dreams"),
      // The recall rate is an extra; the page works without it.
      getJson<{ nights: Night[] }>("/api/nights").catch(() => ({ nights: [] as Night[] })),
    ])
      .then(([{ dreams }, { nights: fresh }]) => {
        setState({ name: "ready", dreams });
        setNights(fresh);
        keep("traeume", { dreams, nights: fresh } satisfies Kept);
      })
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
        // An older list is better than none: it stays, with a word about it.
        if (before) return setStale(true);
        setState({
          name: "failed",
          message:
            error instanceof ApiError && error.offline
              ? "Ohne Verbindung lässt sich das Tagebuch nicht laden."
              : "Das Tagebuch konnte nicht geladen werden.",
        });
      });

    const remember = () => keep("traeume-ort", { ...place.current, scroll: window.scrollY } satisfies Place);
    window.addEventListener("pagehide", remember);
    return () => window.removeEventListener("pagehide", remember);
  }, [visit]);

  // Shown as it was left, after an entry or the logbook was closed: the list loads afresh.
  useEffect(() => onShownAgain(() => setVisit((count) => count + 1)), []);

  const dreams = state.name === "ready" ? state.dreams : null;
  useEffect(() => {
    if (!dreams || scrollTo.current === null) return;
    const top = scrollTo.current;
    scrollTo.current = null;
    requestAnimationFrame(() => window.scrollTo(0, top));
  }, [dreams]);

  // A whispered note alone is not yet a remembered dream.
  // Nothing is counted before the data is there: the page shell holds no dates.
  const told = useMemo(() => dreams?.filter((dream) => !isNightNote(dream)) ?? null, [dreams]);
  const weeks = useMemo(() => (told ? dreamsPerWeek(told, WEEKS) : []), [told]);
  const signs = useMemo(() => (told ? topSigns(told, DAYS, 8) : []), [told]);
  const rate = useMemo(() => recall(nights), [nights]);
  const brightest = Math.max(2, ...signs.map((sign) => sign.count));
  const most = Math.max(1, ...weeks.map((week) => week.count));
  const thisWeek = weeks.at(-1)?.count ?? 0;

  const wanted = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      (dreams ?? []).filter(
        (dream) => (!tag || tagsOf(dream).includes(tag)) && (!wanted || wordsOf(dream).includes(wanted)),
      ),
    [dreams, tag, wanted],
  );
  const months = useMemo(() => {
    const groups = new Map<string, Dream[]>();
    for (const dream of shown) {
      const month = monthOf(dream.date);
      groups.set(month, [...(groups.get(month) ?? []), dream]);
    }
    return [...groups.entries()];
  }, [shown]);
  const toggle = (name: string) => setTag((current) => (current === name ? null : name));
  const filtered = Boolean(tag || wanted);

  return (
    <Sheet>
      <h1>Tagebuch</h1>
      <nav className={styles.more} aria-label="Mehr">
        <a href="/bilder" className={styles.door}>
          Traumbilder
        </a>
        <a href="/logbuch" className={styles.door}>
          Logbuch
        </a>
        <a href="/verlauf" className={styles.door}>
          Verlauf
        </a>
      </nav>

      {gone && (
        <p key={`${gone} ${visit}`} className="toast" data-leaves="" role="status">
          Gelöscht: {gone}
        </p>
      )}
      {state.name === "loading" && <p className="dim loading" role="status">Lädt …</p>}
      {state.name === "failed" && <Failed>{state.message}</Failed>}
      {stale && (
        <p className="dim small" role="status">
          Gerade nicht zu erreichen. Du siehst den Stand von vorhin.
        </p>
      )}

      {dreams && dreams.length === 0 && (
        <section className="card stack">
          <h2>Noch keine Träume</h2>
          <p className="dim">Erzähl morgen früh deinen ersten Traum, dann erscheint er hier.</p>
        </section>
      )}

      {dreams && dreams.length > 0 && (
        <>
          <details className={styles.numbers}>
            <summary>
              <span className={styles.lead}>
                <span>
                  Diese Woche <strong className={styles.count}>{thisWeek}</strong>{" "}
                  {thisWeek === 1 ? "Traum" : "Träume"}
                </span>
                <span className="dim small">Zahlen und Traumzeichen</span>
              </span>
            </summary>
            <div className="stack">
              <div className={styles.weeks} role="img" aria-label={`Erinnerte Träume in den letzten ${WEEKS} Wochen, älteste zuerst: ${weeks.map((week) => week.count).join(", ")}`}>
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
              {signs.length > 0 && (
                <div className="stack" style={{ gap: "0.5rem" }}>
                  <p className="dim small">Traumzeichen: was in den letzten {DAYS} Tagen mehrfach vorkam. Tippe eines an, um seine Träume zu sehen.</p>
                  <div className="chips">
                    {signs.map((sign) => (
                      <button
                        key={`${sign.kind}:${sign.name}`}
                        className={`chip ${styles.sign}`}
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
                </div>
              )}
              <a href="/woche" className={styles.door}>
                Wochenrückblick
              </a>
            </div>
          </details>

          <input
            type="search"
            className="field"
            placeholder="Suchen"
            aria-label="In deinen Träumen suchen"
            enterKeyHint="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />

          <section className="stack" aria-label="Einträge">
            {filtered && (
              <p className="row spread">
                <span className="dim" role="status">
                  {shown.length === 0 ? "Nichts gefunden" : shown.length === 1 ? "1 Traum" : `${shown.length} Träume`}
                  {tag && ` mit „${tag}“`}
                  {wanted && ` zu „${query.trim()}“`}
                </span>
                <button
                  className="btn btn-quiet"
                  onClick={() => {
                    setTag(null);
                    setQuery("");
                  }}
                >
                  Alle zeigen
                </button>
              </p>
            )}
            {months.map(([month, entries]) => (
              <section key={month} className={styles.monthGroup}>
                <h2 className={styles.month}>{month}</h2>
                <ul className={styles.list}>
                  {entries.map((dream) => (
                    <Row key={dream.id} dream={dream} />
                  ))}
                </ul>
              </section>
            ))}
          </section>
        </>
      )}
    </Sheet>
  );
}
