"use client";

import { useEffect, useState } from "react";
import { BackAsleep } from "@/components/BackAsleep";
import { Logo } from "@/components/Logo";
import { ApiError, getJson, goToSignIn, postJson } from "@/lib/client/api";
import { keepClipsReady } from "@/lib/client/audio";
import { fetchAuthStatus } from "@/lib/client/auth";
import { uploadWaiting } from "@/lib/client/dreams";
import { waitingDreams } from "@/lib/client/queue";
import { fetchSettings } from "@/lib/client/settings";
import { localDate, weekStart, type Week } from "@/lib/dream";
import styles from "./Home.module.css";

type ModeLink = { href: string; label: string; hint: string };

const MORNING: ModeLink = { href: "/morgen", label: "Traum erzählen", hint: "nach dem Aufwachen" };
const EVENING: ModeLink = { href: "/abend", label: "Abend", hint: "vor dem Einschlafen" };
const WHISPER: ModeLink = { href: "/fluestern?los=1", label: "Flüstern", hint: "nachts ein paar Stichworte" };
const NIGHT: ModeLink = { href: "/nacht", label: "Nachtübung", hint: "nach dem Wecker" };

/** What the clock suggests: the mode that fits the hour comes first. */
function byHour(hour: number): { hello: string; first: ModeLink; others: ModeLink[]; theme?: string } {
  if (hour < 4) {
    return { hello: "Gute Nacht", first: WHISPER, others: [NIGHT, MORNING, EVENING], theme: "nacht" };
  }
  if (hour < 11) return { hello: "Guten Morgen", first: MORNING, others: [EVENING, WHISPER, NIGHT] };
  if (hour < 18) return { hello: "Guten Tag", first: MORNING, others: [EVENING, WHISPER, NIGHT] };
  return { hello: "Guten Abend", first: EVENING, others: [MORNING, WHISPER, NIGHT], theme: "abend" };
}

type Waiting = { count: number; state: "idle" | "uploading" | "offline" };

export function Home() {
  // Greeting and order depend on the device's clock, so they are filled in after loading.
  const [now, setNow] = useState<{ hour: number; sunday: boolean } | null>(null);
  const [waiting, setWaiting] = useState<Waiting>({ count: 0, state: "idle" });
  const [noDream, setNoDream] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [askBackAsleep, setAskBackAsleep] = useState(false);
  const [weekOpen, setWeekOpen] = useState(false);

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
  }, []);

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

  const plan = byHour(now?.hour ?? 12);
  const morning = plan.first === MORNING;

  return (
    <main className={`page center ${styles.home}`} data-theme={now ? plan.theme : undefined}>
      <p className={`dim ${styles.hello}`}>{now ? plan.hello : " "}</p>

      {/* Plain links throughout the app: a full page load is served from the
          offline cache, which a client-side navigation is not. */}
      <a href={plan.first.href} className={styles.start}>
        <Logo size="min(50vw, 13rem)" />
        <span className={styles.startLabel}>{plan.first.label}</span>
      </a>

      <div className={`stack ${styles.actions}`}>
        {waiting.count > 0 && (
          <p className="small amber" role="status">
            <span className={styles.dot} aria-hidden="true" />
            {waiting.count === 1 ? "1 Aufnahme wartet" : `${waiting.count} Aufnahmen warten`}
            {waiting.state === "uploading" && " und wird gerade gesichert"}
            {waiting.state === "offline" && " auf eine Verbindung"}
          </p>
        )}

        {now?.sunday && weekOpen && (
          <a href="/woche" className={`glass card ${styles.week}`}>
            <span className={styles.weekTitle}>Wochenrückblick</span>
            <span className="dim small">Zwei, drei Minuten über die Träume dieser Woche</span>
          </a>
        )}

        {/* Only in the morning: right after the practice nobody knows yet how falling asleep went. */}
        {now && morning && askBackAsleep && <BackAsleep date={localDate()} />}

        <nav className={styles.modes} aria-label="Weitere Modi">
          {plan.others.map((mode) => (
            <a key={mode.href} href={mode.href} className={`glass ${styles.mode}`}>
              <span>{mode.label}</span>
              <span className="dim small">{mode.hint}</span>
            </a>
          ))}
        </nav>

        {morning && (
          <>
            <button
              className="btn glass btn-wide"
              onClick={rememberNoDream}
              disabled={noDream === "saving" || noDream === "saved"}
            >
              {noDream === "saved" ? "Notiert: kein Traum erinnert" : "Kein Traum erinnert"}
            </button>
            {noDream === "failed" && (
              <p className="small error" role="alert">
                Das konnte gerade nicht gespeichert werden. Bitte später noch einmal tippen.
              </p>
            )}
          </>
        )}

        <div className="row">
          <a href="/traeume" className="btn btn-quiet">
            Übersicht
          </a>
          <a href="/anleitung" className="btn btn-quiet">
            Anleitung
          </a>
          <a href="/einstellungen" className="btn btn-quiet">
            Einstellungen
          </a>
        </div>
      </div>
    </main>
  );
}
