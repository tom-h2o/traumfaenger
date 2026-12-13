import type { Mode } from "./settings";

/**
 * The fixed texts the app speaks. Each is turned into audio once per voice,
 * when it is first needed or ahead of time in the admin area, and then played
 * from storage, so they cost nothing per night. Changing a text here makes the
 * app generate its audio anew.
 */
export type Clip = { id: string; mode: Mode; group: string; title: string; text: string };

export const CLIPS: Clip[] = [
  {
    id: "morgenansage",
    mode: "morgen",
    group: "Morgenansage",
    title: "Morgenansage",
    text: "Guten Morgen. Bleib liegen und lass die Augen zu. Geh den Traum von hinten nach vorn durch und achte darauf, wie er sich angefühlt hat. Auch Bruchstücke zählen. Gleich hörst du einen Ton, dann erzähl einfach los. Wenn du fertig bist, bleib einfach still.",
  },

  {
    id: "abend-rueckblick",
    mode: "abend",
    group: "Abendmodus",
    title: "Frage zum Tag",
    text: "Was hat dich heute beschäftigt? Ein Satz genügt.",
  },
  {
    id: "abend-wunsch",
    mode: "abend",
    group: "Abendmodus",
    title: "Frage zum Wunschtraum",
    text: "Wovon möchtest du heute Nacht träumen?",
  },
  {
    id: "abend-mild-1",
    mode: "abend",
    group: "Abendmodus",
    title: "MILD am Abend, Teil 1",
    text: "Jetzt die Übung. Schließ die Augen und erinnere dich an einen Traum der letzten Tage. Geh ihn in Ruhe noch einmal durch.",
  },
  {
    id: "abend-mild-2",
    mode: "abend",
    group: "Abendmodus",
    title: "MILD am Abend, Teil 2",
    text: "Stell dir vor, du bist wieder in diesem Traum. Diesmal fällt dir etwas Seltsames auf, und du merkst: Ich träume.",
  },
  {
    id: "abend-mild-3",
    mode: "abend",
    group: "Abendmodus",
    title: "MILD am Abend, Teil 3",
    text: "Sag dir nun innerlich: Beim nächsten Traum merke ich, dass ich träume. Wiederhole den Satz, bis du einschläfst. Gute Nacht.",
  },

  {
    id: "nacht-frage",
    mode: "nacht",
    group: "Nachtübung",
    title: "Frage nach dem Traum",
    text: "An welchen Traum erinnerst du dich gerade? Erzähl leise. Danach beginnt die Übung von selbst.",
  },

  {
    id: "nacht-mild-1",
    mode: "nacht",
    group: "MILD-Übung",
    title: "MILD, Teil 1",
    text: "Bleib ruhig liegen und lass die Augen zu. Erinnere dich an den Traum, aus dem du gerade kommst. Geh ihn langsam noch einmal durch.",
  },
  {
    id: "nacht-mild-2",
    mode: "nacht",
    group: "MILD-Übung",
    title: "MILD, Teil 2",
    text: "Such dir eine Stelle, an der etwas seltsam war. Etwas, das es im Wachen nicht gibt. Das ist dein Traumzeichen.",
  },
  {
    id: "nacht-mild-3",
    mode: "nacht",
    group: "MILD-Übung",
    title: "MILD, Teil 3",
    text: "Stell dir vor, du bist wieder im Traum, an genau dieser Stelle. Diesmal erkennst du das Zeichen und merkst: Ich träume. Stell dir vor, was du dann tust.",
  },
  {
    id: "nacht-mild-4",
    mode: "nacht",
    group: "MILD-Übung",
    title: "MILD, Teil 4",
    text: "Sag dir jetzt innerlich: Beim nächsten Traum merke ich, dass ich träume. Wiederhole den Satz mit voller Absicht, immer wieder.",
  },
  {
    id: "nacht-mild-5",
    mode: "nacht",
    group: "MILD-Übung",
    title: "MILD, Schluss",
    text: "Lass den Satz langsam leiser werden und schlaf ein.",
  },

  {
    id: "ssild-anfang",
    mode: "nacht",
    group: "SSILD-Übung",
    title: "SSILD, Einleitung",
    text: "Bleib ruhig liegen und lass die Augen zu. Wir gehen mehrmals durch drei Sinne: Sehen, Hören, Körpergefühl. Beobachte nur, ohne etwas zu erwarten.",
  },
  {
    id: "ssild-sehen",
    mode: "nacht",
    group: "SSILD-Übung",
    title: "SSILD, Sehen",
    text: "Sehen. Schau in das Dunkel hinter deinen Lidern.",
  },
  {
    id: "ssild-hoeren",
    mode: "nacht",
    group: "SSILD-Übung",
    title: "SSILD, Hören",
    text: "Hören. Lausch auf die Geräusche um dich und in dir.",
  },
  {
    id: "ssild-koerper",
    mode: "nacht",
    group: "SSILD-Übung",
    title: "SSILD, Körper",
    text: "Körper. Spür, wie du liegst: Wärme, Gewicht, ein Kribbeln.",
  },
  { id: "ssild-sehen-kurz", mode: "nacht", group: "SSILD-Übung", title: "SSILD, Sehen (kurz)", text: "Sehen." },
  { id: "ssild-hoeren-kurz", mode: "nacht", group: "SSILD-Übung", title: "SSILD, Hören (kurz)", text: "Hören." },
  { id: "ssild-koerper-kurz", mode: "nacht", group: "SSILD-Übung", title: "SSILD, Körper (kurz)", text: "Körper." },
  {
    id: "ssild-ende",
    mode: "nacht",
    group: "SSILD-Übung",
    title: "SSILD, Schluss",
    text: "Lass jetzt alles los. Leg dich so hin, wie du am liebsten einschläfst, und schlaf ein.",
  },
];

