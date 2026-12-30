import { describe, expect, it } from "vitest";
import { Acker, BATCH_BYTES, type Timers } from "./flow";

function fakeTimers() {
  const pending = new Map<number, { fn: () => void; at: number }>();
  let now = 0;
  let next = 1;
  const timers: Timers = {
    set: (fn, ms) => {
      pending.set(next, { fn, at: now + ms });
      return next++;
    },
    clear: (id) => void pending.delete(id as number),
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...pending]) {
      if (t.at <= now) {
        pending.delete(id);
        t.fn();
      }
    }
  };
  return { timers, advance, count: () => pending.size };
}

describe("flow control acknowledgements", () => {
  it("batches small writes and reports them after 20 ms", () => {
    const t = fakeTimers();
    const sent: number[] = [];
    const a = new Acker((n) => sent.push(n), t.timers);
    a.add(1000);
    a.add(2000);
    a.add(500);
    expect(sent).toEqual([]);
    t.advance(19);
    expect(sent).toEqual([]);
    t.advance(1);
    expect(sent).toEqual([3500]);
    expect(t.count()).toBe(0);
  });
  it("reports at once when 128 KB are drawn, and the pending timer is cancelled", () => {
    const t = fakeTimers();
    const sent: number[] = [];
    const a = new Acker((n) => sent.push(n), t.timers);
    a.add(100);
    a.add(BATCH_BYTES);
    expect(sent).toEqual([BATCH_BYTES + 100]);
    expect(t.count()).toBe(0);
    t.advance(100);
    expect(sent).toEqual([BATCH_BYTES + 100]);
  });
  it("sends nothing when nothing was drawn, and counts every byte exactly once", () => {
    const t = fakeTimers();
    const sent: number[] = [];
    const a = new Acker((n) => sent.push(n), t.timers);
    a.flush();
    expect(sent).toEqual([]);
    for (let i = 0; i < 50; i++) a.add(65536);
    a.flush();
    expect(sent.reduce((x, y) => x + y, 0)).toBe(50 * 65536);
  });
});
