"use client";

import { useState } from "react";
import { postJson } from "@/lib/client/api";
import styles from "./BackAsleep.module.css";

/**
 * Asks, the morning after a night practice, how falling asleep again went.
 * Those who are back asleep within about ten minutes have the best chances.
 * `brief` takes little room, for the start page.
 */
export function BackAsleep({ date, brief = false }: { date: string; brief?: boolean }) {
  const [state, setState] = useState<"open" | "saving" | "saved" | "failed">("open");

  async function answer(backAsleepQuickly: boolean) {
    setState("saving");
    try {
      await postJson("/api/nights", { date, backAsleepQuickly });
      setState("saved");
    } catch {
      setState("failed");
    }
  }

  if (state === "saved") {
    return (
      <p className="dim small" role="status">
        Notiert, danke.
      </p>
    );
  }
  return (
    <section className={`card stack ${brief ? styles.brief : ""}`}>
      <p>{brief ? "Nach der Übung schnell wieder eingeschlafen?" : "Bist du nach der Nachtübung schnell wieder eingeschlafen?"}</p>
      <div className="row">
        <button className="btn btn-tonal grow" onClick={() => answer(true)} disabled={state === "saving"}>
          Unter 10 Minuten
        </button>
        <button className="btn btn-tonal grow" onClick={() => answer(false)} disabled={state === "saving"}>
          Es hat gedauert
        </button>
      </div>
      {state === "failed" && (
        <p className="small error" role="alert">
          Das konnte gerade nicht gespeichert werden.
        </p>
      )}
    </section>
  );
}
