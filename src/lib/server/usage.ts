import "server-only";
import { after } from "next/server";
import { appendRow } from "./tables";

const TAB = "Verbrauch";
const COLUMNS = ["Zeitpunkt", "Dienst", "Modell", "Eingabe-Tokens", "Ausgabe-Tokens"] as const;

/**
 * Notes what a model call consumed. The providers offer no reliable usage
 * lookup for a single key, so the app keeps its own count. Written after the
 * response is sent: a failed note must never cost a dream.
 */
export function recordUsage(entry: { service: string; model: string; input: number; output: number }) {
  after(async () => {
    try {
      await appendRow(TAB, COLUMNS, {
        Zeitpunkt: new Date().toISOString(),
        Dienst: entry.service,
        Modell: entry.model,
        "Eingabe-Tokens": String(entry.input),
        "Ausgabe-Tokens": String(entry.output),
      });
    } catch (error) {
      console.error("Verbrauch konnte nicht notiert werden", error);
    }
  });
}
