/**
 * The drawings waiting to have their handwriting read into their memo, when an admin has turned
 * that on (Settings → AI → Text extraction). A memo joins the list when a drawing in it is saved,
 * or when its owner asks for their older drawings to be read; `DrawingTextReader` works through it
 * one memo at a time. The list is kept in this browser, so a reload carries on where it stopped.
 */

/** One memo whose drawings are to be read. */
export interface DrawingRead {
  /** The memo's resource name. */
  memo: string;
  /** Drawings (attachment names) to read again though the memo holds their text: they were just edited. */
  again: string[];
  /** How many times the memo wasn't ready: still in the outbox, or the server out of reach. */
  waits: number;
  /** Not before this time (ms since the epoch). */
  notBefore: number;
}

/** How a round of reading the owner asked for is going, for the settings page. */
export interface DrawingReadProgress {
  /** Memos in the round, and how many of them are done. */
  total: number;
  done: number;
  /** Drawings whose text was added. */
  read: number;
  failed: number;
  /** The hourly limit stopped the round. */
  limited: boolean;
  running: boolean;
}

const STORAGE_KEY = "memos-drawing-reads";
/** A memo that isn't ready is looked at again this much later, at most this many times (about ten minutes). */
export const RETRY_MS = 5000;
export const MAX_WAITS = 120;

let queue: DrawingRead[] = load();
let progress: DrawingReadProgress | undefined;
const listeners = new Set<() => void>();

function load(): DrawingRead[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(stored)) return [];
    return stored.flatMap((item: Partial<DrawingRead>) =>
      typeof item?.memo === "string"
        ? [
            {
              memo: item.memo,
              again: Array.isArray(item.again) ? item.again.map(String) : [],
              waits: Number(item.waits) || 0,
              notBefore: 0,
            },
          ]
        : [],
    );
  } catch {
    return [];
  }
}

const changed = () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // Without storage the list lasts until the page closes.
  }
  for (const listener of listeners) listener();
};

export const subscribeDrawingReads = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getDrawingReads = (): readonly DrawingRead[] => queue;
export const getDrawingReadProgress = (): DrawingReadProgress | undefined => progress;

/** Adds a memo to the list, or the drawings to read again to its place in it. */
export const queueDrawingRead = (memo: string, again: readonly string[] = []) => {
  const waiting = queue.find((item) => item.memo === memo);
  queue = waiting
    ? queue.map((item) => (item === waiting ? { ...item, again: [...new Set([...item.again, ...again])], notBefore: 0 } : item))
    : [...queue, { memo, again: [...again], waits: 0, notBefore: 0 }];
  changed();
};

/** Starts a round the owner asked for: these memos, counted as they finish. */
export const startDrawingReadRound = (memos: readonly string[]) => {
  progress = { total: memos.length, done: 0, read: 0, failed: 0, limited: false, running: memos.length > 0 };
  const known = new Set(queue.map((item) => item.memo));
  queue = [...queue, ...memos.filter((memo) => !known.has(memo)).map((memo) => ({ memo, again: [], waits: 0, notBefore: 0 }))];
  changed();
};

/** What became of one memo's turn. */
export type DrawingReadOutcome =
  | { kind: "done"; read: number; failed: number }
  /** Not ready yet: try again later. */
  | { kind: "wait" }
  /** The hourly limit: everything waiting is dropped, to be asked for again later. */
  | { kind: "limited"; read: number };

export const settleDrawingRead = (memo: string, outcome: DrawingReadOutcome, now = Date.now()) => {
  const item = queue.find((candidate) => candidate.memo === memo);
  if (!item) return;
  if (outcome.kind === "wait" && item.waits + 1 < MAX_WAITS) {
    // To the back of the list, so one memo that isn't ready doesn't hold up the rest.
    queue = [...queue.filter((candidate) => candidate !== item), { ...item, waits: item.waits + 1, notBefore: now + RETRY_MS }];
    changed();
    return;
  }
  queue = outcome.kind === "limited" ? [] : queue.filter((candidate) => candidate !== item);
  if (progress?.running) {
    const read = progress.read + (outcome.kind === "wait" ? 0 : outcome.read);
    const failed = progress.failed + (outcome.kind === "done" ? outcome.failed : outcome.kind === "wait" ? 1 : 0);
    const done = Math.min(progress.total, progress.done + 1);
    const limited = outcome.kind === "limited";
    progress = { ...progress, read, failed, done, limited, running: !limited && queue.length > 0 && done < progress.total };
  }
  changed();
};

/** The memo whose turn it is, if any is ready. */
export const nextDrawingRead = (now = Date.now()): DrawingRead | undefined => queue.find((item) => item.notBefore <= now);

/** For tests: an empty list and no round. */
export const resetDrawingReads = () => {
  queue = [];
  progress = undefined;
  changed();
};
