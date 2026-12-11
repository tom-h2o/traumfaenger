"use client";

import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { ApiError, goToSignIn, postJson } from "@/lib/client/api";
import { fetchAuthStatus } from "@/lib/client/auth";
import { uploadWaitingDreams } from "@/lib/client/dreams";
import { waitingDreams } from "@/lib/client/queue";
import { localDate } from "@/lib/dream";
import styles from "./Home.module.css";

function greeting(hour: number): string {
  if (hour < 4) return "Gute Nacht";
  if (hour < 11) return "Guten Morgen";
  if (hour < 18) return "Guten Tag";
  return "Guten Abend";
}

type Waiting = { count: number; state: "idle" | "uploading" | "offline" };

export function Home() {
  // The greeting depends on the device's clock, so it is filled in after loading.
  const [hello, setHello] = useState("");
  const [waiting, setWaiting] = useState<Waiting>({ count: 0, state: "idle" });
  const [noDream, setNoDream] = useState<"idle" | "saving" | "saved" | "failed">("idle");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setHello(greeting(new Date().getHours()));
      const count = await waitingDreams();
      if (cancelled) return;
      setWaiting({ count, state: count > 0 ? "uploading" : "idle" });
      try {
        const status = await fetchAuthStatus();
        if (cancelled) return;
        if (!status.authenticated) return goToSignIn();
        if (count > 0) {
          await uploadWaitingDreams();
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

  return (
    <main className={`page center ${styles.home}`}>
      <p className={`dim ${styles.hello}`}>{hello || " "}</p>

      {/* Plain links throughout the app: a full page load is served from the
          offline cache, which a client-side navigation is not. */}
      <a href="/morgen" className={styles.start}>
        <Logo size="min(62vw, 16rem)" />
        <span className={styles.startLabel}>Traum erzählen</span>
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

        <a href="/traeume" className="btn btn-quiet">
          Übersicht
        </a>
      </div>
    </main>
  );
}
