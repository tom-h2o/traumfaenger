import "server-only";
import { isNightNote, type Dream, type Night, type Week } from "@/lib/dream";
import { countSigns } from "@/lib/stats";
import {
  appendRow,
  deleteRow,
  readRows,
  replaceRows,
  updateRow,
  type Row,
  type StoredRow,
} from "./tables";
import { alone } from "./turns";

const DREAMS = "Träume";
const NIGHTS = "Nächte";
const SIGNS = "Traumzeichen";
const WEEKS = "Wochen";

/**
 * The first entry of a night is "look whether it is there, then add it". Two
 * requests that do this at the same moment both find nothing and both add: the
 * app sends a dream again while its first save still runs. So what adds to a
 * night runs alone, and looks again once it is its turn.
 */
const addingTo = <T>(date: string, work: () => Promise<T>) => alone(`nacht-${date}`, work);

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
  "Bildbeschreibung",
  "Bezug",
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

const SIGN_COLUMNS = ["Name", "Art", "Anzahl", "Zuletzt gesehen"] as const;

const WEEK_COLUMNS = [
  "Woche",
  "Zusammenfassung",
  "Neue Traumzeichen",
  "Wiederkehrende Traumzeichen",
  "Nachtübung",
  "Frage",
  "Antwort",
  "Abschluss",
  "Traumzeichen für nächste Woche",
  "Erstellt",
] as const;

const list = (cell: string) =>
  cell
    .split(/[,;]/)
    .map((item) => item.trim())
    .filter(Boolean);
const yesNo = (value: boolean | null) => (value === null ? "" : value ? "ja" : "nein");
const fromYesNo = (cell: string) => (cell === "ja" ? true : cell === "nein" ? false : null);

// --- Dreams ----------------------------------------------------------------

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
    Bildbeschreibung: dream.imagePrompt,
    Bezug: dream.relation,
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
    imagePrompt: values.Bildbeschreibung,
    relation: values.Bezug,
  };
}

const newestFirst = (a: Dream, b: Dream) =>
  b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);

/** All dreams, newest first. Rows without an ID were not written by the app. */
export async function listDreams(): Promise<Dream[]> {
  const rows = await readRows(DREAMS, DREAM_COLUMNS);
  return rows
    .filter((row) => row.values.ID)
    .map(rowToDream)
    .sort(newestFirst);
}

export async function findDream(id: string): Promise<Dream | null> {
  return (await listDreams()).find((dream) => dream.id === id) ?? null;
}

/**
 * Stores a dream and returns it as stored.
 *
 * Saving the same ID again updates the row instead of adding a second one, so
 * a retry after a dropped connection cannot duplicate an entry. With
 * `takeNightNote`, a note whispered during that night becomes part of this
 * dream: its row is completed rather than a second one written.
 */
export async function saveDream(dream: Dream, options: { takeNightNote?: boolean } = {}): Promise<Dream> {
  const find = async () => {
    const rows = await readRows(DREAMS, DREAM_COLUMNS);
    return (
      rows.find((row) => row.values.ID === dream.id) ??
      (options.takeNightNote
        ? rows.find((row) => row.values.Datum === dream.date && isNightNote(rowToDream(row)))
        : undefined)
    );
  };
  const existing =
    (await find()) ??
    (await addingTo(dream.date, async () => {
      const meanwhile = await find();
      if (!meanwhile) await appendRow(DREAMS, DREAM_COLUMNS, dreamToRow(dream));
      return meanwhile;
    }));
  if (!existing) return dream;
  // What only the stored row knows must survive a retry of the same save.
  const before = rowToDream(existing);
  const merged: Dream = {
    ...dream,
    nightNote: dream.nightNote || before.nightNote,
    interpretation: dream.interpretation || before.interpretation,
    imageUrl: dream.imageUrl || before.imageUrl,
    imagePrompt: dream.imagePrompt || before.imagePrompt,
  };
  await updateRow(DREAMS, DREAM_COLUMNS, existing, dreamToRow(merged));
  return merged;
}

/** Changes some fields of a stored dream. Null when there is no such dream. */
export async function updateDream(id: string, changes: Partial<Dream>): Promise<Dream | null> {
  const rows = await readRows(DREAMS, DREAM_COLUMNS);
  const existing = rows.find((row) => row.values.ID === id);
  if (!existing) return null;
  const dream = { ...rowToDream(existing), ...changes, id };
  await updateRow(DREAMS, DREAM_COLUMNS, existing, dreamToRow(dream));
  return dream;
}

