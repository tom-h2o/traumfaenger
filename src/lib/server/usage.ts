import "server-only";
import { after } from "next/server";
import { appendRow, readRows } from "./tables";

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

export type UsageLine = {
  service: string;
  model: string;
  calls: number;
  /** Tokens, or characters for the speech service. */
  input: number;
  output: number;
};

/** What the app consumed in a month (YYYY-MM), added up per service and model. */
export async function monthlyUsage(month: string): Promise<UsageLine[]> {
  const rows = await readRows(TAB, COLUMNS);
  const lines = new Map<string, UsageLine>();
  for (const { values } of rows) {
    if (!values.Zeitpunkt.startsWith(month)) continue;
    const key = `${values.Dienst}|${values.Modell}`;
    const line = lines.get(key) ?? { service: values.Dienst, model: values.Modell, calls: 0, input: 0, output: 0 };
    line.calls += 1;
    line.input += Number(values["Eingabe-Tokens"]) || 0;
    line.output += Number(values["Ausgabe-Tokens"]) || 0;
    lines.set(key, line);
  }
  return [...lines.values()].sort(
    (a, b) => a.service.localeCompare(b.service, "de") || a.model.localeCompare(b.model, "de"),
  );
}
