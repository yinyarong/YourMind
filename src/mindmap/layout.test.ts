import { describe, expect, it } from "vitest";
import { branchLine, layoutTree, placeTopics, planLines, type Box, type ExistingLine, type Point } from "./layout";
import { buildTree, type NodeRecord } from "./tree";

const rec = (id: string, parentId: string | null, order: number, h = 60, w = 160): NodeRecord => ({
  id,
  parentId,
  order,
  width: w,
  height: h,
  isDeleted: false,
});

describe("layoutTree", () => {
  it("a lone main topic stays exactly put", () => {
    const t = buildTree([rec("main", null, 0, 60, 200)]);
    expect(layoutTree(t, { x: 12.5, y: -7 }).get("main")).toEqual({ x: 12.5, y: -7 });
  });

  it("children start at the parent's right edge + 60, are stacked 16 apart, and the parent is centred", () => {
    const t = buildTree([
      rec("main", null, 0, 60, 200),
      rec("a", "main", 0),
      rec("b", "main", 1),
      rec("c", "main", 2),
    ]);
    const p = layoutTree(t, { x: 0, y: 0 });
    for (const id of ["a", "b", "c"]) expect(p.get(id)?.x).toBe(260);
    expect(p.get("b")?.y).toBe((p.get("a")?.y ?? 0) + 76);
    expect(p.get("c")?.y).toBe((p.get("b")?.y ?? 0) + 76);
    // children block: 3*60 + 2*16 = 212, centred on the main topic's middle (30)
    expect(p.get("a")?.y).toBe(30 - 106);
    expect(p.get("main")).toEqual({ x: 0, y: 0 });
  });

  it("a tall box pushes the boxes below it down", () => {
    const t = buildTree([rec("main", null, 0), rec("a", "main", 0, 300), rec("b", "main", 1)]);
    const p = layoutTree(t, { x: 0, y: 0 });
    expect((p.get("b")?.y ?? 0) - (p.get("a")?.y ?? 0)).toBe(300 + 16);
  });

  it("a deep sub-tree gives its parent a taller band", () => {
    const t = buildTree([
      rec("main", null, 0),
      rec("a", "main", 0),
      rec("a1", "a", 0),
      rec("a2", "a", 1),
      rec("a3", "a", 2),
      rec("b", "main", 1),
    ]);
    const p = layoutTree(t, { x: 0, y: 0 });
    const aBottom = (p.get("a3")?.y ?? 0) + 60;
    expect((p.get("b")?.y ?? 0) >= aBottom + 16).toBe(true);
  });

  it("sizes below 1 px count as 1 px", () => {
    const t = buildTree([rec("main", null, 0, 0, 0), rec("a", "main", 0, -5, 0)]);
    const p = layoutTree(t, { x: 0, y: 0 });
    expect(p.get("a")?.x).toBe(1 + 60);
  });

  it("random trees: no overlap, children right of parents, same input same output", () => {
    for (let seed = 1; seed <= 50; seed++) {
      let s = seed * 2654435761;
      const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
      const n = 1 + Math.floor(rnd() * 300);
      const recs: NodeRecord[] = [rec("n0", null, 0, 60, 200)];
      const orders = new Map<string, number>();
      for (let i = 1; i < n; i++) {
        const parent = "n" + Math.floor(rnd() * i);
        const o = orders.get(parent) ?? 0;
        orders.set(parent, o + 1);
        recs.push(rec("n" + i, parent, o, 20 + Math.floor(rnd() * 200), 160));
      }
      const t = buildTree(recs);
      const p = layoutTree(t, { x: 5, y: 5 });
      const again = layoutTree(buildTree(recs), { x: 5, y: 5 });
      expect([...again]).toEqual([...p]);
      expect(p.size).toBe(n);
      const boxes = recs.map((r) => ({ ...(p.get(r.id) as { x: number; y: number }), w: r.width, h: r.height }));
      for (const node of t.nodes.values()) {
        if (node.parentId === null) continue;
        const a = p.get(node.parentId) as { x: number };
        const c = p.get(node.id) as { x: number };
        expect(c.x).toBeGreaterThan(a.x);
      }
      // overlap check per column (boxes in one column share x), sorted by y
      const cols = new Map<number, typeof boxes>();
      for (const b of boxes) cols.set(b.x, [...(cols.get(b.x) ?? []), b]);
      for (const col of cols.values()) {
        col.sort((u, v) => u.y - v.y);
        for (let i = 1; i < col.length; i++) {
          expect(col[i].y).toBeGreaterThanOrEqual(col[i - 1].y + col[i - 1].h - 1e-6);
        }
      }
    }
  });

  it("301 nodes laid out in under 50 ms", () => {
    const recs: NodeRecord[] = [rec("main", null, 0, 60, 200)];
    for (let i = 0; i < 300; i++) recs.push(rec("t" + i, i === 0 ? "main" : "t" + (i - 1 - (i % 3)), i % 5));
    const t = buildTree(recs);
    const start = performance.now();
    layoutTree(t, { x: 0, y: 0 });
    expect(performance.now() - start).toBeLessThan(50);
  });
});

