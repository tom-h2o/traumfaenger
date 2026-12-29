/**
 * Everything the app plays or measures goes through one audio context. iOS
 * only lets a page make sound after a tap, so `unlockAudio` must be called
 * from one; after that, tones and speech can start on their own.
 */

import type { Mode } from "@/lib/settings";
import { ownFetch } from "./pforte";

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

/** Starts the sound again if the system has paused it. Works for certain only from a tap. */
function nudge(): void {
  if (context && context.state !== "running" && document.visibilityState === "visible") {
    void context.resume().catch(() => undefined);
  }
}

let watching = false;

/**
 * iOS pauses a page's sound on its own: after a call, after Siri, when the
 * microphone is released or the app comes back from the background. Nothing
 * announces that; whatever plays next is simply not heard. So the sound is
 * started again at every chance, above all at every tap.
 */
function watchForPauses(): void {
  if (watching) return;
  watching = true;
  for (const type of ["pointerdown", "touchend", "keydown"]) {
    document.addEventListener(type, nudge, { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", nudge);
}

/** Call from a tap, before anything that waits. */
export function unlockAudio(mode: "conversation" | "speaker"): void {
  audioMode(mode);
  try {
    const Context =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    if (!context) {
      context = new Context();
      context.addEventListener("statechange", nudge);
    }
    nudge();
    watchForPauses();
  } catch {
    context = null;
  }
}

/**
 * Makes sure sound can come out right now, waiting a moment for the system if
 * it had paused it. False means: whatever is played now would not be heard.
 */
export async function wakeAudio(): Promise<boolean> {
  const audio = context;
  if (!audio) return false;
  const running = () => (audio.state as string) === "running";
  if (running()) return true;
  try {
    await Promise.race([audio.resume(), new Promise((resolve) => setTimeout(resolve, 1500))]);
  } catch {
    // Not allowed right now; the next tap will do it.
  }
  return running();
}

// --- Tones ------------------------------------------------------------------

const CHIMES = {
  /** Your turn: two soft notes upwards. */
  listen: [587, 880],
  /** Saved: a small rising figure. */
  done: [587, 740, 1175],
  /** Something needs a look at the screen: two notes downwards. */
  problem: [523, 392],
  /** Heard you, and no longer listening: one soft note. */
  taken: [698],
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

const SPEECH_TIMEOUT_MS = 12_000;
// A fixed text that is not stored yet is generated while the request waits.
const CLIP_TIMEOUT_MS = 20_000;
/** Set once the server says it has no voice, so later questions do not wait. */
let noVoice = false;

async function decode(bytes: ArrayBuffer): Promise<AudioBuffer | null> {
  const audio = context;
  if (!audio) return null;
  try {
    // The callback form also works on older Safari versions.
    return await new Promise<AudioBuffer>((resolve, reject) => {
      void audio.decodeAudioData(bytes, resolve, reject)?.catch?.(() => undefined);
    });
  } catch {
    return null;
  }
}

/** Fetches `text` as spoken audio in the voice of a mode. Null means: show the text only. */
export async function loadSpeech(
  text: string,
  options: { mode?: Mode; voice?: string; speed?: number } = {},
): Promise<AudioBuffer | null> {
  if (!context || noVoice) return null;
  try {
    const response = await ownFetch("/api/speak", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, ...options }),
      signal: AbortSignal.timeout(SPEECH_TIMEOUT_MS),
    });
    if (response.status === 503) noVoice = true;
    return response.ok ? await decode(await response.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

// --- Fixed texts ------------------------------------------------------------

// The fixed texts are the same every night, so each device keeps its copies.
// They then play at once and without a connection.
const KEPT = "tf-audio";

const clipAddress = (id: string, version: string | null) =>
  `/api/clips?id=${encodeURIComponent(id)}${version ? `&v=${encodeURIComponent(version)}` : ""}`;

const isClip = (request: Request, id: string) => new URL(request.url).searchParams.get("id") === id;

/** The copy kept on this device: of that version, or of any when `version` is null. */
async function keptClip(id: string, version: string | null): Promise<ArrayBuffer | null> {
  try {
    const store = await caches.open(KEPT);
    const hit = version
      ? await store.match(clipAddress(id, version))
      : await store.match((await store.keys()).find((request) => isClip(request, id)) ?? "/none");
    return hit ? await hit.arrayBuffer() : null;
  } catch {
    return null;
  }
}

async function keepClip(id: string, version: string, bytes: ArrayBuffer, type: string): Promise<void> {
  try {
    const store = await caches.open(KEPT);
    for (const request of await store.keys()) if (isClip(request, id)) await store.delete(request);
    await store.put(clipAddress(id, version), new Response(bytes, { headers: { "Content-Type": type } }));
  } catch {
    // Without storage the text is fetched each time.
  }
}

/**
 * The bytes of a fixed text: from this device if it holds that version,
 * otherwise from the server, which generates what is missing. `version` is null
 * when the server could not be asked; any copy on the device will do then.
 */
async function clipBytes(id: string, version: string | null): Promise<ArrayBuffer | null> {
  const kept = await keptClip(id, version);
  if (kept) return kept;
  try {
    const response = await ownFetch(clipAddress(id, version), {
      credentials: "same-origin",
      signal: AbortSignal.timeout(CLIP_TIMEOUT_MS),
    });
    if (response.ok) {
      const bytes = await response.arrayBuffer();
      const served = response.headers.get("X-Clip-Version") ?? version;
      // A copy of its own: decoding takes the bytes away.
      if (served) await keepClip(id, served, bytes.slice(0), response.headers.get("Content-Type") ?? "audio/mpeg");
      return bytes;
    }
  } catch {
    // No connection, or too slow.
  }
  // The server cannot help right now: an older recording is better than silence.
  return version ? keptClip(id, null) : null;
}

/**
 * Whatever copy of a fixed text this device holds, as audio. For when the
 * current version does not arrive in time: an older wording beats silence.
 */
export async function loadKeptClip(id: string): Promise<AudioBuffer | null> {
  if (!context) return null;
  const bytes = await keptClip(id, null);
  return bytes ? decode(bytes) : null;
}

/** Fetches one of the fixed texts as audio. */
export async function loadClip(id: string, version: string | null): Promise<AudioBuffer | null> {
  if (!context) return null;
  const bytes = await clipBytes(id, version);
  return bytes ? decode(bytes) : null;
}

/**
 * Brings the device's copies of the fixed texts up to date, one after the
 * other: all of them, or those named in `only`. Meant for a quiet moment
 * before they are needed. Needs no tap: nothing is played.
 */
export async function keepClipsReady(only?: string[]): Promise<void> {
  try {
    const response = await ownFetch("/api/clips", { credentials: "same-origin" });
    if (!response.ok) return;
    const { clips } = (await response.json()) as { clips: { id: string; version: string }[] };
    for (const clip of clips) {
      if (!only || only.includes(clip.id)) await clipBytes(clip.id, clip.version);
    }
  } catch {
    // Tried again the next time the app is opened.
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

export type Meter = {
  level: () => number;
  /** False while the audio context is paused: the level then reads 0 whatever is said. */
  measuring: () => boolean;
  close: () => void;
};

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
        // A paused context measures nothing; whoever relies on the level needs it awake.
        nudge();
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        const loudness = Math.sqrt(sum / samples.length);
        const scaled = (loudness - QUIET) / (LOUD - QUIET);
        return Math.sqrt(Math.min(1, Math.max(0, scaled)));
      },
      measuring: () => (audio.state as string) === "running",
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
