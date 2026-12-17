import type { FollowUp } from "@/lib/dream";

/** A dream being typed, kept on the device until it is saved. */
export type Draft = {
  id: string;
  date: string;
  transcript: string;
  followUps: FollowUp[];
  /** The question waiting for an answer, if any. */
  question: string;
  /** What has been typed as the answer to it so far. */
  answer?: string;
};

const KEY = "tf-getippt";

/**
 * The draft not saved yet, if there is one, from whichever morning: it is
 * only ever removed once the dream is saved, and keeps the date of its morning.
 */
export function loadDraft(): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(KEY) ?? "null") as Draft | null;
    return draft && typeof draft.id === "string" && typeof draft.transcript === "string" ? draft : null;
  } catch {
    return null;
  }
}

export function storeDraft(draft: Draft): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Full or switched off: typing still works, only a reload would lose it.
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing kept.
  }
}
