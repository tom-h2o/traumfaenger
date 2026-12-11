import type { Dream, FollowUp } from "@/lib/dream";
import { postAudio, postJson } from "./api";
import { queued, removeDream, type QueuedRecording } from "./queue";

export const transcribe = async (audio: Blob): Promise<string> =>
  (await postAudio<{ text: string }>("/api/transcribe", audio)).text;

/** Transcribes several pieces in order and joins them into one text. */
export async function transcribeAll(pieces: Blob[]): Promise<string> {
  const texts: string[] = [];
  for (const piece of pieces) texts.push(await transcribe(piece));
  return texts.filter(Boolean).join(" ");
}

export type SavedDream = { dream: Dream; complete: boolean };

/** Saves the dream and, once it is safe on the server, clears its recordings. */
export async function saveDream(input: {
  id: string;
  date: string;
  transcript: string;
  followUps: FollowUp[];
}): Promise<SavedDream> {
  const saved = await postJson<SavedDream>("/api/dreams", input);
  await removeDream(input.id);
  return saved;
}

function groupByDream(recordings: QueuedRecording[]): QueuedRecording[][] {
  const groups = new Map<string, QueuedRecording[]>();
  for (const recording of recordings) {
    groups.set(recording.dreamId, [...(groups.get(recording.dreamId) ?? []), recording]);
  }
  return [...groups.values()];
}

/**
 * Uploads dreams whose recordings are still waiting on this device, for
 * example after a night without a connection. No further questions are asked;
 * the entry is written from what was recorded. Returns how many were saved.
 */
export async function uploadWaitingDreams(): Promise<number> {
  let saved = 0;
  for (const group of groupByDream(await queued())) {
    const { dreamId, date } = group[0];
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
      continue;
    }
    await saveDream({ id: dreamId, date, transcript: transcript || "(nichts verständlich)", followUps });
    saved += 1;
  }
  return saved;
}
