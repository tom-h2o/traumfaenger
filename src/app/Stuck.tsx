"use client";

import { useState } from "react";
import { ApiError, goToSignIn } from "@/lib/client/api";
import { discardStuck, retryStuck, type StuckRecording } from "@/lib/client/dreams";
import { formatDate } from "@/lib/dream";
import styles from "./Home.module.css";

const WHAT: Record<StuckRecording["source"], string> = {
  morgen: "Eine Traumaufnahme",
  nacht: "Eine Traumaufnahme",
  fluestern: "Eine geflüsterte Notiz",
  abend: "Eine Aufnahme",
};

/**
 * A recording that could not be saved several times. The app no longer tries
 * it by itself; it stays on the device until the person has it tried once
 * more, or discards it.
 */
export function Stuck({ recording, onChange }: { recording: StuckRecording; onChange: () => void }) {
  const [state, setState] = useState<"idle" | "trying" | "sure" | "discarding">("idle");
  const [why, setWhy] = useState({ text: recording.why, again: false });
  const busy = state === "trying" || state === "discarding";

  async function retry() {
    setState("trying");
    try {
      await retryStuck(recording.dreamId);
      onChange();
    } catch (error) {
      if (error instanceof ApiError && error.unauthenticated) return goToSignIn();
      setWhy({ text: error instanceof ApiError ? error.message : "Etwas ist schiefgegangen.", again: true });
      setState("idle");
    }
  }

  async function discard() {
    setState("discarding");
    try {
      await discardStuck(recording.dreamId);
      onChange();
    } catch {
      setWhy({ text: "Die Aufnahme konnte nicht gelöscht werden.", again: false });
      setState("idle");
    }
  }

  return (
    <div className={`stack ${styles.stuck}`} role="group" aria-label="Aufnahme, die nicht gesichert werden konnte">
      <p className="small">
        {WHAT[recording.source]} vom {formatDate(recording.date)} ließ sich mehrmals nicht sichern. Sie liegt noch
        auf diesem Gerät.
      </p>
      <p className="small dim" role="status">
        {state === "trying" ? "Wird noch einmal versucht …" : `${why.again ? "Wieder nicht gelungen" : "Grund"}: ${why.text}`}
      </p>
      {state === "sure" || state === "discarding" ? (
        <>
          <p className="small">Wirklich verwerfen? Die Aufnahme wird gelöscht und lässt sich nicht zurückholen.</p>
          <div className={styles.choices}>
            <button className="btn btn-quiet" onClick={discard} disabled={busy}>
              Ja, verwerfen
            </button>
            <button className="btn btn-quiet" onClick={() => setState("idle")} disabled={busy}>
              Behalten
            </button>
          </div>
        </>
      ) : (
        <div className={styles.choices}>
          <button className="btn btn-quiet" onClick={retry} disabled={busy}>
            Erneut versuchen
          </button>
          <button className="btn btn-quiet" onClick={() => setState("sure")} disabled={busy}>
            Verwerfen
          </button>
        </div>
      )}
    </div>
  );
}
