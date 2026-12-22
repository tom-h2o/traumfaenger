"use client";

import { useState } from "react";
import styles from "./DeleteButton.module.css";

/** The question is taller than the button it replaces: bring all of it into view. */
const reveal = (node: HTMLDivElement | null) => node?.scrollIntoView({ block: "nearest" });

/**
 * Deleting cannot be undone, so it takes two taps: one to ask, one to confirm.
 * `onDelete` deletes and then takes the deleted thing off the screen.
 */
export function DeleteButton({
  label = "Löschen",
  className,
  onDelete,
}: {
  label?: string;
  className?: string;
  onDelete: () => Promise<void>;
}) {
  const [state, setState] = useState<"idle" | "asking" | "busy" | "failed">("idle");

  async function run() {
    setState("busy");
    try {
      await onDelete();
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  if (state === "idle") {
    return (
      <button className={`btn btn-plain ${styles.ask} ${className ?? ""}`} onClick={() => setState("asking")}>
        {label}
      </button>
    );
  }
  return (
    <div className={`${styles.confirm} ${className ?? ""}`} ref={reveal}>
      <span className={`small ${state === "failed" ? "error" : "dim"}`} role={state === "failed" ? "alert" : undefined}>
        {state === "failed" ? "Das Löschen hat nicht geklappt." : "Endgültig löschen?"}
      </span>
      <div className={styles.choice}>
        <button className="btn btn-quiet" onClick={() => setState("idle")} disabled={state === "busy"}>
          Abbrechen
        </button>
        <button className={`btn ${styles.yes}`} onClick={run} disabled={state === "busy"}>
          {state === "busy" ? "Lösche …" : state === "failed" ? "Noch einmal" : "Ja, löschen"}
        </button>
      </div>
    </div>
  );
}
