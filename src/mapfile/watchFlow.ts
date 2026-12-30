// When to read the open map's file again: the decisions of the 1 s check, as plain code (no timers,
// no files, no browser). `watchStep(state, look)` returns the next state and one action.
//
// Rules: nothing is read while the user is busy or a question or save is running; a file that differs
// from what YourMind knows is read only after two equal looks at least 300 ms apart (a writer that is
// still writing keeps changing it); a missing file needs two looks before it is called gone.

export type WatchStat = { exists: boolean; size: number; mtimeNs: string; inode: number };

export type WatchState = {
  /** The stat of the previous look, while waiting for the file to be quiet. */
  seen: WatchStat | null;
  seenAt: number;
  missingLooks: number;
};

export type Look = {
  now: number;
  stat: WatchStat;
  /** The stat of the version YourMind knows (what it last read or wrote). */
  known: WatchStat | null;
  /** The user is typing a text, holds the mouse button on the map, or has an input-method composition open. */
  busy: boolean;
  /** A question is open, or YourMind is saving. */
  blocked: boolean;
  /** The session already paused for a missing file; the file must be read again when it is back. */
  goneReported: boolean;
};

export type WatchAction = { type: "none" } | { type: "again"; ms: number } | { type: "read" } | { type: "missing" };

export const SETTLE_MS = 300;
export const LOOK_EVERY_MS = 1000;
export const initialWatch: WatchState = { seen: null, seenAt: 0, missingLooks: 0 };

export const sameWatchStat = (a: WatchStat, b: WatchStat) =>
  a.exists === b.exists && a.size === b.size && a.mtimeNs === b.mtimeNs && a.inode === b.inode;

const none: WatchAction = { type: "none" };

export function watchStep(s: WatchState, l: Look): { state: WatchState; action: WatchAction } {
  // While busy or blocked nothing is read; the settling starts again afterwards.
  if (l.busy || l.blocked) return { state: initialWatch, action: none };

  if (!l.stat.exists) {
    if (l.goneReported) return { state: initialWatch, action: none };
    const looks = s.missingLooks + 1;
    const state = { ...initialWatch, missingLooks: looks };
    return looks >= 2 ? { state, action: { type: "missing" } } : { state, action: { type: "again", ms: 500 } };
  }

  const unchanged = l.known !== null && sameWatchStat(l.stat, l.known);
  if (unchanged && !l.goneReported) return { state: initialWatch, action: none };

  if (!s.seen || !sameWatchStat(s.seen, l.stat)) {
    return { state: { seen: l.stat, seenAt: l.now, missingLooks: 0 }, action: { type: "again", ms: SETTLE_MS } };
  }
  const waited = l.now - s.seenAt;
  if (waited < SETTLE_MS) return { state: s, action: { type: "again", ms: SETTLE_MS - waited } };
  return { state: initialWatch, action: { type: "read" } };
}
