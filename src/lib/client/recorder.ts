/**
 * Microphone recording in segments. A request to our server may carry at most
 * about 4 MB, so a long account is cut into pieces that each stay below that.
 * The microphone stays open between recordings of one conversation, which
 * avoids a second permission prompt and a delay before each answer.
 */

import { meter, type Meter } from "./audio";
import { HeardLog } from "./heard";
import { TICK_MS } from "./quiet";

// Two minutes stay below the limit even if a browser ignores the bitrate hint.
const SEGMENT_MS = 2 * 60 * 1000;
// Plenty for speech, and keeps uploads small on a weak connection.
const BITS_PER_SECOND = 32_000;

const MIME_TYPES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"];

export function recordingSupported(): boolean {
  return typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

export class Recorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private onSegment: ((audio: Blob) => void) | null = null;
  private segmentDone: Promise<void> = Promise.resolve();
  private meter: Meter | null = null;
  private heard = new HeardLog();
  private listening: ReturnType<typeof setInterval> | null = null;

  /**
   * `whisper` leaves the noise filter off: it is made for a normal voice and
   * tends to swallow whispering along with the noise.
   */
  constructor(private options: { whisper?: boolean } = {}) {}

  /** Asks for the microphone. Must be called from a tap. */
  async open(): Promise<void> {
    // After the app was in the background, iOS may have ended the old stream.
    const live = this.stream?.getTracks().every((track) => track.readyState === "live");
    if (live) return;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: !this.options.whisper, autoGainControl: true },
    });
    this.meter?.close();
    this.meter = meter(this.stream);
    this.heard.distrust();
  }

  /** How loud the microphone is right now, from 0 to 1. Zero while not recording. */
  level(): number {
    return this.recorder ? (this.meter?.level() ?? 0) : 0;
  }

  get recording(): boolean {
    return this.recorder !== null;
  }

  /** Starts recording; `onSegment` receives each finished piece in order. */
  start(onSegment: (audio: Blob) => void): void {
    if (!this.stream) throw new Error("Mikrofon ist nicht geöffnet.");
    if (this.recorder) return;
    this.onSegment = onSegment;
    this.startSegment();
    this.listening = setInterval(() => {
      // Without a meter, or while it is paused, a quiet reading proves nothing.
      const meter = this.meter;
      const loudness = meter ? meter.level() : null;
      this.heard.listen(meter?.measuring() ? loudness : null);
    }, TICK_MS);
  }

  /**
   * True for a piece in which the microphone, known to hear speech, heard no
   * sound at all. Sent to speech recognition, such a piece may come back
   * with sentences nobody said.
   */
  silent(audio: Blob): boolean {
    return this.heard.silent(audio);
  }

  private startSegment(): void {
    const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(this.stream!, {
      mimeType,
      audioBitsPerSecond: BITS_PER_SECOND,
    });
    const chunks: Blob[] = [];
    const piece = this.heard.begin();
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    this.segmentDone = new Promise((resolve) => {
      recorder.onstop = () => {
        const audio = new Blob(chunks, { type: (recorder.mimeType || mimeType || "audio/mp4").split(";")[0] });
        this.heard.file(piece, audio);
        if (audio.size > 0) this.onSegment?.(audio);
        resolve();
      };
    });
    recorder.start();
    this.recorder = recorder;
    this.timer = setTimeout(() => {
      recorder.stop();
      this.startSegment();
    }, SEGMENT_MS);
  }

  /**
   * Ends the piece in progress and goes straight on recording. Resolves once
   * that piece has been handed over, so what was said so far can be looked at
   * while the person may still be speaking.
   */
  async cut(): Promise<void> {
    const recorder = this.recorder;
    if (!recorder) return;
    if (this.timer) clearTimeout(this.timer);
    const handedOver = this.segmentDone;
    recorder.stop();
    this.startSegment();
    await handedOver;
  }

  /** Stops recording and resolves once the last piece has been handed over. */
  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.listening) clearInterval(this.listening);
    this.listening = null;
    const recorder = this.recorder;
    this.recorder = null;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    await this.segmentDone;
    this.onSegment = null;
  }

  /** Stops recording and releases the microphone. */
  async close(): Promise<void> {
    await this.stop();
    this.meter?.close();
    this.meter = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }
}

/** Keeps the screen on, so the phone does not lock in the middle of a dream. */
export async function keepAwake(): Promise<() => void> {
  try {
    const lock = await navigator.wakeLock?.request("screen");
    return () => void lock?.release().catch(() => undefined);
  } catch {
    return () => undefined;
  }
}