describe("branch lines", () => {
  const box = (x: number, y: number, width = 160, height = 60): Box => ({ x, y, width, height });

  it("line end points", () => {
    expect(branchLine(box(0, 0, 200, 60), box(260, 100))).toEqual({ x1: 200, y1: 30, x2: 260, y2: 130 });
  });

  const tree = buildTree([rec("main", null, 0, 60, 200), rec("a", "main", 0), rec("b", "main", 1)]);
  const boxes = new Map<string, Box>([
    ["main", box(0, 0, 200)],
    ["a", box(260, -40)],
    ["b", box(260, 40)],
  ]);
  const line = (id: string, childId: string, y2: number, isDeleted = false): ExistingLine => ({
    id,
    childId,
    isDeleted,
    x1: 200,
    y1: 30,
    x2: 260,
    y2,
  });

  it("planLines creates missing lines", () => {
    const p = planLines(tree, boxes, []);
    expect(p.create.map((c) => c.childId)).toEqual(["a", "b"]);
    expect(p.move).toEqual([]);
    expect(p.remove).toEqual([]);
  });

  it("planLines moves a line that is off, but not under 0.5 px", () => {
    const p = planLines(tree, boxes, [line("la", "a", -20), line("lb", "b", 70.3)]);
    expect(p.create).toEqual([]);
    expect(p.move.map((m) => m.lineId)).toEqual(["la"]);
  });

  it("planLines deletes lines of dead topics, of the main topic and duplicates", () => {
    const p = planLines(tree, boxes, [
      line("la", "a", -10),
      line("la2", "a", -10),
      line("lx", "gone", 0),
      line("lm", "main", 0),
      line("ld", "b", 0, true),
    ]);
    expect(p.remove.sort()).toEqual(["la2", "lm", "lx"]);
    expect(p.create.map((c) => c.childId)).toEqual(["b"]);
  });

  it("planLines does nothing when everything is right", () => {
    const p = planLines(tree, boxes, [line("la", "a", -10), line("lb", "b", 70)]);
    expect(p).toEqual({ create: [], move: [], remove: [] });
  });
});

