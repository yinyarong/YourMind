// Automatic layout (all branches to the right) and branch lines. Plain code, no browser.
import type { Tree } from "./tree";

export const GAP_X = 60; // child starts this far right of its parent's right edge
export const GAP_Y = 16; // between sibling bands
export const MOVE_EPSILON = 0.5; // smaller moves are not written

export type Point = { x: number; y: number };
export type Box = { x: number; y: number; width: number; height: number };
export type Line = { x1: number; y1: number; x2: number; y2: number };
export type ExistingLine = Line & { id: string; childId: string; isDeleted: boolean };

const size = (n: number) => (n < 1 ? 1 : n);

/** Top-left position of every living topic. The main topic stays at `mainPos`. */
export function layoutTree(tree: Tree, mainPos: Point): Map<string, Point> {
  const out = new Map<string, Point>();
  if (tree.mainId === null) return out;

  const band = new Map<string, number>(); // height of each sub-tree's band
  const childrenTotal = (id: string): number => {
    const kids = tree.nodes.get(id)?.children ?? [];
    return kids.reduce((s, k) => s + (band.get(k) ?? 0), 0) + GAP_Y * Math.max(0, kids.length - 1);
  };
  // Heights first, bottom-up, without recursion (deep trees stay safe).
  const order: string[] = [];
  const stack = [tree.mainId];
  while (stack.length) {
    const id = stack.pop() as string;
    order.push(id);
    stack.push(...(tree.nodes.get(id)?.children ?? []));
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const h = size(tree.nodes.get(id)?.record.height ?? 1);
    band.set(id, Math.max(h, childrenTotal(id)));
  }

  const main = tree.nodes.get(tree.mainId);
  if (!main) return out;
  const mainH = size(main.record.height);
  const mainBand = band.get(tree.mainId) ?? mainH;
  // (id, band top, x) — each box is centred in its own band.
  const todo: Array<[string, number, number]> = [
    [tree.mainId, mainPos.y + mainH / 2 - mainBand / 2, mainPos.x],
  ];
  while (todo.length) {
    const [id, top, x] = todo.pop() as [string, number, number];
    const node = tree.nodes.get(id);
    if (!node) continue;
    const w = size(node.record.width);
    const h = size(node.record.height);
    const b = band.get(id) ?? h;
    out.set(id, id === tree.mainId ? { x: mainPos.x, y: mainPos.y } : { x, y: top + b / 2 - h / 2 });
    let childTop = top + (b - childrenTotal(id)) / 2;
    for (const k of node.children) {
      todo.push([k, childTop, x + w + GAP_X]);
      childTop += (band.get(k) ?? 0) + GAP_Y;
    }
  }
  return out;
}

/**
 * Like layoutTree, but a hand-placed (marked) topic stays where it is (`actual`). Its automatic
 * sub-topics keep their offsets from it. A marked topic keeps its space among its siblings, and a
 * marked topic without an `actual` position, and the main topic, are laid out automatically.
 */
export function placeTopics(
  tree: Tree,
  mainPos: Point,
  actual: Map<string, Point>,
  pinned: Set<string>,
): Map<string, Point> {
  const auto = layoutTree(tree, mainPos);
  if (tree.mainId === null) return auto;
  const out = new Map<string, Point>();
  // (id, offset the automatic sub-topics of this topic inherit)
  const todo: Array<[string, Point]> = [[tree.mainId, { x: 0, y: 0 }]];
  while (todo.length) {
    const [id, inherited] = todo.pop() as [string, Point];
    const node = tree.nodes.get(id);
    const place = auto.get(id);
    if (!node || !place) continue;
    let offset = inherited;
    if (id === tree.mainId) {
      out.set(id, place);
    } else {
      const own = pinned.has(id) ? actual.get(id) : undefined;
      if (own) {
        out.set(id, { x: own.x, y: own.y });
        offset = { x: own.x - place.x, y: own.y - place.y };
      } else {
        out.set(id, { x: place.x + inherited.x, y: place.y + inherited.y });
      }
    }
    for (const k of node.children) todo.push([k, offset]);
  }
  return out;
}

/**
 * A branch line runs from the parent's right-edge middle to the child's left-edge middle. A child
 * that lies wholly left of its parent is joined from the parent's left edge to the child's right edge.
 */
export function branchLine(parent: Box, child: Box): Line {
  const left = child.x + child.width <= parent.x;
  return {
    x1: left ? parent.x : parent.x + parent.width,
    y1: parent.y + parent.height / 2,
    x2: left ? child.x + child.width : child.x,
    y2: child.y + child.height / 2,
  };
}

export type LinePlan = {
  create: Array<{ childId: string; line: Line }>;
  move: Array<{ lineId: string; childId: string; line: Line }>;
  remove: string[];
};

const differs = (a: Line, b: Line) =>
  Math.abs(a.x1 - b.x1) >= MOVE_EPSILON ||
  Math.abs(a.y1 - b.y1) >= MOVE_EPSILON ||
  Math.abs(a.x2 - b.x2) >= MOVE_EPSILON ||
  Math.abs(a.y2 - b.y2) >= MOVE_EPSILON;

/** Which branch lines to create, move and delete so each living non-main topic has one. */
export function planLines(
  tree: Tree,
  boxes: Map<string, Box>,
  lines: ExistingLine[],
): LinePlan {
  const plan: LinePlan = { create: [], move: [], remove: [] };
  const have = new Map<string, ExistingLine>();
  for (const l of lines) {
    if (l.isDeleted) continue;
    const wanted = l.childId !== tree.mainId && tree.nodes.has(l.childId);
    if (!wanted || have.has(l.childId)) plan.remove.push(l.id);
    else have.set(l.childId, l);
  }
  for (const node of tree.nodes.values()) {
    if (node.parentId === null) continue;
    const parentBox = boxes.get(node.parentId);
    const childBox = boxes.get(node.id);
    if (!parentBox || !childBox) continue;
    const line = branchLine(parentBox, childBox);
    const existing = have.get(node.id);
    if (!existing) plan.create.push({ childId: node.id, line });
    else if (differs(existing, line)) plan.move.push({ lineId: existing.id, childId: node.id, line });
  }
  return plan;
}
