/**
 * Notices when somebody has finished speaking, so that nobody has to open
 * their eyes and tap. It only listens to how loud the microphone is, so its
 * verdict is a guess: whoever acts on it should check the recording for words
 * before ending anything for good.
 */

export type QuietOptions = {
  /** Seconds of silence after clear speech that count as "finished". */
  quiet: number;
  /** Seconds to wait for clear speech before the verdict is "unsure". */
  unheard: number;
  /**
   * Seconds after which the verdict is "unsure" although there is clear
   * speech: the sound never settles, as with snoring in the room. Never by default.
   */
  restless?: number;
  /** Seconds after which it ends in any case. */
  limit: number;
  /**
   * Seconds of speech that make it "clear" that somebody spoke. After less,
   * the silence has to last twice as long. Short by default. Zero: that
   * somebody spoke is known already, so silence counts from the start.
   */
  heard?: number;
};

export type Verdict = {
  /** Whether clear speech was noticed. */
  heard: boolean;
  /**
   * "quiet": speech, then silence. "unsure": loudness alone does not tell;
   * no clear speech was noticed, or the sound never settled. "limit": time is up.
   */
  reason: "quiet" | "unsure" | "limit";
};

export const TICK_MS = 100;
/** The least loudness (0 to 1) that can be speech rather than the room. */
const LEAST = 0.12;
/** How far above the room's own level speech must rise. */
const ABOVE_ROOM = 0.1;
/** Sound has to hold for about this long to count as speech: a click or one breath does not. */
const HOLD_MS = 300;
/** After only a little speech, silence has to last this many times longer. */
const FAINT = 2;
const HEARD_SECONDS = 0.5;

/** How readily a sound counts as speech. Lower values hear more, breathing included. */
export type Sensitivity = {
  /** The least loudness (0 to 1) that can count. */
  least: number;
  /** How far above the room's own level it must rise. */
  aboveRoom: number;
  /** How long, in milliseconds, it must hold. */
  holdMs: number;
};

/**
 * Tells speech from the room's own sound, given one loudness reading (0 to 1)
 * every 100 ms. True while somebody seems to be speaking.
 */
export function speechDetector(
  { least, aboveRoom, holdMs }: Sensitivity = { least: LEAST, aboveRoom: ABOVE_ROOM, holdMs: HOLD_MS },
): (loudness: number) => boolean {
  let room = 1;
  /** Rises while it is loud and falls while it is not: short noises never get far. */
  let run = 0;
  return (loudness) => {
    // The room's level: follows downwards at once, upwards only slowly, so
    // that a fan or the street does not pass for speech.
    room = Math.min(loudness, room + 0.002);
    const loud = loudness > Math.max(least, room + aboveRoom);
    run = loud ? Math.min(run + TICK_MS, holdMs * 2) : Math.max(0, run - TICK_MS / 2);
    return run >= holdMs;
  };
}

/** Listens until the returned function is called, which says whether anybody spoke meanwhile. */
export function listenForSpeech(level: () => number): () => boolean {
  const speaking = speechDetector();
  let spoke = false;
  const timer = setInterval(() => {
    if (speaking(level())) spoke = true;
  }, TICK_MS);
  return () => {
    clearInterval(timer);
    return spoke;
  };
}

/**
 * Calls `onDone` once, when the speaker seems to have fallen silent. Returns a
 * function that calls the watching off.
 */
export function whenQuiet(
  level: () => number,
  options: QuietOptions,
  onDone: (verdict: Verdict) => void,
): () => void {
  const needed = (options.heard ?? HEARD_SECONDS) * 1000;
  const started = Date.now();
  const speaking = speechDetector();
  /** Speech so far, in milliseconds. Fades in silence, so that scattered noises do not add up. */
  let spoken = 0;
  let any = false;
  let clear = needed <= 0;
  let lastSpoke = started;

  const timer = setInterval(() => {
    const now = Date.now();
    if (speaking(level())) {
      spoken += TICK_MS;
      lastSpoke = now;
      any = true;
      if (spoken >= needed) clear = true;
    } else {
      spoken = Math.max(0, spoken - TICK_MS / 10);
    }

    const elapsed = (now - started) / 1000;
    const silent = (now - lastSpoke) / 1000;
    let reason: Verdict["reason"] | null = null;
    if ((any || clear) && silent >= options.quiet * (clear ? 1 : FAINT)) reason = "quiet";
    else if (elapsed >= (clear ? (options.restless ?? Infinity) : options.unheard)) reason = "unsure";
    if (elapsed >= options.limit) reason = "limit";
    if (reason) {
      clearInterval(timer);
      onDone({ heard: clear, reason });
    }
  }, TICK_MS);

  return () => clearInterval(timer);
}
