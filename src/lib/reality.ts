/**
 * Reality checks: a few times a day, at times nobody can get used to, the app
 * asks whether this is a dream. Whoever checks by day will one day check in a
 * dream, and notice. The texts are the same for everyone on purpose.
 */

export const REMINDERS = [
  "Träumst du gerade? Schau dich einmal genau um.",
  "Schau auf deine Hände. Wie viele Finger siehst du?",
  "Lies einen Satz, schau weg und lies ihn noch einmal. Ist er gleich geblieben?",
  "Halt dir die Nase zu und versuch, durch sie zu atmen.",
  "Wie bist du eigentlich hierher gekommen?",
  "Schau auf eine Uhr, dann gleich noch einmal. Stimmt die Zeit noch?",
  "Drück einen Finger gegen deine Handfläche. Geht er hindurch?",
  "Ist gerade irgendetwas seltsam?",
  "Wo warst du vor fünf Minuten? Und davor?",
  "Spring ein kleines Stück in die Höhe. Kommst du wieder herunter?",
] as const;

export const PER_DAY = 3;
/** The window, in minutes after midnight: 9:00 up to the last check run at 20:45. */
export const FROM = 9 * 60;
export const UNTIL = 20 * 60 + 45;
/** Checks lie at least this far apart, in minutes. */
export const GAP = 90;
/** A check found more than this many minutes late is dropped, not sent. */
export const LATE = 60;

/** Three times of day, in minutes after midnight, at random and apart from each other. */
export function planDay(random: () => number = Math.random): number[] {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const times = Array.from({ length: PER_DAY }, () => FROM + Math.floor(random() * (UNTIL - FROM + 1))).sort(
      (a, b) => a - b,
    );
    if (times.every((time, i) => i === 0 || time - times[i - 1] >= GAP)) return times;
  }
  // Practically unreachable; evenly spread is still a plan.
  const step = (UNTIL - FROM) / PER_DAY;
  return Array.from({ length: PER_DAY }, (_, i) => Math.round(FROM + step * (i + 0.5)));
}

export type DayPlan = {
  /** Local date in Berlin, YYYY-MM-DD. */
  date: string;
  times: number[];
  /** The planned times that have been dealt with: sent or dropped. */
  done: number[];
  /** Index of the last text sent, so the next one differs. */
  last: number;
};

/**
 * What to do at `minutes` after midnight: whether a check is to be sent now,
 * and which planned times count as done afterwards. Several due at once
 * (after an outage) send one check, not a burst; one too late is dropped.
 */
export function due(plan: DayPlan, minutes: number): { send: boolean; done: number[] } {
  const open = plan.times.filter((time) => time <= minutes && !plan.done.includes(time));
  return {
    send: open.some((time) => minutes - time <= LATE),
    done: [...plan.done, ...open],
  };
}

/** Another text than last time. */
export function pickText(last: number, random: () => number = Math.random): number {
  if (last < 0) return Math.floor(random() * REMINDERS.length);
  const next = Math.floor(random() * (REMINDERS.length - 1));
  return next >= last ? next + 1 : next;
}

/** Date and minutes after midnight in Berlin, where the owner lives. */
export function berlinClock(now: Date): { date: string; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Berlin",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}
