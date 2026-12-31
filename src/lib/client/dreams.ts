import type { Dream, FollowUp } from "@/lib/dream";
import { ApiError, postAudio, postJson } from "./api";
import { forget } from "./kept";
import { queued, removeDream, type QueuedRecording, type RecordingSource } from "./queue";

/** What a recording holds, so the speech recognition knows what to expect. */
export type RecordingKind = "traum" | "fluestern" | "satz";

export const transcribe = async (audio: Blob, kind: RecordingKind = "traum"): Promise<string> =>
  (await postAudio<{ text: string }>(`/api/transcribe?art=${kind}`, audio)).text;

/** Transcribes several pieces in order and joins them into one text. */
export async function transcribeAll(pieces: Blob[], kind: RecordingKind = "traum"): Promise<string> {
  const texts: string[] = [];
  for (const piece of pieces) texts.push(await transcribe(piece, kind));
  return texts.filter(Boolean).join(" ");
}

export type SavedDream = {
  dream: Dream;
  /** False when the entry could not be written and only the spoken text was stored. */
  complete: boolean;
  /** True while a picture is being drawn in the background. */
  drawing: boolean;
};

/** Saves the dream and, once it is safe on the server, clears its recordings. */
export async function saveDream(input: {
  id: string;
  date: string;
  transcript: string;
  followUps: FollowUp[];
  source?: "morgen" | "nacht";
}): Promise<SavedDream> {
  const saved = await postJson<SavedDream>("/api/dreams", input, { slow: true });
  // The list of dreams kept on this device is out of date now.
  forget("traeume");
  await removeDream(input.id);
  return saved;
}

/** Stores a few whispered words for the morning and clears their recordings. */
export async function saveNightNote(input: { id: string; date: string; text: string }): Promise<void> {
  await postJson("/api/night-notes", input);
  forget("traeume");
  await removeDream(input.id);
}

function groupByDream(recordings: QueuedRecording[]): QueuedRecording[][] {
  const groups = new Map<string, QueuedRecording[]>();
  for (const recording of recordings) {
    groups.set(recording.dreamId, [...(groups.get(recording.dreamId) ?? []), recording]);
  }
  return [...groups.values()];
}

const NOTE_LENGTH = 2000;

/** Stands where a piece of a recording could not be read. The speech recognition marks single words the same way. */
const UNREADABLE = "[unverständlich]";

/** Turns the waiting recordings of one dream, night note or evening into its entry. */
async function upload(all: QueuedRecording[]): Promise<boolean> {
  const { dreamId, date } = all[0];
  const source: RecordingSource = all[0].source ?? "morgen";
  // A piece of silence was left out when the words were first read, and is left out here too.
  const group = all.filter((recording) => !recording.silent);

  // The speech recognition refuses some pieces for good (422). One such piece
  // must not keep the rest of a dream from being saved: it is marked in the
  // text. Only when not a single word could be read does the upload fail, and
  // the recordings stay on the device.
  const seen = { words: false, refused: null as ApiError | null };
  const readAll = async (pieces: Blob[], kind: RecordingKind = "traum") => {
    const texts: string[] = [];
    for (const piece of pieces) {
      try {
        const text = await transcribe(piece, kind);
        if (!text) continue;
        texts.push(text);
        seen.words = true;
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 422)) throw error;
        seen.refused = error;
        texts.push(UNREADABLE);
      }
    }
    return texts.join(" ");
  };
  const somethingRead = () => {
    if (!seen.words && seen.refused) throw seen.refused;
  };

  if (source === "fluestern") {
    const text = await readAll(group.map((recording) => recording.audio), "fluestern");
    somethingRead();
    // A note holds a few words. What is longer is cut, or it would be refused for good.
    if (text) await saveNightNote({ id: dreamId, date, text: text.slice(0, NOTE_LENGTH) });
    else await removeDream(dreamId);
    return Boolean(text);
  }

  if (source === "abend") {
    // An evening whose answers did not reach the server: day note and wish are stored for its night.
    const said = (topic: string) =>
      readAll(group.filter((recording) => recording.question === topic).map((recording) => recording.audio), "satz");
    const dayNote = (await said("tag")).slice(0, NOTE_LENGTH);
    const wish = (await said("wunsch")).slice(0, NOTE_LENGTH);
    somethingRead();
    if (dayNote || wish) await postJson("/api/evening", { date, dayNote, wish }, { slow: true });
    await removeDream(dreamId);
    return Boolean(dayNote || wish);
  }

  const story = group.filter((recording) => !recording.question);
  const transcript = await readAll(story.map((recording) => recording.audio));

  const followUps: FollowUp[] = [];
  for (const question of new Set(group.map((r) => r.question).filter(Boolean))) {
    const pieces = group.filter((recording) => recording.question === question);
    const answer = await readAll(pieces.map((recording) => recording.audio));
    if (answer) followUps.push({ question, answer });
  }

  somethingRead();
  if (!transcript && followUps.length === 0) {
    // Nothing audible was recorded; there is no dream to keep.
    await removeDream(dreamId);
    return false;
  }
  await saveDream({ id: dreamId, date, transcript: transcript || "(nichts verständlich)", followUps, source });
  return true;
}

