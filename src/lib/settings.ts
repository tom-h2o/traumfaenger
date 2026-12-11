/** Settings shared by server and browser. They live in the sheet "Einstellungen". */

/** The three modes with a voice of their own. */
export type Mode = "morgen" | "abend" | "nacht";
export const MODES: Mode[] = ["morgen", "abend", "nacht"];
export const MODE_NAMES: Record<Mode, string> = { morgen: "Morgen", abend: "Abend", nacht: "Nacht" };

export type Exercise = "MILD" | "SSILD";

export type Settings = {
  /** ElevenLabs voice. Empty until one is chosen. */
  voiceId: string;
  voiceName: string;
  /** Whether the app speaks in each mode. */
  speech: Record<Mode, boolean>;
  /** Speaking tempo per mode; 1 is the voice's normal pace. */
  speed: Record<Mode, number>;
  /** Whether the morning starts with the spoken announcement. */
  briefing: boolean;
  /** The exercise the night practice starts with. */
  exercise: Exercise;
  /** Whether a picture is drawn for each dream. */
  images: boolean;
};

export const SPEED_MIN = 0.7;
export const SPEED_MAX = 1.2;

export const DEFAULT_SETTINGS: Settings = {
  voiceId: "",
  voiceName: "",
  speech: { morgen: true, abend: true, nacht: true },
  // A little more awake in the morning, slower in the evening and at night.
  speed: { morgen: 1, abend: 0.9, nacht: 0.85 },
  briefing: true,
  exercise: "MILD",
  images: true,
};

/** How loud the app plays in each mode. Evening and night are quieter on purpose. */
export const VOLUME: Record<Mode, number> = { morgen: 1, abend: 0.7, nacht: 0.5 };

export const clampSpeed = (value: number) =>
  Number.isFinite(value) ? Math.round(Math.min(SPEED_MAX, Math.max(SPEED_MIN, value)) * 100) / 100 : 1;
