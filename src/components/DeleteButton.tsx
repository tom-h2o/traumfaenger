"use client";

import { useState } from "react";

/**
 * Deleting cannot be undone, so it takes two taps: one to ask, one to confirm.
 * `onDelete` deletes and then takes the deleted thing off the screen.
 */
export function DeleteButton({
  label = "Löschen",
  onDelete,
}: {
  label?: string;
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
      <button className="btn btn-quiet" onClick={() => setState("asking")}>
        {label}
      </button>
    );
  }
  return (
    <div className="row" style={{ flexWrap: "wrap", gap: "0.25rem" }}>
      <span className={`small ${state === "failed" ? "error" : "dim"}`} role={state === "failed" ? "alert" : undefined}>
        {state === "failed" ? "Das Löschen hat nicht geklappt." : "Endgültig löschen?"}
      </span>
      <button className="btn btn-quiet error" onClick={run} disabled={state === "busy"}>
        {state === "busy" ? "Lösche …" : state === "failed" ? "Noch einmal" : "Ja, löschen"}
      </button>
      <button className="btn btn-quiet" onClick={() => setState("idle")} disabled={state === "busy"}>
        Abbrechen
      </button>
    </div>
  );
}
