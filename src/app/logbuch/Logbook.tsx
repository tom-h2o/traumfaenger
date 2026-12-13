"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DeleteButton } from "@/components/DeleteButton";
import { ApiError, deleteJson, getJson, goToSignIn } from "@/lib/client/api";
import { forget } from "@/lib/client/kept";
import { formatDate, isNightNote, localDate, shiftDate, type Dream, type Night, type Week } from "@/lib/dream";
import styles from "./Logbook.module.css";
import { Sheet } from "@/components/Sheet";
import { Failed } from "@/components/Failed";

type Data = { dreams: Dream[]; nights: Night[]; weeks: Week[] };
type State = { name: "loading" } | { name: "failed"; message: string } | { name: "ready"; data: Data };

type Line = { label?: string; text: string };

/** One thing the app has kept: shown on its own, deleted on its own. */
type Item = {
  key: string;
  /** The night it belongs to, named by the date of its morning. */
  date: string;
  /**
   * Its place within the night: the evening earliest, the morning's dream
   * late. Shown the other way round, newest first, like the nights themselves.
   */
  order: number;
  /** The week's review is not part of a night and stands by itself. */
  week?: boolean;
  kind: string;
  /** When it was stored, if the app knows. */
  time: string;
  title?: string;
  lines: Line[];
  /** What was said word for word; long, so it stays folded at first. */
  said?: string;
  href?: string;
  /** The address that deletes it. */
  remove: string;
};

const EXERCISE: Record<string, string> = { MILD: "MILD", SSILD: "SSILD", keine: "keine Übung" };

function itemsOf({ dreams, nights, weeks }: Data): Item[] {
  const items: Item[] = [];

  for (const night of nights) {
    const part = (name: string) => `/api/nights?date=${night.date}&teil=${name}`;
    if (night.intention || night.dayNote) {
      items.push({
        key: `abend:${night.date}`,
        date: night.date,
        order: 0,
        kind: "Abend",
        time: "",
        lines: [
          ...(night.intention ? [{ label: "Vorsatz", text: night.intention }] : []),
          ...(night.dayNote ? [{ label: "Tagesrückblick", text: night.dayNote }] : []),
        ],
        remove: part("abend"),
      });
    }
    if (night.exercise || night.backAsleepQuickly !== null) {
      items.push({
        key: `uebung:${night.date}`,
        date: night.date,
        order: 2,
        kind: "Nachtübung",
        time: "",
        lines: [
          ...(night.exercise ? [{ label: "Übung", text: EXERCISE[night.exercise] }] : []),
          ...(night.backAsleepQuickly !== null
            ? [
                {
                  label: "Wieder eingeschlafen",
                  text: night.backAsleepQuickly ? "in unter 10 Minuten" : "es hat gedauert",
                },
              ]
            : []),
        ],
        remove: part("uebung"),
      });
    }
    // A dream or a whispered note explains a "remembered" on its own.
    const kept = dreams.some((dream) => dream.date === night.date);
    if (night.remembered === false || (night.remembered === true && !kept)) {
      items.push({
        key: `erinnert:${night.date}`,
        date: night.date,
        order: 4,
        kind: night.remembered ? "Traum erinnert" : "Kein Traum erinnert",
        time: "",
        lines: night.remembered
          ? [{ text: "So vermerkt, aber zu dieser Nacht gibt es weder Traum noch Nachtnotiz." }]
          : [],
        remove: part("erinnert"),
      });
    }
  }

  for (const dream of dreams) {
    const note = isNightNote(dream);
    items.push({
      key: `traum:${dream.id}`,
      date: dream.date,
      order: note ? 1 : 3,
      kind: note ? "Nachtnotiz" : "Traum",
      time: dream.createdAt,
      title: note ? undefined : dream.title,
      lines: note
        ? [{ text: dream.nightNote }]
        : [
            ...(dream.summary ? [{ text: dream.summary }] : []),
            ...(dream.nightNote ? [{ label: "Nachtnotiz", text: dream.nightNote }] : []),
          ],
      said: note ? undefined : dream.transcript,
      href: note ? undefined : `/traum?id=${dream.id}`,
      remove: `/api/dreams?id=${dream.id}`,
    });
  }

  for (const week of weeks) {
    const created = new Date(week.createdAt);
    items.push({
      key: `woche:${week.start}`,
      // Held on a Sunday as a rule; without a time, the week's last day stands in.
      date: Number.isNaN(created.getTime()) ? shiftDate(week.start, 6) : localDate(created),
      order: 5,
      week: true,
      kind: "Wochenrückblick",
      time: week.createdAt,
      title: `Woche ab ${formatDate(week.start)}`,
      lines: [
        ...(week.summary ? [{ text: week.summary }] : []),
        ...(week.question ? [{ label: "Frage", text: week.question }] : []),
        ...(week.answer ? [{ label: "Deine Antwort", text: week.answer }] : []),
        ...(week.closing ? [{ label: "Abschluss", text: week.closing }] : []),
      ],
      remove: `/api/week?start=${week.start}`,
    });
  }

  return items.sort(
    (a, b) => b.date.localeCompare(a.date) || b.order - a.order || b.time.localeCompare(a.time),
  );
}

