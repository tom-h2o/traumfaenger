"use client";

import { useEffect, useState } from "react";
import { BackAsleep } from "@/components/BackAsleep";
import { ApiError, deleteJson, getJson, goToSignIn, postJson } from "@/lib/client/api";
import { keepClipsReady } from "@/lib/client/audio";
import { accessStatus } from "@/lib/client/pforte";
import { darkAt } from "@/lib/client/clock";
import { stuckRecordings, uploadWaiting, type StuckRecording } from "@/lib/client/dreams";
import { waitingDreams } from "@/lib/client/queue";
import { fetchSettings } from "@/lib/client/settings";
import { localDate, nightDate, weekStart, type Week } from "@/lib/dream";
import styles from "./Home.module.css";
import { Stuck } from "./Stuck";
import { Timeline, type Stop } from "./Timeline";

const EVENING: Stop = { id: "abend", href: "/abend", name: "Abend", when: "vor dem Einschlafen" };
const WHISPER: Stop = { id: "fluestern", href: "/fluestern?los=1", name: "Flüstern", when: "mitten in der Nacht" };
const NIGHT: Stop = { id: "nacht", href: "/nacht", name: "Nachtübung", when: "nach dem Wecker" };
const MORNING: Stop = { id: "morgen", href: "/morgen", name: "Traum erzählen", when: "nach dem Aufwachen" };
const WEEK: Stop = { id: "woche", href: "/woche", name: "Wochenrückblick", when: "am Sonntag", special: true };

/** The night in order, from the evening to the morning. */
const NIGHT_STOPS = [EVENING, WHISPER, NIGHT, MORNING];

/** What the clock suggests: the stop that fits the hour is in focus. */
function byHour(hour: number): { hello: string; likely: Stop; theme?: string } {
  if (hour < 4) return { hello: "Gute Nacht", likely: WHISPER, theme: "nacht" };
  // Early in the morning the dream is told, but the screen stays as dark as at night.
  if (darkAt(hour)) return { hello: "Guten Morgen", likely: MORNING, theme: "nacht" };
  if (hour < 11) return { hello: "Guten Morgen", likely: MORNING };
  if (hour < 18) return { hello: "Guten Tag", likely: MORNING };
  return { hello: "Guten Abend", likely: EVENING, theme: "abend" };
}

/**
 * The night the thread stands for: until the evening hangs in the middle, the
 * one that ended this morning; from then on, the one that is coming.
 */
function threadNight(): string {
  const now = new Date();
  return byHour(now.getHours()).likely === EVENING ? nightDate(now) : localDate(now);
}

/** The day and the part of it that decides what the start screen shows. */
function partOfDay(): string {
  const plan = byHour(new Date().getHours());
  return `${localDate()} ${plan.hello} ${plan.theme ?? ""}`;
}

type Waiting = { count: number; state: "idle" | "uploading" | "offline" };

/**
 * What waits on this device: the recordings the app still tries by itself, and
 * those it has set aside after several failures.
 */
async function onDevice(): Promise<{ count: number; stuck: StuckRecording[] }> {
  const stuck = await stuckRecordings().catch(() => []);
  return { count: Math.max(0, (await waitingDreams()) - stuck.length), stuck };
}
type Done = { abend: boolean; fluestern: boolean; nacht: boolean; morgen: { id: string; title: string } | null };
const NOTHING_DONE: Done = { abend: false, fluestern: false, nacht: false, morgen: null };

