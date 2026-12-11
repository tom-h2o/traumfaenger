import "server-only";
import type { Dream, Night } from "@/lib/dream";
import { appendRow, readRows, updateRow, type Row, type StoredRow } from "./tables";

const DREAMS = "Träume";
const NIGHTS = "Nächte";

const DREAM_COLUMNS = [
  "ID",
  "Datum",
  "Titel",
  "Zusammenfassung",
  "Originaltext",
  "Nachtnotiz",
  "Personen",
  "Orte",
  "Gefühle",
  "Seltsames",
  "Klarheit",
  "Luzid",
  "Deutung",
  "Bild-Link",
  "Erstellt",
] as const;

const NIGHT_COLUMNS = [
  "Datum",
  "Traum erinnert",
  "Absicht vom Abend",
  "Tagesrückblick",
  "Nachtübung",
  "Wiedereinschlafen unter 10 Minuten",
] as const;

const list = (cell: string) =>
  cell
    .split(/[,;]/)
    .map((item) => item.trim())
    .filter(Boolean);
const yesNo = (value: boolean | null) => (value === null ? "" : value ? "ja" : "nein");
const fromYesNo = (cell: string) => (cell === "ja" ? true : cell === "nein" ? false : null);

function dreamToRow(dream: Dream): Row {
  return {
    ID: dream.id,
    Datum: dream.date,
    Titel: dream.title,
    Zusammenfassung: dream.summary,
    Originaltext: dream.transcript,
    Nachtnotiz: dream.nightNote,
    Personen: dream.people.join(", "),
    Orte: dream.places.join(", "),
    Gefühle: dream.feelings.join(", "),
    Seltsames: dream.oddities.join(", "),
    Klarheit: dream.clarity === null ? "" : String(dream.clarity),
    Luzid: yesNo(dream.lucid),
    Deutung: dream.interpretation,
    "Bild-Link": dream.imageUrl,
    Erstellt: dream.createdAt,
  };
}

function rowToDream({ values }: StoredRow): Dream {
  const clarity = Number(values.Klarheit);
  return {
    id: values.ID,
    date: values.Datum,
    createdAt: values.Erstellt,
    title: values.Titel,
    summary: values.Zusammenfassung,
    transcript: values.Originaltext,
    nightNote: values.Nachtnotiz,
    people: list(values.Personen),
    places: list(values.Orte),
    feelings: list(values.Gefühle),
    oddities: list(values.Seltsames),
    clarity: clarity >= 1 && clarity <= 5 ? clarity : null,
    lucid: fromYesNo(values.Luzid),
    interpretation: values.Deutung,
    imageUrl: values["Bild-Link"],
  };
}

/** All dreams, newest first. Rows without an ID were not written by the app. */
export async function listDreams(): Promise<Dream[]> {
  const rows = await readRows(DREAMS, DREAM_COLUMNS);
  return rows
    .filter((row) => row.values.ID)
    .map(rowToDream)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

/**
 * Stores a dream. Saving the same ID again updates the row instead of adding a
 * second one, so a retry after a dropped connection cannot duplicate an entry.
 */
export async function saveDream(dream: Dream): Promise<void> {
  const rows = await readRows(DREAMS, DREAM_COLUMNS);
  const existing = rows.find((row) => row.values.ID === dream.id);
  if (existing) await updateRow(DREAMS, DREAM_COLUMNS, existing, dreamToRow(dream));
  else await appendRow(DREAMS, DREAM_COLUMNS, dreamToRow(dream));
}

function rowToNight({ values }: StoredRow): Night {
  const exercise = values["Nachtübung"];
  return {
    date: values.Datum,
    remembered: fromYesNo(values["Traum erinnert"]),
    intention: values["Absicht vom Abend"],
    dayNote: values["Tagesrückblick"],
    exercise: exercise === "keine" || exercise === "MILD" || exercise === "SSILD" ? exercise : "",
    backAsleepQuickly: fromYesNo(values["Wiedereinschlafen unter 10 Minuten"]),
  };
}

export async function listNights(): Promise<Night[]> {
  const rows = await readRows(NIGHTS, NIGHT_COLUMNS);
  return rows.filter((row) => row.values.Datum).map(rowToNight);
}

/**
 * Notes whether a dream was remembered for a night. A "yes" is never
 * overwritten by a later "no": one remembered dream settles the night.
 */
export async function markNight(date: string, remembered: boolean): Promise<void> {
  const rows = await readRows(NIGHTS, NIGHT_COLUMNS);
  const existing = rows.find((row) => row.values.Datum === date);
  if (!existing) {
    await appendRow(NIGHTS, NIGHT_COLUMNS, { Datum: date, "Traum erinnert": yesNo(remembered) });
  } else if (existing.values["Traum erinnert"] !== "ja") {
    await updateRow(NIGHTS, NIGHT_COLUMNS, existing, { "Traum erinnert": yesNo(remembered) });
  }
}
