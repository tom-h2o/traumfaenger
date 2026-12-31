import "server-only";
import { claim } from "./store";

type Release = () => Promise<void>;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * How long asking the store for a turn, or giving one back, may take. The
 * store tries for minutes when it is not reachable, and whatever waits for a
 * turn is on its way to storing a dream.
 */
const STORE_SECONDS = 5;

class TooSlow extends Error {}

function bounded<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TooSlow("Der Speicher antwortet nicht.")), STORE_SECONDS * 1000);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function ask(name: string, seconds: number): Promise<Release | null> {
  const asked = claim(name, seconds);
  try {
    const release = await bounded(asked);
    // Giving back must not hold up the answer either; a turn kept by mistake runs out by itself.
    return release && (() => bounded(release()).catch(() => undefined));
  } catch (error) {
    // A turn that arrives after nobody waits for it any more is given back at once.
    if (error instanceof TooSlow) void asked.then((release) => release?.()).catch(() => undefined);
    throw error;
  }
}

/**
 * Waits up to `patience` seconds for a named turn that is held for at most
 * `seconds`. Returns how to give it back, or null when someone else still
 * holds it after that time. Fails when the store cannot say.
 */
export async function awaitTurn(name: string, seconds: number, patience: number): Promise<Release | null> {
  const giveUp = Date.now() + patience * 1000;
  for (let wait = 200; ; wait = Math.min(wait * 2, 2000)) {
    const release = await ask(name, seconds);
    if (release || Date.now() + wait > giveUp) return release;
    await pause(wait);
  }
}

/**
 * Runs `work` alone under a name, across all running copies of the server, for
 * work that takes a few seconds. Losing what is to be stored is worse than
 * storing it twice: when the turn cannot be had, the work runs all the same.
 */
export async function alone<T>(name: string, work: () => Promise<T>): Promise<T> {
  let release: Release | null = null;
  try {
    release = await awaitTurn(name, 15, 8);
    if (!release) console.error(`Kein Vortritt für ${name}: es geht ohne weiter`);
  } catch (error) {
    console.error(`Vortritt für ${name} nicht prüfbar: es geht ohne weiter`, error);
  }
  try {
    return await work();
  } finally {
    await release?.();
  }
}

/**
 * Runs `work` unless someone else is at it under the same name right now, for
 * work that must not be done, or paid for, twice. Returns whether it ran.
 * Fails when the store cannot say.
 */
export async function unlessRunning(name: string, seconds: number, work: () => Promise<unknown>): Promise<boolean> {
  const release = await ask(name, seconds);
  if (!release) return false;
  try {
    await work();
    return true;
  } finally {
    await release();
  }
}