/**
 * Whether the notes of a night already hold these words as a note of their
 * own: whole lines, so "Hund" is not taken for part of "Hundehütte".
 */
function holdsNote(notes: string, text: string): boolean {
  const lines = (value: string) => value.split("\n").map((line) => line.trim());
  const wanted = lines(text).join("\n");
  return wanted !== "" && `\n${lines(notes).join("\n")}\n`.includes(`\n${wanted}\n`);
}

/**
 * Keeps a few words whispered during the night until the morning. All notes of
 * one night share a row. Sending the same words twice changes nothing.
 */
export const addNightNote = (input: { id: string; date: string; text: string }): Promise<Dream> =>
  addingTo(input.date, () => noteDown(input));

async function noteDown(input: { id: string; date: string; text: string }): Promise<Dream> {
  const rows = await readRows(DREAMS, DREAM_COLUMNS);
  const open = rows.find((row) => row.values.Datum === input.date && isNightNote(rowToDream(row)));
  if (open) {
    const dream = rowToDream(open);
    if (holdsNote(dream.nightNote, input.text)) return dream;
    dream.nightNote = `${dream.nightNote}\n${input.text}`;
    await updateRow(DREAMS, DREAM_COLUMNS, open, dreamToRow(dream));
    return dream;
  }
  const dream: Dream = {
    id: input.id,
    date: input.date,
    createdAt: new Date().toISOString(),
    title: "",
    summary: "",
    transcript: "",
    nightNote: input.text,
    people: [],
    places: [],
    feelings: [],
    oddities: [],
    clarity: null,
    lucid: null,
    interpretation: "",
    imageUrl: "",
    imagePrompt: "",
    relation: "",
  };
  // The same recording may arrive twice after a dropped connection, and the
  // second time a dream of that morning may already have taken its words over.
  const known = rows.some(
    (row) =>
      row.values.ID === input.id ||
      (row.values.Datum === input.date && holdsNote(row.values.Nachtnotiz, input.text)),
  );
  if (!known) {
    await appendRow(DREAMS, DREAM_COLUMNS, dreamToRow(dream));
  }
  return dream;
}

/**
 * Deletes a dream or a night note for good and returns what it was, or null
 * when there is no such entry. If nothing else is left of that night, it no
 * longer counts as remembered: nothing is known about it any more.
 */
export async function deleteDream(id: string): Promise<Dream | null> {
  const rows = await readRows(DREAMS, DREAM_COLUMNS);
  const existing = rows.find((row) => row.values.ID === id);
  if (!existing) return null;
  const dream = rowToDream(existing);
  await deleteRow(DREAMS, DREAM_COLUMNS, existing);

  const othersThatNight = rows.some(
    (row) => row !== existing && row.values.ID && row.values.Datum === dream.date,
  );
  if (!othersThatNight) {
    const night = (await readRows(NIGHTS, NIGHT_COLUMNS)).find((row) => row.values.Datum === dream.date);
    if (night?.values["Traum erinnert"] === "ja") await changeNightRow(night, { "Traum erinnert": "" });
  }
  return dream;
}

// --- Nights ----------------------------------------------------------------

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

export type NightChanges = Partial<Omit<Night, "date">>;

/**
 * Notes something about a night; what is not named keeps its value. A
 * remembered dream is never overwritten by a later "no": one dream settles it.
 */
export async function setNight(date: string, changes: NightChanges): Promise<void> {
  const find = async () => (await readRows(NIGHTS, NIGHT_COLUMNS)).find((row) => row.values.Datum === date);
  const existing = await find();
  if (existing) return writeNight(date, changes, existing);
  await addingTo(date, async () => writeNight(date, changes, await find()));
}

async function writeNight(date: string, changes: NightChanges, existing: StoredRow | undefined): Promise<void> {
  const cells: Row = {};
  if (changes.remembered !== undefined && changes.remembered !== null) {
    if (changes.remembered || existing?.values["Traum erinnert"] !== "ja") {
      cells["Traum erinnert"] = yesNo(changes.remembered);
    }
  }
  if (changes.intention !== undefined) cells["Absicht vom Abend"] = changes.intention;
  if (changes.dayNote !== undefined) cells["Tagesrückblick"] = changes.dayNote;
  if (changes.exercise !== undefined) cells["Nachtübung"] = changes.exercise;
  if (changes.backAsleepQuickly !== undefined) {
    cells["Wiedereinschlafen unter 10 Minuten"] = yesNo(changes.backAsleepQuickly);
  }

  if (!existing) await appendRow(NIGHTS, NIGHT_COLUMNS, { Datum: date, ...cells });
  else if (Object.entries(cells).some(([column, cell]) => existing.values[column] !== cell)) {
    await updateRow(NIGHTS, NIGHT_COLUMNS, existing, cells);
  }
}

