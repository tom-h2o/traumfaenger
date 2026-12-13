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

/** Turns the waiting recordings of one dream, night note or evening into its entry. */
async function upload(group: QueuedRecording[]): Promise<boolean> {
  const { dreamId, date } = group[0];
  const source: RecordingSource = group[0].source ?? "morgen";

  if (source === "fluestern") {
    const text = await transcribeAll(group.map((recording) => recording.audio), "fluestern");
    // A note holds a few words. What is longer is cut, or it would be refused for good.
    if (text) await saveNightNote({ id: dreamId, date, text: text.slice(0, NOTE_LENGTH) });
    else await removeDream(dreamId);
    return Boolean(text);
  }

  if (source === "abend") {
    // An evening whose answers did not reach the server: day note and wish are stored for its night.
    const said = (topic: string) =>
      transcribeAll(group.filter((recording) => recording.question === topic).map((recording) => recording.audio), "satz");
    const dayNote = (await said("tag")).slice(0, NOTE_LENGTH);
    const wish = (await said("wunsch")).slice(0, NOTE_LENGTH);
    if (dayNote || wish) await postJson("/api/evening", { date, dayNote, wish }, { slow: true });
    await removeDream(dreamId);
    return Boolean(dayNote || wish);
  }

  const story = group.filter((recording) => !recording.question);
  const transcript = await transcribeAll(story.map((recording) => recording.audio));

  const followUps: FollowUp[] = [];
  for (const question of new Set(group.map((r) => r.question).filter(Boolean))) {
    const pieces = group.filter((recording) => recording.question === question);
    const answer = await transcribeAll(pieces.map((recording) => recording.audio));
    if (answer) followUps.push({ question, answer });
  }

  if (!transcript && followUps.length === 0) {
    // Nothing audible was recorded; there is no dream to keep.
    await removeDream(dreamId);
    return false;
  }
  await saveDream({ id: dreamId, date, transcript: transcript || "(nichts verständlich)", followUps, source });
  return true;
}

/**
 * Uploads what still waits on this device, for example after a night without
 * a connection. No further questions are asked; entries are written from what
 * was recorded. Returns how many were saved.
 *
 * A recording that fails does not hold back the others: each is tried, and the
 * first failure is thrown at the end. Without a connection or a sign-in none
 * of them can work, so the rest is left for later.
 */
export async function uploadWaiting(): Promise<number> {
  let saved = 0;
  let failure: unknown = null;
  for (const group of groupByDream(await queued())) {
    try {
      if (await upload(group)) saved += 1;
    } catch (error) {
      if (error instanceof ApiError && (error.offline || error.unauthenticated)) throw error;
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
