import "server-only";
import { clampSpeed, DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { appendRow, readRows, updateRow } from "./tables";

const TAB = "Einstellungen";
const COLUMNS = ["Einstellung", "Wert"] as const;

const yesNo = (value: boolean) => (value ? "ja" : "nein");
const isYes = (cell: string | undefined, fallback: boolean) =>
  cell === "ja" ? true : cell === "nein" ? false : fallback;
// The sheet may be edited by hand, where a German keyboard types a comma.
const toSpeed = (cell: string | undefined, fallback: number) =>
  cell ? clampSpeed(Number(cell.replace(",", "."))) : fallback;

function toRows(settings: Settings): Record<string, string> {
  return {
    Stimme: settings.voiceId,
    Stimmenname: settings.voiceName,
    "Sprachausgabe Morgen": yesNo(settings.speech.morgen),
    "Sprachausgabe Abend": yesNo(settings.speech.abend),
    "Sprachausgabe Nacht": yesNo(settings.speech.nacht),
    Morgenansage: yesNo(settings.briefing),
    "Tempo Morgen": String(settings.speed.morgen),
    "Tempo Abend": String(settings.speed.abend),
    "Tempo Nacht": String(settings.speed.nacht),
    Standardübung: settings.exercise,
    Traumbilder: yesNo(settings.images),
  };
}

function fromRows(cells: Record<string, string>): Settings {
  const d = DEFAULT_SETTINGS;
  return {
    voiceId: cells.Stimme ?? d.voiceId,
    voiceName: cells.Stimmenname ?? d.voiceName,
    speech: {
      morgen: isYes(cells["Sprachausgabe Morgen"], d.speech.morgen),
      abend: isYes(cells["Sprachausgabe Abend"], d.speech.abend),
      nacht: isYes(cells["Sprachausgabe Nacht"], d.speech.nacht),
    },
    briefing: isYes(cells.Morgenansage, d.briefing),
    speed: {
      morgen: toSpeed(cells["Tempo Morgen"], d.speed.morgen),
      abend: toSpeed(cells["Tempo Abend"], d.speed.abend),
      nacht: toSpeed(cells["Tempo Nacht"], d.speed.nacht),
    },
    exercise: cells.Standardübung === "SSILD" ? "SSILD" : cells.Standardübung === "MILD" ? "MILD" : d.exercise,
    images: isYes(cells.Traumbilder, d.images),
  };
}

// Every spoken question needs the voice and tempo; a short memory spares the
// sheet a lookup each time. Changes made in the sheet by hand show up after it.
const MEMORY_MS = 30_000;
let remembered: { settings: Settings; at: number } | null = null;

export async function loadSettings(): Promise<Settings> {
  if (remembered && Date.now() - remembered.at < MEMORY_MS) return remembered.settings;
  const rows = await readRows(TAB, COLUMNS);
  const cells = Object.fromEntries(rows.map((row) => [row.values.Einstellung, row.values.Wert]));
  const settings = fromRows(cells);
  remembered = { settings, at: Date.now() };
  return settings;
}

/** Stores the settings, writing only the rows whose value changed. */
export async function saveSettings(settings: Settings): Promise<Settings> {
  const rows = await readRows(TAB, COLUMNS);
  for (const [name, value] of Object.entries(toRows(settings))) {
    const existing = rows.find((row) => row.values.Einstellung === name);
    if (!existing) await appendRow(TAB, COLUMNS, { Einstellung: name, Wert: value });
    else if (existing.values.Wert !== value) await updateRow(TAB, COLUMNS, existing, { Wert: value });
  }
  remembered = { settings, at: Date.now() };
  return settings;
}
