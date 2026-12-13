"use client";

import { useEffect, useState } from "react";
import { BackAsleep } from "@/components/BackAsleep";
import { ApiError, deleteJson, getJson, goToSignIn, postJson } from "@/lib/client/api";
import { keepClipsReady } from "@/lib/client/audio";
import { fetchAuthStatus } from "@/lib/client/auth";
import { darkAt } from "@/lib/client/clock";
import { uploadWaiting } from "@/lib/client/dreams";
import { waitingDreams } from "@/lib/client/queue";
import { fetchSettings } from "@/lib/client/settings";
import { localDate, weekStart, type Week } from "@/lib/dream";
import styles from "./Home.module.css";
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

/** The day and the part of it that decides what the start screen shows. */
function partOfDay(): string {
  const plan = byHour(new Date().getHours());
  return `${localDate()} ${plan.hello} ${plan.theme ?? ""}`;
}

type Waiting = { count: number; state: "idle" | "uploading" | "offline" };

export function Home() {
  // Greeting and order depend on the device's clock, so they are filled in after loading.
  const [now, setNow] = useState<{ hour: number; sunday: boolean } | null>(null);
  const [waiting, setWaiting] = useState<Waiting>({ count: 0, state: "idle" });
  const [noDream, setNoDream] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [askBackAsleep, setAskBackAsleep] = useState(false);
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
      const count = await waitingDreams();
      if (cancelled) return;
      setWaiting({ count, state: count > 0 ? "uploading" : "idle" });
      try {
        const status = await fetchAuthStatus();
        if (cancelled) return;
        if (!status.authenticated) return goToSignIn();

        // Keep the settings fresh on this device, so every mode knows them at once.
        // The spoken texts are fetched ahead as well: then evening and night
        // have their voice at once, even with a weak connection.
        void fetchSettings()
          .then((settings) => {
            if (Object.values(settings.speech).some(Boolean)) return keepClipsReady();
          })
          .catch(() => undefined);
        void getJson<{ askBackAsleep: boolean }>(`/api/morning/context?date=${localDate()}`)
          .then((context) => !cancelled && setAskBackAsleep(context.askBackAsleep))
          .catch(() => undefined);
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
          if (!cancelled) setWaiting({ count: await waitingDreams(), state: "idle" });
        }
      } catch (error) {
        if (cancelled) return;
        // Without a connection the recordings simply keep waiting.
        const offline = error instanceof ApiError && error.offline;
        setWaiting({ count: await waitingDreams(), state: offline ? "offline" : "idle" });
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
  const stops = [
    ...NIGHT_STOPS.map((stop) => (stop === MORNING ? { ...stop, extra: noDreamButton } : stop)),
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

        {/* Only in the morning: right after the practice nobody knows yet how falling asleep went. */}
        {now && morning && askBackAsleep && <BackAsleep date={localDate()} brief />}

        <div className={`row ${styles.links}`}>
          <a href="/traeume" className="btn btn-plain">
            Übersicht
          </a>
          <a href="/anleitung" className="btn btn-plain">
            Anleitung
          </a>
          <a href="/einstellungen" className="btn btn-plain">
            Einstellungen
          </a>
        </div>
      </div>
    </main>
  );
}
