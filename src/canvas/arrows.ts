// Arrows follow the topics that OUR code moved in this draft (ADR: arrows follow moved topics).
// It only edits the Draft (never writes the scene) and never touches bindings or tree data.
import type { Tree } from "../mindmap/tree";
import { planArrowFollow, type ArrowEl, type Move } from "../mindmap/arrows";
import type { Draft } from "./elements";

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

export function syncArrows(d: Draft, tree: Tree) {
  const moved = new Map<string, Move>();
  for (const id of tree.nodes.keys()) {
    const e = d.get(id);
    const before = d.baseOf(id);
    if (!e || !before) continue;
    if (same(e.x, before.x) && same(e.y, before.y) && same(e.width, before.width) && same(e.height, before.height)) continue;
    moved.set(id, { before, after: { x: e.x, y: e.y, width: e.width, height: e.height } });
  }
  if (moved.size === 0) return;
  const plan = planArrowFollow(d.list as unknown as ArrowEl[], moved, d.keepArrows);
  for (const a of plan.arrows) d.set(a.id, { x: a.x, y: a.y, points: a.points, width: a.width, height: a.height });
  for (const l of plan.labels) d.set(l.id, { x: l.x, y: l.y });
  for (const [id, m] of moved) d.setBase(id, m.after);
}
