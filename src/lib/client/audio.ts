/**
 * Everything the app plays or measures goes through one audio context. iOS
 * only lets a page make sound after a tap, so `unlockAudio` must be called
 * from one; after that, tones and speech can start on their own.
 */

import type { Mode } from "@/lib/settings";

type AudioSessionType = "auto" | "playback" | "play-and-record";

let context: AudioContext | null = null;

/**
 * iOS treats page audio as background sound and silences it with the mute
 * switch. Declaring what the audio is for lifts that. Other browsers have no
 * such setting and no such switch.
 */
function declareSession(type: AudioSessionType) {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = type;
  } catch {
    // An unsupported type must not stop the recording.
  }
}

/**
 * - "conversation": the microphone is in use and the app also speaks.
 * - "speaker": the app only plays sound.
 */
export function audioMode(mode: "conversation" | "speaker") {
  declareSession(mode === "conversation" ? "play-and-record" : "playback");
}

/** Call from a tap, before anything that waits. */
export function unlockAudio(mode: "conversation" | "speaker"): void {
  audioMode(mode);
  try {
    const Context =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    context ??= new Context();
    if (context.state !== "running") void context.resume().catch(() => undefined);
  } catch {
    context = null;
  }
}

// --- Tones ------------------------------------------------------------------

const CHIMES = {
  /** Your turn: two soft notes upwards. */
  listen: [587, 880],
  /** Saved: a small rising figure. */
  done: [587, 740, 1175],
  /** Something needs a look at the screen: two notes downwards. */
  problem: [523, 392],
} as const;

const NOTE_SECONDS = 0.16;

export function chime(kind: keyof typeof CHIMES, loudness = 0.14): void {
  const audio = context;
  if (!audio) return;
  try {
    CHIMES[kind].forEach((frequency, index) => {
      const start = audio.currentTime + 0.02 + index * NOTE_SECONDS * 0.8;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(loudness, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + NOTE_SECONDS * 1.6);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + NOTE_SECONDS * 1.7);
    });
  } catch {
    // A missing tone is not worth interrupting anything for.
  }
}

// --- Speech -----------------------------------------------------------------

const SPEECH_TIMEOUT_MS = 8000;
/** Set once the server says it has no voice, so later questions do not wait. */
let noVoice = false;

async function decode(response: Response): Promise<AudioBuffer | null> {
  const audio = context;
  if (!audio || !response.ok) return null;
  const bytes = await response.arrayBuffer();
  // The callback form also works on older Safari versions.
  return new Promise<AudioBuffer>((resolve, reject) => {
    void audio.decodeAudioData(bytes, resolve, reject)?.catch?.(() => undefined);
  });
}

/** Fetches `text` as spoken audio in the voice of a mode. Null means: show the text only. */
export async function loadSpeech(
  text: string,
  options: { mode?: Mode; voice?: string; speed?: number } = {},
): Promise<AudioBuffer | null> {
  if (!context || noVoice) return null;
  try {
    const response = await fetch("/api/speak", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, ...options }),
      signal: AbortSignal.timeout(SPEECH_TIMEOUT_MS),
    });
    if (response.status === 503) noVoice = true;
    return await decode(response);
  } catch {
    return null;
  }
}

/** Fetches one of the fixed texts as audio. `version` names the stored file. */
export async function loadClip(id: string, version: string): Promise<AudioBuffer | null> {
  if (!context) return null;
  try {
    const response = await fetch(`/api/clips?id=${encodeURIComponent(id)}&v=${encodeURIComponent(version)}`, {
      credentials: "same-origin",
      signal: AbortSignal.timeout(SPEECH_TIMEOUT_MS),
    });
    return await decode(response);
  } catch {
    return null;
  }
}

export type Playback = { done: Promise<void>; stop: () => void };

/** Plays a buffer at a loudness from 0 to 1. `done` resolves when it has ended or was stopped. */
export function play(buffer: AudioBuffer, volume = 1): Playback {
  const audio = context;
  if (!audio) return { done: Promise.resolve(), stop: () => undefined };
  let finish: () => void = () => undefined;
  const done = new Promise<void>((resolve) => (finish = resolve));
  try {
    const source = audio.createBufferSource();
    const gain = audio.createGain();
    gain.gain.value = Math.min(1, Math.max(0, volume));
    source.buffer = buffer;
    source.connect(gain).connect(audio.destination);
    source.onended = finish;
    source.start();
    // If the system suspends audio, `ended` may never come; do not wait forever.
    const guard = setTimeout(finish, buffer.duration * 1000 + 1500);
    void done.then(() => clearTimeout(guard));
    return {
      done,
      stop: () => {
        try {
          source.stop();
        } catch {
          // Already ended.
        }
        finish();
      },
    };
  } catch {
    finish();
    return { done, stop: () => undefined };
  }
}

// --- Microphone level -------------------------------------------------------

export type Meter = { level: () => number; close: () => void };

// Whispering in bed sits far below normal speech, so the scale starts low.
const QUIET = 0.004;
const LOUD = 0.11;

/** Measures how loud a microphone stream is, as a value from 0 to 1. */
export function meter(stream: MediaStream): Meter | null {
  const audio = context;
  if (!audio) return null;
  try {
    const source = audio.createMediaStreamSource(stream);
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    // Safari only runs nodes that lead to the output, so end in a silent one.
    const silent = audio.createGain();
    silent.gain.value = 0;
    source.connect(analyser).connect(silent).connect(audio.destination);
    const samples = new Float32Array(analyser.fftSize);
    return {
      level() {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        const loudness = Math.sqrt(sum / samples.length);
        const scaled = (loudness - QUIET) / (LOUD - QUIET);
        return Math.sqrt(Math.min(1, Math.max(0, scaled)));
      },
      close() {
        source.disconnect();
        analyser.disconnect();
        silent.disconnect();
      },
    };
  } catch {
    return null;
  }
}
