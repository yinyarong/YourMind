// Plain planner: where arrows (and their labels) go when the topics they are bound to were moved
// by our code. Structural types only, no Excalidraw import. It never writes bindings (ADR "arrows follow moved topics").
import type { Box } from "./layout";

export type ArrowEl = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  isDeleted?: boolean;
  points?: readonly (readonly number[])[];
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  boundElements?: readonly { id: string; type: string }[] | null;
};

export type Move = { before: Box; after: Box };
export type ArrowUpdate = { id: string; x: number; y: number; points: number[][]; width: number; height: number };
export type LabelUpdate = { id: string; x: number; y: number };
export type ArrowPlan = { arrows: ArrowUpdate[]; labels: LabelUpdate[] };

const EPS = 1e-6;

function axis(v: number, b0: number, s0: number, b1: number, s1: number): number {
  if (s0 === s1 || s0 <= 0) return v + (b1 - b0);
  if (v >= b0 && v <= b0 + s0) return b1 + ((v - b0) / s0) * s1;
  if (v < b0) return b1 - (b0 - v);
  return b1 + s1 + (v - (b0 + s0));
}

/** Where a point of the old box goes in the new box (per axis: pure move, proportional inside, kept distance outside). */
export function mapPoint(p: readonly [number, number], before: Box, after: Box): [number, number] {
  return [
    axis(p[0], before.x, before.width, after.x, after.width),
    axis(p[1], before.y, before.height, after.y, after.height),
  ];
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function pureShift(m: Move): { dx: number; dy: number } | null {
  if (Math.abs(m.before.width - m.after.width) > EPS || Math.abs(m.before.height - m.after.height) > EPS) return null;
  return { dx: m.after.x - m.before.x, dy: m.after.y - m.before.y };
}

export function planArrowFollow(
  elements: readonly ArrowEl[],
  moved: ReadonlyMap<string, Move>,
  keep: ReadonlySet<string>,
): ArrowPlan {
  const plan: ArrowPlan = { arrows: [], labels: [] };
  if (moved.size === 0) return plan;
  const byId = new Map<string, ArrowEl>();
  for (const e of elements) byId.set(e.id, e);

  for (const a of elements) {
    if (a.type !== "arrow" || a.isDeleted || keep.has(a.id)) continue;
    const pts = a.points;
    if (!pts || pts.length < 2 || !finite(a.x) || !finite(a.y)) continue;
    if (!pts.every((p) => p && finite(p[0]) && finite(p[1]))) continue;
    const ms = a.startBinding ? moved.get(a.startBinding.elementId) : undefined;
    const me = a.endBinding ? moved.get(a.endBinding.elementId) : undefined;
    if (!ms && !me) continue;

    const labelId = a.boundElements?.find((b) => b.type === "text")?.id;
    const label = labelId ? byId.get(labelId) : undefined;
    const sh = ms && me ? pureShift(ms) : null;
    const sh2 = ms && me ? pureShift(me) : null;

    // Both ends moved by the same amount: the whole arrow moves.
    if (sh && sh2 && Math.abs(sh.dx - sh2.dx) < 0.5 && Math.abs(sh.dy - sh2.dy) < 0.5) {
      plan.arrows.push({ id: a.id, x: a.x + sh.dx, y: a.y + sh.dy, points: pts.map((p) => [p[0], p[1]]), width: a.width, height: a.height });
      if (label && finite(label.x) && finite(label.y)) plan.labels.push({ id: label.id, x: label.x + sh.dx, y: label.y + sh.dy });
      continue;
    }
    if (a.angle) continue; // rotated arrows follow only a whole move

    const abs = pts.map((p) => [a.x + p[0], a.y + p[1]] as [number, number]);
    const last = abs.length - 1;
    if (ms) abs[0] = mapPoint(abs[0], ms.before, ms.after);
    if (me) abs[last] = mapPoint(abs[last], me.before, me.after);
    const [ox, oy] = abs[0];
    const rel = abs.map((p) => [p[0] - ox, p[1] - oy]);
    const xs = rel.map((p) => p[0]);
    const ys = rel.map((p) => p[1]);
    plan.arrows.push({
      id: a.id,
      x: ox,
      y: oy,
      points: rel,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    });
    if (label && abs.length === 2 && finite(label.width) && finite(label.height)) {
      const mx = (abs[0][0] + abs[1][0]) / 2;
      const my = (abs[0][1] + abs[1][1]) / 2;
      plan.labels.push({ id: label.id, x: mx - label.width / 2, y: my - label.height / 2 });
    }
  }
  return plan;
}