/** After this many failures a recording is no longer tried by itself. */
const TRIES = 3;
const FAILURES = "tf-fehlversuche";

/** Trouble on the server's side counts once an hour at most, so that an afternoon without it sets nothing aside. */
const SPACING_MS = 60 * 60 * 1000;

type Failures = Record<string, { count: number; why: string; at?: number }>;

/** How often each waiting recording has failed. A device that keeps no notes has none. */
function failures(): Failures {
  try {
    return (JSON.parse(localStorage.getItem(FAILURES) ?? "{}") as Failures) ?? {};
  } catch {
    return {};
  }
}

function noteFailures(change: (all: Failures) => void): void {
  try {
    const all = failures();
    change(all);
    localStorage.setItem(FAILURES, JSON.stringify(all));
  } catch {
    // Nothing is counted then, and the recording is tried at every visit.
  }
}

const GAVE_UP = "Die Aufnahme konnte nicht gesichert werden.";

/** The server has looked at this recording and will not take it: the same again the next time. */
const refused = (error: unknown) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 429;

function failed(dreamId: string, error: unknown, count?: number): void {
  noteFailures((all) => {
    const before = all[dreamId];
    const now = Date.now();
    // Anything else may be the server's trouble and pass by itself.
    const counts = refused(error) || !before?.at || now - before.at >= SPACING_MS;
    if (count === undefined && !counts) return;
    const why = error instanceof ApiError ? error.message : GAVE_UP;
    all[dreamId] = { count: count ?? (before?.count ?? 0) + 1, why, at: now };
  });
}

const worked = (dreamId: string) => noteFailures((all) => delete all[dreamId]);

/** Trying again later helps: no connection, no sign-in, or the dream is being written right now. */
const passing = (error: unknown) =>
  error instanceof ApiError && (error.offline || error.unauthenticated || error.status === 409);

/** A recording that failed so often that it is only tried again when asked. */
export type StuckRecording = { dreamId: string; date: string; source: RecordingSource; why: string };

export async function stuckRecordings(): Promise<StuckRecording[]> {
  const groups = groupByDream(await queued());
  const all = failures();
  // What is no longer waiting needs no count.
  const gone = Object.keys(all).filter((id) => !groups.some((group) => group[0].dreamId === id));
  if (gone.length > 0) noteFailures((kept) => gone.forEach((id) => delete kept[id]));
  return groups
    .filter((group) => (all[group[0].dreamId]?.count ?? 0) >= TRIES)
    .map(([first]) => ({
      dreamId: first.dreamId,
      date: first.date,
      source: first.source ?? "morgen",
      why: all[first.dreamId].why,
    }));
}

/** Tries a stuck recording once more. If that fails as well, it stays set aside. */
export async function retryStuck(dreamId: string): Promise<boolean> {
  try {
    const saved = await uploadOne(dreamId);
    worked(dreamId);
    return saved;
  } catch (error) {
    if (!passing(error)) failed(dreamId, error, TRIES);
    throw error;
  }
}

/** Deletes a stuck recording for good. */
export async function discardStuck(dreamId: string): Promise<void> {
  await removeDream(dreamId);
  worked(dreamId);
}

/**
 * Uploads what still waits on this device, for example after a night without
 * a connection. No further questions are asked; entries are written from what
 * was recorded. Returns how many were saved.
 *
 * A recording that fails does not hold back the others: each is tried, and the
 * first failure is thrown at the end. Without a connection or a sign-in none
 * of them can work, so the rest is left for later. One that has failed several
 * times is set aside: it stays on the device and is shown with the choice to
 * try again or to discard it (see `stuckRecordings`).
 */
export function uploadWaiting(): Promise<number> {
  // The start page asks whenever it is looked at afresh. A second run over
  // the same recordings would read, and pay for, each of them twice.
  running ??= uploadAll().finally(() => {
    running = null;
  });
  return running;
}

let running: Promise<number> | null = null;

async function uploadAll(): Promise<number> {
  let saved = 0;
  let failure: unknown = null;
  const counts = failures();
  for (const group of groupByDream(await queued())) {
    const { dreamId } = group[0];
    if ((counts[dreamId]?.count ?? 0) >= TRIES) continue;
    try {
      if (await upload(group)) saved += 1;
      worked(dreamId);
    } catch (error) {
      if (error instanceof ApiError && (error.offline || error.unauthenticated)) throw error;
      if (!passing(error)) failed(dreamId, error);
      failure ??= error;
    }
  }
  if (failure) throw failure;
  return saved;
}

/** Uploads the recordings of one dream or night note right away. */
export async function uploadOne(dreamId: string): Promise<boolean> {
  const group = (await queued()).filter((recording) => recording.dreamId === dreamId);
  return group.length > 0 ? upload(group) : false;
}