describe("placeTopics (hand-placed topics)", () => {
  const sample = () =>
    buildTree([
      rec("main", null, 0, 60, 200),
      rec("a", "main", 0),
      rec("a1", "a", 0),
      rec("a2", "a", 1),
      rec("b", "main", 1),
      rec("b1", "b", 0),
      rec("c", "main", 2),
    ]);
  const none = new Map<string, Point>();

  it("P01: no marks gives the same result as layoutTree", () => {
    const t = sample();
    expect(placeTopics(t, { x: 5, y: 7 }, none, new Set())).toEqual(layoutTree(t, { x: 5, y: 7 }));
    // marks without positions change nothing either
    expect(placeTopics(t, { x: 5, y: 7 }, none, new Set(["a"]))).toEqual(layoutTree(t, { x: 5, y: 7 }));
  });

  it("P02: a marked topic stays put, and its siblings keep their places", () => {
    const t = sample();
    const auto = layoutTree(t, { x: 0, y: 0 });
    const p = placeTopics(t, { x: 0, y: 0 }, new Map([["b", { x: 900, y: -300 }]]), new Set(["b"]));
    expect(p.get("b")).toEqual({ x: 900, y: -300 });
    for (const id of ["main", "a", "a1", "a2", "c"]) expect(p.get(id)).toEqual(auto.get(id));
  });

  it("P03: its automatic sub-topics keep their offsets", () => {
    const t = sample();
    const auto = layoutTree(t, { x: 0, y: 0 });
    const p = placeTopics(t, { x: 0, y: 0 }, new Map([["a", { x: 400, y: 250 }]]), new Set(["a"]));
    const off = { x: 400 - (auto.get("a")?.x ?? 0), y: 250 - (auto.get("a")?.y ?? 0) };
    for (const id of ["a1", "a2"]) {
      expect(p.get(id)).toEqual({ x: (auto.get(id)?.x ?? 0) + off.x, y: (auto.get(id)?.y ?? 0) + off.y });
    }
  });

  it("P04: a nested marked topic uses its own position", () => {
    const t = sample();
    const auto = layoutTree(t, { x: 0, y: 0 });
    const actual = new Map<string, Point>([
      ["a", { x: 400, y: 250 }],
      ["a2", { x: -50, y: -50 }],
    ]);
    const p = placeTopics(t, { x: 0, y: 0 }, actual, new Set(["a", "a2"]));
    expect(p.get("a2")).toEqual({ x: -50, y: -50 });
    const off = { x: 400 - (auto.get("a")?.x ?? 0), y: 250 - (auto.get("a")?.y ?? 0) };
    expect(p.get("a1")).toEqual({ x: (auto.get("a1")?.x ?? 0) + off.x, y: (auto.get("a1")?.y ?? 0) + off.y });
  });

  it("P05: the main topic is never treated as marked", () => {
    const t = sample();
    const p = placeTopics(t, { x: 10, y: 20 }, new Map([["main", { x: 999, y: 999 }]]), new Set(["main"]));
    expect(p.get("main")).toEqual({ x: 10, y: 20 });
  });

  it("P06: a marked topic without an actual position falls back to its automatic place", () => {
    const t = sample();
    const auto = layoutTree(t, { x: 0, y: 0 });
    const p = placeTopics(t, { x: 0, y: 0 }, new Map([["c", { x: 1, y: 1 }]]), new Set(["a", "c"]));
    expect(p.get("a")).toEqual(auto.get("a"));
    expect(p.get("a1")).toEqual(auto.get("a1"));
    expect(p.get("c")).toEqual({ x: 1, y: 1 });
  });

  it("P07: the line leaves the parent's left edge for a child wholly left of it", () => {
    const parent: Box = { x: 500, y: 0, width: 200, height: 60 };
    expect(branchLine(parent, { x: 100, y: 100, width: 160, height: 44 })).toEqual({ x1: 500, y1: 30, x2: 260, y2: 122 });
    // a child that only partly overlaps in x keeps the normal rule
    expect(branchLine(parent, { x: 400, y: 100, width: 160, height: 44 })).toEqual({ x1: 700, y1: 30, x2: 400, y2: 122 });
  });

  it("P08: 301 topics with 50 marks in under 50 ms", () => {
    const recs: NodeRecord[] = [rec("main", null, 0, 60, 200)];
    for (let i = 0; i < 300; i++) recs.push(rec("t" + i, i === 0 ? "main" : "t" + (i - 1 - (i % 3)), i % 5));
    const t = buildTree(recs);
    const actual = new Map<string, Point>();
    const pinned = new Set<string>();
    for (let i = 0; i < 300; i += 6) {
      actual.set("t" + i, { x: i * 3, y: -i });
      pinned.add("t" + i);
    }
    expect(pinned.size).toBe(50);
    const start = performance.now();
    const p = placeTopics(t, { x: 0, y: 0 }, actual, pinned);
    expect(performance.now() - start).toBeLessThan(50);
    expect(p.size).toBe(301);
  });
});
