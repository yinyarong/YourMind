// Flow control, the page's half: it reports how many output bytes xterm has drawn, in batches (128 KB, or
// after 20 ms), so that Rust stops sending while more than 1 MB is on the way (an output flood such as `yes`
// must never freeze the window, and Ctrl+C must still work).
export const BATCH_BYTES = 131072;
export const BATCH_MS = 20;

export type Timers = {
  set: (fn: () => void, ms: number) => unknown;
  clear: (id: unknown) => void;
};

const real: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };

export class Acker {
  private drawn = 0;
  private timer: unknown = null;

  constructor(
    private send: (bytes: number) => void,
    private timers: Timers = real,
  ) {}

  /** `bytes` more bytes have been drawn. */
  add(bytes: number) {
    this.drawn += bytes;
    if (this.drawn >= BATCH_BYTES) this.flush();
    else if (this.timer === null) this.timer = this.timers.set(() => this.flush(), BATCH_MS);
  }

  flush() {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
    if (this.drawn > 0) {
      const n = this.drawn;
      this.drawn = 0;
      this.send(n);
    }
  }
}
