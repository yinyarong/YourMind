import { describe, expect, it } from "vitest";
import { mapPoint, planArrowFollow, type ArrowEl, type Move } from "./arrows";

const box = (x: number, y: number, width = 100, height = 40) => ({ x, y, width, height });
const mv = (b: ReturnType<typeof box>, dx: number, dy: number): Move => ({ before: b, after: { ...b, x: b.x + dx, y: b.y + dy } });
const none = new Set<string>();

function arrow(over: Partial<ArrowEl> = {}): ArrowEl {
  return {
    id: "a", type: "arrow", x: 100, y: 20, width: 200, height: 0, angle: 0,
    points: [[0, 0], [200, 0]],
    startBinding: { elementId: "S" }, endBinding: { elementId: "E" },
    boundElements: [], ...over,
  };
}
const S = box(0, 0);
const E = box(300, 0);
const upd = (p: ReturnType<typeof planArrowFollow>) => p.arrows.find((a) => a.id === "a");

describe("planArrowFollow", () => {
  it("W01 equal moves at both ends move the whole arrow and its label", () => {
    const a = arrow({ points: [[0, 0], [100, 50], [200, 0]], boundElements: [{ id: "l", type: "text" }] });
    const l: ArrowEl = { id: "l", type: "text", x: 150, y: 10, width: 30, height: 20 };
    const p = planArrowFollow([a, l], new Map([["S", mv(S, 10, 30)], ["E", mv(E, 10, 30)]]), none);
    expect(upd(p)).toEqual({ id: "a", x: 110, y: 50, points: [[0, 0], [100, 50], [200, 0]], width: 200, height: 0 });
    expect(p.labels).toEqual([{ id: "l", x: 160, y: 40 }]);
  });

  it("W02 end box moved: only the last point moves; 2-point label at the new midpoint", () => {
    const a = arrow({ boundElements: [{ id: "l", type: "text" }] });
    const l: ArrowEl = { id: "l", type: "text", x: 185, y: 10, width: 30, height: 20 };
    const p = planArrowFollow([a, l], new Map([["E", mv(E, 0, 80)]]), none);
    expect(upd(p)).toEqual({ id: "a", x: 100, y: 20, points: [[0, 0], [200, 80]], width: 200, height: 80 });
    expect(p.labels).toEqual([{ id: "l", x: 185, y: 50 }]);
  });

  it("W03 start box moved: x,y move, points[0] stays [0,0], other points keep their places", () => {
    const a = arrow({ points: [[0, 0], [100, 50], [200, 0]] });
    const p = planArrowFollow([a], new Map([["S", mv(S, -20, 10)]]), none);
    const u = upd(p)!;
    expect([u.x, u.y]).toEqual([80, 30]);
    expect(u.points).toEqual([[0, 0], [120, 40], [220, -10]]);
    expect(u.width).toBe(220);
    expect(u.height).toBe(50);
  });

  it("W04 3+ points: bend points and the label stay", () => {
    const a = arrow({ points: [[0, 0], [100, 50], [200, 0]], boundElements: [{ id: "l", type: "text" }] });
    const l: ArrowEl = { id: "l", type: "text", x: 1, y: 2, width: 30, height: 20 };
    const p = planArrowFollow([a, l], new Map([["E", mv(E, 0, 80)]]), none);
    expect(upd(p)!.points).toEqual([[0, 0], [100, 50], [200, 80]]);
    expect(p.labels).toEqual([]);
  });

  it("W05 untouched cases", () => {
    const moved = new Map([["E", mv(E, 0, 80)]]);
    const cases: ArrowEl[] = [
      arrow({ startBinding: null, endBinding: null }),
      arrow({ startBinding: { elementId: "X" }, endBinding: { elementId: "Y" } }),
      arrow({ isDeleted: true }),
      arrow({ type: "line" }),
      arrow({ points: [[0, 0]] }),
      arrow({ points: undefined }),
      arrow({ points: [[0, 0], [Number.NaN, 1]] }),
      arrow({ x: Number.POSITIVE_INFINITY }),
    ];
    for (const c of cases) expect(planArrowFollow([c], moved, none)).toEqual({ arrows: [], labels: [] });
    expect(planArrowFollow([arrow()], moved, new Set(["a"]))).toEqual({ arrows: [], labels: [] });
    expect(planArrowFollow([arrow()], new Map([["Z", mv(E, 1, 1)]]), none)).toEqual({ arrows: [], labels: [] });
  });

  it("W06 different moves at the two ends: each end by its own move", () => {
    const p = planArrowFollow([arrow()], new Map([["S", mv(S, 0, 10)], ["E", mv(E, 0, 50)]]), none);
    expect(upd(p)).toEqual({ id: "a", x: 100, y: 30, points: [[0, 0], [200, 40]], width: 200, height: 40 });
  });

  it("W07 mapPoint: grown box keeps distance below the bottom, proportional inside; a move gives p + move", () => {
    const b = box(0, 0, 100, 40);
    const grown = { x: 0, y: 0, width: 100, height: 100 };
    expect(mapPoint([50, 45], b, grown)).toEqual([50, 105]);
    expect(mapPoint([0, 20], b, grown)).toEqual([0, 50]);
    expect(mapPoint([100, -5], b, grown)).toEqual([100, -5]);
    expect(mapPoint([33, 7], b, { ...b, x: 10, y: -4 })).toEqual([43, 3]);
  });

  it("W08 inputs are not changed and updates hold only the listed keys", () => {
    const a = arrow({ boundElements: [{ id: "l", type: "text" }] });
    const l: ArrowEl = { id: "l", type: "text", x: 185, y: 10, width: 30, height: 20 };
    const els = [a, l];
    const deep = (v: unknown): unknown => { if (v && typeof v === "object") { Object.values(v).forEach(deep); Object.freeze(v); } return v; };
    deep(els);
    const p = planArrowFollow(els, new Map([["E", mv(E, 0, 80)]]), none);
    expect(Object.keys(p.arrows[0]).sort()).toEqual(["height", "id", "points", "width", "x", "y"]);
    expect(Object.keys(p.labels[0]).sort()).toEqual(["id", "x", "y"]);
  });

  it("W09 a rotated arrow moves only when both ends move equally", () => {
    const rot = arrow({ angle: 1 });
    expect(planArrowFollow([rot], new Map([["E", mv(E, 0, 80)]]), none).arrows).toEqual([]);
    const both = planArrowFollow([rot], new Map([["S", mv(S, 5, 5)], ["E", mv(E, 5, 5)]]), none);
    expect(upd(both)).toMatchObject({ x: 105, y: 25 });
  });

  it("W10 300 moved topics and 200 arrows in under 10 ms", () => {
    const moved = new Map<string, Move>();
    const els: ArrowEl[] = [];
    for (let i = 0; i < 300; i++) moved.set(`t${i}`, mv(box(i * 10, i * 5), 7, 9));
    for (let i = 0; i < 200; i++) els.push(arrow({ id: `a${i}`, startBinding: { elementId: `t${i}` }, endBinding: { elementId: `t${i + 50}` } }));
    const t0 = performance.now();
    const p = planArrowFollow(els, moved, none);
    expect(performance.now() - t0).toBeLessThan(10);
    expect(p.arrows.length).toBe(200);
  });
});
