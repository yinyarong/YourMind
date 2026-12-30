import { describe, expect, it } from "vitest";
import { initialWatch, watchStep, type Look, type WatchAction, type WatchState, type WatchStat } from "./watchFlow";

const st = (n: number, mtime = "1", inode = 1): WatchStat => ({ exists: true, size: n, mtimeNs: mtime, inode });
const gone: WatchStat = { exists: false, size: 0, mtimeNs: "0", inode: 0 };
const KNOWN = st(10);

function look(now: number, stat: WatchStat, extra: Partial<Look> = {}): Look {
  return { now, stat, known: KNOWN, busy: false, blocked: false, goneReported: false, ...extra };
}
/** Runs looks one after the other and returns the actions. */
function run(looks: Look[], from: WatchState = initialWatch) {
  let state = from;
  const actions: WatchAction[] = [];
  for (const l of looks) {
    const r = watchStep(state, l);
    state = r.state;
    actions.push(r.action);
  }
  return { state, actions };
}
const types = (a: WatchAction[]) => a.map((x) => x.type);

describe("W01: settle before reading", () => {
  it("W01: a stat that changes at every look is never read", () => {
    const looks = Array.from({ length: 30 }, (_, i) => look(i * 300, st(11 + i)));
    expect(types(run(looks).actions)).not.toContain("read");
  });
  it("W01: two equal looks at least 300 ms apart give one read", () => {
    const r = run([look(0, st(11)), look(300, st(11))]);
    expect(types(r.actions)).toEqual(["again", "read"]);
  });
  it("W01: two equal looks closer than 300 ms wait for the rest", () => {
    const r = run([look(0, st(11)), look(100, st(11))]);
    expect(r.actions[1]).toEqual({ type: "again", ms: 200 });
  });
  it("W01: a file equal to the known one is never read", () => {
    expect(types(run([look(0, KNOWN), look(1000, KNOWN)]).actions)).toEqual(["none", "none"]);
  });
});

describe("W02: busy and blocked", () => {
  it("W02: while busy there is no read; afterwards exactly one", () => {
    const busy = [look(0, st(11), { busy: true }), look(400, st(11), { busy: true }), look(800, st(11), { busy: true })];
    const after = [look(1200, st(11)), look(1500, st(11)), look(2500, st(11))];
    const r = run([...busy, ...after]);
    expect(types(r.actions.slice(0, 3))).toEqual(["none", "none", "none"]);
    expect(types(r.actions).filter((t) => t === "read")).toHaveLength(1);
    expect(types(r.actions)[4]).toBe("read");
  });
  it("W02: a look right after busy ended still waits for quiet", () => {
    const r = run([look(0, st(11), { busy: true }), look(100, st(11)), look(200, st(11))]);
    expect(types(r.actions)).toEqual(["none", "again", "again"]);
  });
});

describe("W03: YourMind's own save", () => {
  it("W03: no read during a save, and none after it (the saved stat is the known one)", () => {
    const during = look(0, st(12), { blocked: true });
    const after = look(1000, st(12), { known: st(12) });
    expect(types(run([during, after, look(2000, st(12), { known: st(12) })]).actions)).toEqual(["none", "none", "none"]);
  });
});

describe("W04: missing and back", () => {
  it("W04: one missing look does nothing, two say missing", () => {
    expect(types(run([look(0, gone)]).actions)).toEqual(["again"]);
    expect(types(run([look(0, gone), look(500, gone)]).actions)).toEqual(["again", "missing"]);
  });
  it("W04: a file that is back between two looks resets the count", () => {
    expect(types(run([look(0, gone), look(500, KNOWN), look(1000, gone)]).actions)).toEqual(["again", "none", "again"]);
  });
  it("W04: nothing more is said while the file stays missing", () => {
    expect(types(run([look(0, gone, { goneReported: true }), look(1000, gone, { goneReported: true })]).actions)).toEqual(["none", "none"]);
  });
  it("W04: the file comes back with the very same stat: it is still read, after settling", () => {
    const r = run([look(0, KNOWN, { goneReported: true }), look(1000, KNOWN, { goneReported: true })]);
    expect(types(r.actions)).toEqual(["again", "read"]);
  });
});

describe("W06: what counts as a change", () => {
  it("W06: a same-size rewrite (new modification time) is read", () => {
    expect(types(run([look(0, st(10, "2")), look(300, st(10, "2"))]).actions)).toEqual(["again", "read"]);
  });
  it("W06: a modification time set backwards is read", () => {
    expect(types(run([look(0, st(10, "0")), look(300, st(10, "0"))]).actions)).toEqual(["again", "read"]);
  });
  it("W06: another file in place (new inode, same size and time) is read", () => {
    expect(types(run([look(0, st(10, "1", 2)), look(300, st(10, "1", 2))]).actions)).toEqual(["again", "read"]);
  });
  it("W06: no known stat yet means read", () => {
    expect(types(run([look(0, st(10), { known: null }), look(300, st(10), { known: null })]).actions)).toEqual(["again", "read"]);
  });
});
