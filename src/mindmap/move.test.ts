import { describe, expect, it } from "vitest";
import { isPinned, planFollow } from "./move";
import type { Point } from "./layout";
import { buildTree, type NodeRecord } from "./tree";

const rec = (id: string, parentId: string | null, order = 0): NodeRecord => ({
  id,
  parentId,
  order,
  width: 160,
  height: 44,
  isDeleted: false,
});
// main -> a -> a1 -> a11, a -> a2 ; main -> b
const tree = buildTree([
  rec("main", null),
  rec("a", "main", 0),
  rec("a1", "a", 0),
  rec("a11", "a1", 0),
  rec("a2", "a", 1),
  rec("b", "main", 1),
]);
const start = new Map<string, Point>([
  ["main", { x: 0, y: 0 }],
  ["a", { x: 260, y: -50 }],
  ["a1", { x: 480, y: -80 }],
  ["a11", { x: 700, y: -80 }],
  ["a2", { x: 480, y: -20 }],
  ["b", { x: 260, y: 50 }],
]);
const moved = (dx: number, dy: number, ids: string[]) => {
  const m = new Map(start);
  for (const id of ids) {
    const p = start.get(id) as Point;
    m.set(id, { x: p.x + dx, y: p.y + dy });
  }
  return m;
};
const none = new Set<string>();

describe("planFollow", () => {
  it("F01: a deep sub-tree follows", () => {
    const p = planFollow(tree, start, moved(100, 40, ["a"]), new Set(["a"]), 3, none);
    expect([...p.moves.keys()].sort()).toEqual(["a1", "a11", "a2"]);
    expect(p.moves.get("a11")).toEqual({ x: 800, y: -40 });
    expect(p.pins.get("a")).toBe(true);
  });

  it("F02: a hand-placed sub-topic follows too", () => {
    const p = planFollow(tree, start, moved(10, 0, ["a"]), new Set(["a"]), 3, new Set(["a1"]));
    expect(p.moves.get("a1")).toEqual({ x: 490, y: -80 });
  });

  it("F03: a selected sub-topic is not moved twice", () => {
    const sel = new Set(["a", "a1"]);
    const p = planFollow(tree, start, moved(50, 50, ["a", "a1"]), sel, 3, none);
    expect(p.moves.has("a1")).toBe(false);
    expect(p.moves.get("a11")).toEqual({ x: 750, y: -30 });
    expect(p.moves.get("a2")).toEqual({ x: 530, y: 30 });
  });

  it("F04: the result is the same for 1 or 10 steps", () => {
    const sel = new Set(["a"]);
    const once = planFollow(tree, start, moved(123.5, -77.25, ["a"]), sel, 3, none);
    let last = once;
    for (let i = 1; i <= 10; i++) last = planFollow(tree, start, moved((123.5 * i) / 10, (-77.25 * i) / 10, ["a"]), sel, 3, none);
    expect(last.moves).toEqual(once.moves);
  });

  it("F05: below the threshold the topic keeps its old mark, at the threshold it is marked", () => {
    const sel = new Set(["b"]);
    expect(planFollow(tree, start, moved(1, 1, ["b"]), sel, 3, none).pins.get("b")).toBe(false);
    expect(planFollow(tree, start, moved(1, 1, ["b"]), sel, 3, new Set(["b"])).pins.get("b")).toBe(true);
    expect(planFollow(tree, start, moved(3, 0, ["b"]), sel, 3, none).pins.get("b")).toBe(true);
    expect(planFollow(tree, start, moved(1, 0, ["b"]), sel, 0, none).pins.get("b")).toBe(true);
  });

  it("F06: the main topic moves everything and is never marked", () => {
    const p = planFollow(tree, start, moved(30, 30, ["main"]), new Set(["main"]), 3, none);
    expect(p.moves.size).toBe(5);
    expect(p.pins.get("main")).toBe(false);
  });

  it("F07: nothing moved gives an empty plan", () => {
    const p = planFollow(tree, start, new Map(start), new Set(["a", "b"]), 3, none);
    expect(p.moves.size).toBe(0);
    expect(p.pins.size).toBe(0);
  });

  it("F08: a moved topic outside the selection is ignored", () => {
    const p = planFollow(tree, start, moved(100, 0, ["a"]), new Set(["b"]), 3, none);
    expect(p.moves.size).toBe(0);
    expect(p.pins.size).toBe(0);
  });

  it("F09: isPinned is true only for pinned === true", () => {
    expect(isPinned({ ym: "node", pinned: true })).toBe(true);
    for (const v of [false, "true", 1, null, undefined, {}]) expect(isPinned({ pinned: v })).toBe(false);
    expect(isPinned(undefined)).toBe(false);
    expect(isPinned(null)).toBe(false);
    expect(isPinned("pinned")).toBe(false);
  });
});