export const markNight = (date: string, remembered: boolean) => setNight(date, { remembered });

/** Writes cells of a night's row, and removes the row once nothing is left in it. */
async function changeNightRow(row: StoredRow, cells: Row): Promise<void> {
  const after = { ...row.values, ...cells };
  const empty = NIGHT_COLUMNS.every((column) => column === "Datum" || !after[column]);
  if (empty) await deleteRow(NIGHTS, NIGHT_COLUMNS, row);
  else await updateRow(NIGHTS, NIGHT_COLUMNS, row, cells);
}

/** The parts of a night that can be deleted on their own. */
export type NightPart = "abend" | "uebung" | "erinnert";

const PART_COLUMNS: Record<NightPart, (typeof NIGHT_COLUMNS)[number][]> = {
  abend: ["Absicht vom Abend", "Tagesrückblick"],
  uebung: ["Nachtübung", "Wiedereinschlafen unter 10 Minuten"],
  erinnert: ["Traum erinnert"],
};

/** Deletes one part of what is noted about a night. False when the night is unknown. */
export async function clearNight(date: string, part: NightPart): Promise<boolean> {
  const row = (await readRows(NIGHTS, NIGHT_COLUMNS)).find((candidate) => candidate.values.Datum === date);
  if (!row) return false;
  await changeNightRow(row, Object.fromEntries(PART_COLUMNS[part].map((column) => [column, ""])));
  return true;
}

// --- Dream signs -----------------------------------------------------------

/** Rewrites the sheet of dream signs from the dreams, so nobody has to keep it. */
export async function rewriteSigns(dreams: Dream[]): Promise<void> {
  await replaceRows(
    SIGNS,
    SIGN_COLUMNS,
    countSigns(dreams).map((sign) => ({
      Name: sign.name,
      Art: sign.kind,
      Anzahl: String(sign.count),
      "Zuletzt gesehen": sign.lastSeen,
    })),
  );
}

// --- Weekly reviews --------------------------------------------------------

function weekToRow(week: Week): Row {
  return {
    Woche: week.start,
    Zusammenfassung: week.summary,
    "Neue Traumzeichen": week.newSigns.join(", "),
    "Wiederkehrende Traumzeichen": week.recurringSigns.join(", "),
    Nachtübung: week.exercise,
    Frage: week.question,
    Antwort: week.answer,
    Abschluss: week.closing,
    "Traumzeichen für nächste Woche": week.nextSign,
    Erstellt: week.createdAt,
  };
}

function rowToWeek({ values }: StoredRow): Week {
  return {
    start: values.Woche,
    summary: values.Zusammenfassung,
    newSigns: list(values["Neue Traumzeichen"]),
    recurringSigns: list(values["Wiederkehrende Traumzeichen"]),
    exercise: values["Nachtübung"],
    question: values.Frage,
    answer: values.Antwort,
    closing: values.Abschluss,
    nextSign: values["Traumzeichen für nächste Woche"],
    createdAt: values.Erstellt,
  };
}

/** All weekly reviews, newest first. */
export async function listWeeks(): Promise<Week[]> {
  const rows = await readRows(WEEKS, WEEK_COLUMNS);
  return rows
    .filter((row) => row.values.Woche)
    .map(rowToWeek)
    .sort((a, b) => b.start.localeCompare(a.start));
}

/** Deletes a weekly review. False when there is none for that week. */
export async function deleteWeek(start: string): Promise<boolean> {
  const row = (await readRows(WEEKS, WEEK_COLUMNS)).find((candidate) => candidate.values.Woche === start);
  if (!row) return false;
  await deleteRow(WEEKS, WEEK_COLUMNS, row);
  return true;
}

export async function saveWeek(week: Week): Promise<void> {
  const rows = await readRows(WEEKS, WEEK_COLUMNS);
  const existing = rows.find((row) => row.values.Woche === week.start);
  if (existing) await updateRow(WEEKS, WEEK_COLUMNS, existing, weekToRow(week));
  else await appendRow(WEEKS, WEEK_COLUMNS, weekToRow(week));
}
