import { clip as clipText, readingSeconds, type Step } from "@/lib/clips";
import { VOLUME, type Mode, type Settings } from "@/lib/settings";
import { getJson } from "./api";
import { loadClip, loadKeptClip, loadSpeech, play, wakeAudio, type Playback } from "./audio";

type Overview = { clips: { id: string; version: string }[] };

/**
 * The app's voice in one mode. It plays the fixed texts from storage and
 * speaks everything else live; when it cannot, it says so by returning null
 * and the screen carries the text alone.
 */
export type Voice = {
  /** Whether the app speaks in this mode at all. */
  enabled: boolean;
  /**
   * Plays a fixed text. If its audio is not there within `patience`
   * milliseconds, null comes back and nothing is played later either.
   */
  clip: (id: string, volume?: number, patience?: number) => Promise<Playback | null>;
  /** Speaks any text live, with the same rule. */
  text: (text: string, volume?: number, patience?: number) => Promise<Playback | null>;
};

const PATIENCE_MS = 12_000;

const within = <T,>(work: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([work, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

const SILENT: Voice = {
  enabled: false,
  clip: async () => null,
  text: async () => null,
};

/**
 * Prepares the voice for a mode and starts fetching the fixed texts named in
 * `clips`. Call after `unlockAudio`, from the tap that starts the mode.
 */
export function openVoice(mode: Mode, settings: Settings, clips: string[]): Voice {
  if (!settings.speech[mode]) return SILENT;

  // The list says which version of each text is current. A hanging connection
  // must not hold anything up: without the list, the device's own copies play.
  const overview = within(
    getJson<Overview>("/api/clips").catch(() => null),
    5000,
  );
  const buffers = new Map<string, Promise<AudioBuffer | null>>();
  const buffer = (id: string) => {
    let loading = buffers.get(id);
    if (!loading) {
      const attempt = overview.then((data) =>
        loadClip(id, data?.clips.find((entry) => entry.id === id)?.version ?? null),
      );
      loading = attempt;
      buffers.set(id, attempt);
      // A failed attempt is not the last word: the next line tries again.
      void attempt.then((audio) => {
        if (!audio && buffers.get(id) === attempt) buffers.delete(id);
      });
    }
    return loading;
  };
  clips.forEach(buffer);

  /** Plays, unless the system would swallow the sound right now. */
  const heard = async (audio: AudioBuffer | null, volume: number) =>
    audio && (await wakeAudio()) ? play(audio, volume * VOLUME[mode]) : null;

  return {
    enabled: true,
    clip: async (id, volume = 1, patience = PATIENCE_MS) =>
      // Not there in time, say because it is still being generated: the device's older copy will do.
      heard((await within(buffer(id), patience)) ?? (await loadKeptClip(id)), volume),
    text: async (text, volume = 1, patience = PATIENCE_MS) =>
      heard(await within(loadSpeech(text, { mode }), patience), volume),
  };
}

/** A pause that can be cut short. */
export function wait(seconds: number): Playback {
  let finish: () => void = () => undefined;
  const done = new Promise<void>((resolve) => (finish = resolve));
  const timer = setTimeout(finish, seconds * 1000);
  return {
    done,
    stop: () => {
      clearTimeout(timer);
      finish();
    },
  };
}

export type Run = {
  /** Resolves when the last line has been spoken, or the run was stopped. */
  done: Promise<void>;
  /** Jumps to the next line. */
  skip: () => void;
  stop: () => void;
};

/**
 * Leads through a guided exercise: speaks each line, then leaves its pause.
 * Without audio a line stays on screen for as long as reading it takes.
 */
export function runExercise(
  steps: Step[],
  voice: Voice,
  onStep: (index: number) => void,
  /** Called when a line could not be spoken although the voice is on. */
  onSilent?: (index: number) => void,
): Run {
  let stopped = false;
  let current: Playback | null = null;

  const done = (async () => {
    for (const [index, step] of steps.entries()) {
      if (stopped) return;
      onStep(index);
      let skipped = false;
      const interruptible = async (playback: Playback) => {
        current = { ...playback, stop: () => ((skipped = true), playback.stop()) };
        await playback.done;
      };
      const spoken = await voice.clip(step.clip, step.volume);
      if (stopped) return spoken?.stop();
      if (!spoken && voice.enabled) onSilent?.(index);
      await interruptible(spoken ?? wait(readingSeconds(clipText(step.clip).text)));
      if (stopped) return;
      if (!skipped) await interruptible(wait(step.pause));
    }
  })();

  return {
    done,
    skip: () => current?.stop(),
    stop: () => {
      stopped = true;
      current?.stop();
    },
  };
}