/** What stands under one heading: a night with all that belongs to it, or a week's review. */
type Group = { key: string; heading: string; items: Item[] };

function groupsOf(items: Item[]): Group[] {
  const groups = new Map<string, Group>();
  // Sorted newest first already, and a review comes after the night of its day.
  for (const item of items) {
    const key = item.week ? item.key : item.date;
    const group = groups.get(key) ?? {
      key,
      heading: item.week ? "Wochenrückblick" : `Nacht zum ${formatDate(item.date)}`,
      items: [],
    };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

function clock(time: string): string {
  const moment = new Date(time);
  if (!time || Number.isNaN(moment.getTime())) return "";
  return `${moment.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr`;
}

async function fetchAll(): Promise<Data> {
  const [dreams, nights, weeks] = await Promise.all([
    getJson<{ dreams: Dream[] }>("/api/dreams"),
    getJson<{ nights: Night[] }>("/api/nights"),
    getJson<{ weeks: Week[] }>("/api/week"),
  ]);
  return { dreams: dreams.dreams, nights: nights.nights, weeks: weeks.weeks };
}

/** Everything the app has kept, night by night, each piece deletable on its own. */
export function Logbook() {
  const [state, setState] = useState<State>({ name: "loading" });

  useEffect(() => {
    fetchAll()
      .then((data) => setState({ name: "ready", data }))
      .catch((error) => {
        if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
        setState({
          name: "failed",
          message:
            error instanceof ApiError && error.offline
              ? "Ohne Verbindung lässt sich das Logbuch nicht laden."
              : "Das Logbuch konnte nicht geladen werden.",
        });
      });
  }, []);

  const groups = useMemo(() => (state.name === "ready" ? groupsOf(itemsOf(state.data)) : []), [state]);

  /** What was deleted last, and the how-manieth deletion that was: each one is said anew. */
  const [gone, setGone] = useState<{ what: string; count: number } | null>(null);

  // One deletion at a time, even when two are confirmed in quick succession.
  const queue = useRef<Promise<void>>(Promise.resolve());

  function remove(item: Item) {
    const turn = queue.current.then(async () => {
      await deleteJson(item.remove).catch((error) => {
        // Already gone, for instance deleted on another device: nothing left to do.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      });
      // The list of dreams kept on this device is out of date now.
      forget("traeume");
      // Read afresh: deleting a dream can change what is noted about its night.
      const data = await fetchAll();
      setState({ name: "ready", data });
      setGone((before) => ({ what: item.kind, count: (before?.count ?? 0) + 1 }));
    });
    queue.current = turn.catch(() => undefined);
    return turn;
  }

  return (
    <Sheet parent="/traeume" parentName="Übersicht">
      <h1>Logbuch</h1>
      <p className="dim">
        Alles, was die App von dir festgehalten hat, Nacht für Nacht. Jeden Punkt kannst du einzeln
        löschen; das lässt sich nicht rückgängig machen.
      </p>

      {gone && (
        <p key={gone.count} className="toast" data-leaves="" role="status">
          Gelöscht: {gone.what}
        </p>
      )}
      {state.name === "loading" && <p className="dim loading" role="status">Lädt …</p>}
      {state.name === "failed" && <Failed>{state.message}</Failed>}
      {state.name === "ready" && groups.length === 0 && (
        <section className="glass card stack">
          <h2>Noch nichts festgehalten</h2>
          <p className="dim">Sobald du etwas erzählst oder notierst, erscheint es hier.</p>
        </section>
      )}

      {groups.map((group) => (
        <section key={group.key} className={`stack ${styles.night}`}>
          <h2>{group.heading}</h2>
          {/* One surface for the whole night: what belongs together is not boxed apart. */}
          <div className={styles.pieces}>
            {group.items.map((item) => (
              <article key={item.key} className={`stack ${styles.item}`}>
                <p className="row spread">
                  <span className={styles.kind}>{item.kind}</span>
                  <span className="dim small">{clock(item.time)}</span>
                </p>
                {item.title && <p className={styles.title}>{item.title}</p>}
                {item.lines.map((line) => (
                  <p key={`${line.label}:${line.text}`} className={styles.text}>
                    {line.label && <span className="dim">{line.label}: </span>}
                    {line.text}
                  </p>
                ))}
                {item.said && (
                  <details className={styles.said}>
                    <summary>Was du erzählt hast</summary>
                    <p className={`dim ${styles.text}`}>{item.said}</p>
                  </details>
                )}
                <div className={`row ${styles.foot}`}>
                  {item.href ? (
                    <a href={item.href} className="btn btn-quiet">
                      Eintrag öffnen
                    </a>
                  ) : (
                    <span />
                  )}
                  <DeleteButton onDelete={() => remove(item)} />
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </Sheet>
  );
}