export const clip = (id: string): Clip => {
  const found = CLIPS.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Unbekannter Audiotext: ${id}`);
  return found;
};

/** One spoken line of a guided exercise. */
export type Step = {
  clip: string;
  /** Seconds of silence after the line. */
  pause: number;
  /** Loudness from 0 to 1, on top of the mode's own level. Falls towards the end. */
  volume: number;
};

const ssildRound = (short: boolean, volume: number): Step[] =>
  ["sehen", "hoeren", "koerper"].map((sense) => ({
    clip: `ssild-${sense}${short ? "-kurz" : ""}`,
    // About twenty seconds with each sense.
    pause: 20,
    volume,
  }));

export const EXERCISES = {
  /** The short version in bed before falling asleep. */
  abend: [
    { clip: "abend-mild-1", pause: 25, volume: 1 },
    { clip: "abend-mild-2", pause: 25, volume: 0.85 },
    { clip: "abend-mild-3", pause: 4, volume: 0.7 },
  ],
  MILD: [
    { clip: "nacht-mild-1", pause: 40, volume: 1 },
    { clip: "nacht-mild-2", pause: 30, volume: 0.9 },
    { clip: "nacht-mild-3", pause: 50, volume: 0.8 },
    { clip: "nacht-mild-4", pause: 40, volume: 0.6 },
    { clip: "nacht-mild-5", pause: 4, volume: 0.35 },
  ],
  SSILD: [
    { clip: "ssild-anfang", pause: 4, volume: 1 },
    ...ssildRound(false, 1),
    ...ssildRound(true, 0.85),
    ...ssildRound(true, 0.65),
    ...ssildRound(true, 0.45),
    { clip: "ssild-ende", pause: 4, volume: 0.3 },
  ],
} satisfies Record<string, Step[]>;

/** Roughly how long a line takes to speak, for when it is only shown. */
export const readingSeconds = (text: string) => Math.max(2.5, text.length / 13);