export function Home() {
  // Greeting and order depend on the device's clock, so they are filled in after loading.
  const [now, setNow] = useState<{ hour: number; sunday: boolean } | null>(null);
  const [waiting, setWaiting] = useState<Waiting>({ count: 0, state: "idle" });
  const [stuck, setStuck] = useState<StuckRecording[]>([]);
  const [noDream, setNoDream] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [askBackAsleep, setAskBackAsleep] = useState(false);
  /** What of this night is already done. */
  const [done, setDone] = useState<Done>(NOTHING_DONE);
  const [weekOpen, setWeekOpen] = useState(false);
  // Counts the times the page was looked at afresh: it may stay open from the evening to the morning.
  const [visit, setVisit] = useState(0);

  useEffect(() => {
    let seen = partOfDay();
    const look = (event: Event) => {
      // Shown as it was left, after a mode was closed: what happened there is not on it yet.
      const kept = "persisted" in event && event.persisted === true;
      if (document.visibilityState !== "visible" || (partOfDay() === seen && !kept)) return;
      // Another day: yesterday's note about no dream does not count for it.
      if (partOfDay().split(" ")[0] !== seen.split(" ")[0]) setNoDream("idle");
      seen = partOfDay();
      setVisit((count) => count + 1);
    };
    document.addEventListener("visibilitychange", look);
    window.addEventListener("pageshow", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pageshow", look);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const today = new Date();
      setNow({ hour: today.getHours(), sunday: today.getDay() === 0 });
      const { count, stuck: held } = await onDevice();
      if (cancelled) return;
      setStuck(held);
      setWaiting({ count, state: count > 0 ? "uploading" : "idle" });
      const recount = async (state: Waiting["state"]) => {
        const now = await onDevice();
        if (cancelled) return;
        setStuck(now.stuck);
        setWaiting({ count: now.count, state });
      };
      try {
        const access = await accessStatus({ role: "admin" });
        if (cancelled) return;
        if (access.status === "unreachable") return setWaiting({ count, state: "offline" });
        if (access.status !== "ok") return goToSignIn();

        // Keep the settings fresh on this device, so every mode knows them at once.
        // The spoken texts are fetched ahead as well: then evening and night
        // have their voice at once, even with a weak connection.
        void fetchSettings()
          .then((settings) => {
            if (Object.values(settings.speech).some(Boolean)) return keepClipsReady();
          })
          .catch(() => undefined);
        const marks = () =>
          getJson<{ askBackAsleep: boolean; done?: Done }>(`/api/morning/context?date=${threadNight()}`)
            .then((context) => {
              if (cancelled) return;
              setAskBackAsleep(context.askBackAsleep);
              setDone(context.done ?? NOTHING_DONE);
            })
            .catch(() => undefined);
        void marks();
        if (today.getDay() === 0) {
          void getJson<{ weeks: Week[] }>("/api/week")
            .then(({ weeks }) => {
              const current = weeks.find((week) => week.start === weekStart(localDate()));
              // Open until its last word is said.
              if (!cancelled) setWeekOpen(!current || (Boolean(current.question) && !current.closing));
            })
            .catch(() => undefined);
        }

        if (count > 0) {
          await uploadWaiting();
          await recount("idle");
          // What was just handed in counts as done as well.
          void marks();
        }
      } catch (error) {
        if (cancelled) return;
        // Without a connection the recordings simply keep waiting.
        await recount(error instanceof ApiError && error.offline ? "offline" : "idle");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visit]);

  async function rememberNoDream() {
    setNoDream("saving");
    try {
      await postJson("/api/nights", { date: localDate(), remembered: false });
      setNoDream("saved");
    } catch (error) {
      if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
      setNoDream("failed");
    }
  }

  /** Takes the note back: a tap half asleep is quickly a wrong one. */
  async function takeBack() {
    setNoDream("saving");
    try {
      await deleteJson(`/api/nights?date=${localDate()}&teil=erinnert`).catch((error) => {
        // Nothing is noted any more: that is what was wanted.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      });
      setNoDream("idle");
    } catch (error) {
      if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
      setNoDream("saved");
    }
  }

  const plan = byHour(now?.hour ?? 12);
  const morning = plan.likely === MORNING;

  const noDreamButton = (
    <>
      {noDream === "saved" ? (
        <p className={`small dim ${styles.noted}`} role="status">
          Notiert: kein Traum erinnert
          <button className={styles.undo} onClick={takeBack}>
            Rückgängig
          </button>
        </p>
      ) : (
        <button className={`btn glass ${styles.noDream}`} onClick={rememberNoDream} disabled={noDream === "saving"}>
          Kein Traum erinnert
        </button>
      )}
      {noDream === "failed" && (
        <p className="small error" role="alert">
          Das ging gerade nicht. Bitte später noch einmal tippen.
        </p>
      )}
    </>
  );
  const toldDream = done.morgen && (
    <a href={`/traum?id=${done.morgen.id}`} className={`btn glass ${styles.noDream}`}>
      {done.morgen.title ? `„${done.morgen.title}“ ansehen` : "Den Traum ansehen"}
    </a>
  );
  const words: Record<string, string | undefined> = {
    abend: done.abend ? "erledigt" : undefined,
    fluestern: done.fluestern ? "notiert" : undefined,
    nacht: done.nacht ? "gemacht" : undefined,
    morgen: done.morgen ? "erzählt" : undefined,
  };
  const stops = [
    ...NIGHT_STOPS.map((stop) => ({
      ...stop,
      done: words[stop.id],
      // A dream that is told leads to its entry; before that, a night without one can be noted.
      ...(stop === MORNING ? { extra: toldDream || noDreamButton } : {}),
    })),
    // On Sundays the week's review follows the morning, until its last word is said.
    ...(now?.sunday && weekOpen ? [WEEK] : []),
  ];

  return (
    <main className={`page ${styles.home}`} data-theme={now ? plan.theme : undefined}>
      <p className={`dim ${styles.hello}`}>{now ? plan.hello : " "}</p>

      {/* The clock is only known on the device, so the night is drawn after loading. */}
      {now ? (
        // Drawn anew with every fresh look, so that the hour's stop is back in the middle.
        <Timeline key={visit} stops={stops} start={NIGHT_STOPS.indexOf(plan.likely)} />
      ) : (
        <div className={styles.space} />
      )}

      <div className={`stack ${styles.below}`}>
        {waiting.count > 0 && (
          <p className="small amber" role="status">
            <span className={styles.dot} aria-hidden="true" />
            {waiting.count === 1 ? "1 Aufnahme wartet" : `${waiting.count} Aufnahmen warten`}
            {waiting.state === "uploading" && " und wird gerade gesichert"}
            {waiting.state === "offline" && " auf eine Verbindung"}
          </p>
        )}
        {stuck.map((recording) => (
          // Saved or discarded: the page is looked at afresh, as after a mode was closed.
          <Stuck key={recording.dreamId} recording={recording} onChange={() => setVisit((count) => count + 1)} />
        ))}

        {/* After a dream is told this is asked on its screen. Here only once the morning's
            telling is settled, so that it does not stand in its way. */}
        {now && morning && askBackAsleep && (noDream === "saved" || done.morgen) && (
          <BackAsleep date={localDate()} brief />
        )}

        {/* One in each half of the screen, so that the thread of the night runs between them. */}
        <nav className={styles.links} aria-label="Weiteres">
          <a href="/traeume" className={`btn btn-quiet ${styles.link}`}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M12 6.5C10.2 5.2 7.6 4.6 4 4.75v13.5c3.6-.15 6.2.45 8 1.75m0-13.5c1.8-1.3 4.4-1.9 8-1.75v13.5c-3.6-.15-6.2.45-8 1.75m0-13.5V20" />
            </svg>
            Tagebuch
          </a>
          <a href="/einstellungen" className={`btn btn-quiet ${styles.link}`}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M4 7h9m4 0h3M4 17h3m4 0h9" />
              <circle cx="15" cy="7" r="2" />
              <circle cx="9" cy="17" r="2" />
            </svg>
            Einstellungen
          </a>
        </nav>
      </div>
    </main>
  );
}
