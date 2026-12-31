/**
 * Recordings waiting on this device. Every recording is written here before it
 * is uploaded and only removed once its dream is saved on the server, so a
 * dropped connection can never cost a dream.
 */

/**
 * What a recording is: a dream told in the morning, one told during the night
 * practice, a few whispered words to pick up in the morning, or an answer of
 * the evening.
 */
export type RecordingSource = "morgen" | "nacht" | "fluestern" | "abend";

export type QueuedRecording = {
  id: string;
  /** Missing on recordings made before there were several kinds: a morning dream. */
  source?: RecordingSource;
  /** The dream this recording belongs to. */
  dreamId: string;
  /** Local date of the morning, YYYY-MM-DD. */
  date: string;
  /** Position within the dream's recordings. */
  order: number;
  /** For an answer: the question it replies to. Empty for the dream itself. In the evening: "tag" or "wunsch". */
  question: string;
  audio: Blob;
  createdAt: number;
  /**
   * Nothing at all was heard in it, and it was left out when the words were
   * read. Whoever reads them later leaves it out as well: handed near silence,
   * the speech recognition may write sentences nobody said.
   */
  silent?: boolean;
};

const DB_NAME = "traumfaenger";
const STORE = "recordings";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function enqueue(recording: Omit<QueuedRecording, "id" | "createdAt">): Promise<void> {
  await run("readwrite", (store) =>
    store.put({ ...recording, id: crypto.randomUUID(), createdAt: Date.now() }),
  );
}

export async function queued(): Promise<QueuedRecording[]> {
  const all = await run<QueuedRecording[]>("readonly", (store) => store.getAll());
  return all.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

export async function removeDream(dreamId: string): Promise<void> {
  const mine = (await queued()).filter((recording) => recording.dreamId === dreamId);
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      for (const recording of mine) transaction.objectStore(STORE).delete(recording.id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/** Marks one piece of a dream as holding nothing but silence. The recording itself stays. */
export async function leaveOut(dreamId: string, order: number): Promise<void> {
  const mine = (await queued()).filter((recording) => recording.dreamId === dreamId && recording.order === order);
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      for (const recording of mine) transaction.objectStore(STORE).put({ ...recording, silent: true });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/** Takes back the answer to one question: it was skipped on purpose. */
export async function removeAnswer(dreamId: string, question: string): Promise<void> {
  const mine = (await queued()).filter((recording) => recording.dreamId === dreamId && recording.question === question);
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      for (const recording of mine) transaction.objectStore(STORE).delete(recording.id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/** How many dreams still wait to be uploaded. */
export async function waitingDreams(): Promise<number> {
  try {
    return new Set((await queued()).map((recording) => recording.dreamId)).size;
  } catch {
    return 0;
  }
}
