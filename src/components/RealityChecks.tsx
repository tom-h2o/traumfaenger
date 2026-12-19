"use client";

import { useEffect, useState } from "react";
import { pushState, sendTest, turnOff, turnOn, type PushState } from "@/lib/client/push";

/**
 * The switch for reality checks on this device. Each device is signed up on
 * its own, so the switch shows what holds for the one in hand.
 */
export function RealityChecks() {
  const [state, setState] = useState<PushState | "loading">("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<"" | "sent" | "failed">("");

  useEffect(() => {
    pushState()
      .then(setState)
      .catch(() => setState("unsupported"));
  }, []);

  async function run(work: () => Promise<PushState | void>) {
    setBusy(true);
    setNote("");
    try {
      const next = await work();
      if (next) setState(next);
      else setNote("sent");
    } catch {
      setNote("failed");
    } finally {
      setBusy(false);
    }
  }

  const on = state === "on";
  return (
    <section className="card stack">
      <h2 id="realitaetschecks">Realitätschecks</h2>
      <div className="row spread">
        <span id="realitaetschecks-wann" className="dim small">
          Dreimal am Tag, zwischen 9 und 21 Uhr, zu zufälligen Zeiten
        </span>
        {(state === "on" || state === "off") && (
          <button
            className="switch"
            role="switch"
            aria-checked={on}
            aria-labelledby="realitaetschecks"
            aria-describedby="realitaetschecks-wann"
            disabled={busy}
            onClick={() => run(on ? turnOff : turnOn)}
          />
        )}
      </div>
      <p className="dim small">
        Eine kurze Mitteilung fragt, ob du gerade träumst. Wer das am Tag prüft, prüft es irgendwann auch im Traum und
        merkt es.
      </p>
      {state === "unsupported" && (
        <p className="dim small">
          Auf dem iPhone geht das nur in der App vom Home-Bildschirm: In Safari auf „Teilen“, dann „Zum
          Home-Bildschirm“, und die App von dort öffnen.
        </p>
      )}
      {state === "denied" && (
        <p className="dim small">
          Mitteilungen sind für den Traumfänger abgeschaltet. Erlaube sie in den Einstellungen des iPhones unter
          „Mitteilungen“, dann kannst du die Checks hier einschalten.
        </p>
      )}
      {on && (
        <button className="btn btn-tonal" disabled={busy} onClick={() => run(sendTest)}>
          Probe schicken
        </button>
      )}
      {note === "sent" && (
        <p className="dim small" role="status">
          Gesendet. Die Mitteilung kommt in ein paar Sekunden.
        </p>
      )}
      {note === "failed" && (
        <p className="small error" role="alert">
          Das hat nicht geklappt. Versuch es noch einmal.
        </p>
      )}
    </section>
  );
}
