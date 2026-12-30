// The 1 s check of the open map's file. One look at a time: every second, sooner while the file is
// settling, and at window focus. The decisions are in src/mapfile/watchFlow.ts; this file only runs
// them (timers, the stat call) and tells the session what to do.
import type { FileStat } from "../lib/mapFiles";
import { inTerminal } from "../terminal/inTerminal";
import { initialWatch, LOOK_EVERY_MS, watchStep, type WatchState } from "../mapfile/watchFlow";

export type WatchHost = {
  path: () => string | null;
  known: () => FileStat | null;
  goneReported: () => boolean;
  busy: () => boolean;
  blocked: () => boolean;
  stat: (path: string) => Promise<FileStat>;
  onMissing: () => void;
  /** Reads the file and lets the session decide. `stat` is the look that asked for it. */
  onRead: (stat: FileStat) => Promise<void>;
};

export class Watcher {
  private state: WatchState = initialWatch;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private looking = false;
  private running = false;

  constructor(
    private host: WatchHost,
    private now: () => number = () => Date.now(),
  ) {}

  start() {
    if (this.running) return;
    this.running = true;
    this.schedule(LOOK_EVERY_MS);
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Looks now (window focus). */
  poke() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    return this.look();
  }

  private schedule(ms: number) {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.look(), ms);
  }

  /** One look. Resolves when it (and the read it asked for) is finished. */
  async look(): Promise<void> {
    if (this.looking) return;
    this.looking = true;
    let next = LOOK_EVERY_MS;
    try {
      const path = this.host.path();
      if (!path) {
        this.state = initialWatch;
        return;
      }
      const stat = await this.host.stat(path);
      if (this.host.path() !== path) return;
      const r = watchStep(this.state, {
        now: this.now(),
        stat,
        known: this.host.known(),
        busy: this.host.busy(),
        blocked: this.host.blocked(),
        goneReported: this.host.goneReported(),
      });
      this.state = r.state;
      if (r.action.type === "again") next = r.action.ms;
      else if (r.action.type === "missing") this.host.onMissing();
      else if (r.action.type === "read") await this.host.onRead(stat);
    } catch {
      // A stat that fails (the folder is not allowed, a short glitch) is simply tried again at the next look.
      this.state = initialWatch;
    } finally {
      this.looking = false;
      this.schedule(next);
    }
  }
}

/** Knows when the user is in the middle of an action: mouse button down, or an input-method composition open. */
export const COMPOSE_STALE_MS = 20_000;

export class BusyTracker {
  mouseDown = false;
  composing = false;
  /** When the composition last started or changed. A composition whose end was never reported (the input
   * method was switched in the middle) must not block outside edits for good. */
  composedAt = 0;

  /** Starts listening on the window; returns the function that stops. */
  install(): () => void {
    const down = (ev: Event) => {
      if (!inTerminal(ev.target)) this.mouseDown = true;
    };
    const up = () => (this.mouseDown = false);
    const move = (ev: Event) => {
      if ((ev as PointerEvent).buttons === 0) this.mouseDown = false; // the release happened outside the window
    };
    const cStart = () => {
      this.composing = true;
      this.composedAt = Date.now();
    };
    const cEnd = () => (this.composing = false);
    const reset = () => {
      this.mouseDown = false;
      this.composing = false;
    };
    const on: Array<[string, (ev: Event) => void]> = [
      ["pointerdown", down],
      ["pointerup", up],
      ["pointercancel", up],
      ["pointermove", move],
      ["compositionstart", cStart],
      ["compositionupdate", cStart],
      ["compositionend", cEnd],
      ["blur", reset],
    ];
    on.forEach(([t, f]) => window.addEventListener(t, f, true));
    return () => on.forEach(([t, f]) => window.removeEventListener(t, f, true));
  }

  /** True while a text is being typed on the map, the mouse is down, or a composition is open. */
  isBusy(api: { getAppState: () => { editingTextElement?: unknown } } | null): boolean {
    const composing = this.composing && Date.now() - this.composedAt < COMPOSE_STALE_MS;
    return this.mouseDown || composing || !!api?.getAppState().editingTextElement;
  }
}
