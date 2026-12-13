/**
 * Notices when somebody has finished speaking, so that nobody has to open
 * their eyes and tap. It only listens to how loud the microphone is.
 */

export type QuietOptions = {
  /** Seconds of silence after speech that count as "finished". */
  quiet: number;
  /** Seconds to wait when no speech was noticed at all. */
  unheard: number;
  /** Seconds after which it ends in any case. */
  limit: number;
  /**
   * Seconds of speech that have to add up before silence means anything.
   * Short by default: a cough is not an answer.
   */
  heard?: number;
};

const TICK_MS = 100;
/** The least loudness (0 to 1) that can be speech rather than the room. */
const LEAST = 0.12;
/** How far above the room's own level speech must rise. */
const ABOVE_ROOM = 0.1;
const HEARD_SECONDS = 0.5;

/**
 * Calls `onDone` once the speaker has fallen silent. `heard` tells whether any
 * speech was noticed; without it the microphone may simply be too quiet to
 * judge, so the recording should still be listened to. Returns a function that
 * calls the watching off.
 */
export function whenQuiet(
  level: () => number,
  options: QuietOptions,
  onDone: (heard: boolean) => void,
): () => void {
  const needed = (options.heard ?? HEARD_SECONDS) * 1000;
  const started = Date.now();
  let room = 1;
  let spoken = 0;
  let lastSpoke = 0;

  const timer = setInterval(() => {
    const now = Date.now();
    const loudness = level();
    // The room's level: follows downwards at once, upwards only slowly, so
    // that a fan or the street does not pass for speech.
    room = Math.min(loudness, room + 0.002);
    if (loudness > Math.max(LEAST, room + ABOVE_ROOM)) {
      spoken += TICK_MS;
      lastSpoke = now;
    }
    const heard = spoken >= needed;
    const elapsed = (now - started) / 1000;
    const finished = heard
      ? (now - lastSpoke) / 1000 >= options.quiet
      : elapsed >= options.unheard;
    if (finished || elapsed >= options.limit) {
      clearInterval(timer);
      onDone(heard);
    }
  }, TICK_MS);

  return () => clearInterval(timer);
}
