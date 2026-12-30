// Reads topics and branch lines from the scene and builds changed copies of them.
// Every change makes a NEW object with newElementWith (never mutates), so undo stays right.
import { convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type {
  ExcalidrawElement,
  ExcalidrawLinearElement,
} from "@excalidraw/excalidraw/element/types";
import { buildTree, type NodeRecord, type Tree, type TreeData } from "../mindmap/tree";
import {
  MOVE_EPSILON,
  planLines,
  placeTopics,
  type Box,
  type ExistingLine,
  type Line,
  type Point,
} from "../mindmap/layout";
import { isPinned } from "../mindmap/move";
import { syncArrows } from "./arrows";

export const TOPIC_W = 160;
export const MAIN_W = 200;
const TOPIC_H = 44;
const MAIN_H = 60;

export type Els = readonly ExcalidrawElement[];

/** A working copy of the scene: changes are collected, nothing is written until the caller does it. */
export class Draft {
  list: ExcalidrawElement[];
  changed = false;
  /** Arrow ids that follow-up code must leave alone (Excalidraw moves them itself, e.g. selected during a drag). */
  keepArrows = new Set<string>();
  private index = new Map<string, number>();
  private base = new Map<string, Box>(); // each topic's box when it entered the draft

  constructor(els: Els) {
    this.list = [...els];
    this.list.forEach((e, i) => {
      this.index.set(e.id, i);
      this.remember(e);
    });
  }

  private remember(e: ExcalidrawElement) {
    if (custom(e).ym === "node") this.base.set(e.id, { x: e.x, y: e.y, width: e.width, height: e.height });
  }

  baseOf(id: string): Box | undefined {
    return this.base.get(id);
  }

  setBase(id: string, box: Box) {
    this.base.set(id, box);
  }

  get(id: string): ExcalidrawElement | undefined {
    const i = this.index.get(id);
    return i === undefined ? undefined : this.list[i];
  }

  set(id: string, updates: Record<string, unknown>) {
    const i = this.index.get(id);
    if (i === undefined) return;
    const prev = this.list[i];
    const next = newElementWith(prev, updates as never);
    if (next !== prev) {
      this.list[i] = next;
      this.changed = true;
    }
  }

  add(...els: ExcalidrawElement[]) {
    for (const e of els) {
      this.index.set(e.id, this.list.length);
      this.list.push(e);
      this.remember(e);
    }
    this.changed = true;
  }
}

type Custom = { ym?: string; parentId?: string | null; order?: number; childId?: string };
const custom = (e: ExcalidrawElement) => (e.customData ?? {}) as Custom;

export const isTopic = (e: ExcalidrawElement) => custom(e).ym === "node";
export const isBranch = (e: ExcalidrawElement) => custom(e).ym === "branch";

export function readRecords(els: Els): NodeRecord[] {
  const out: NodeRecord[] = [];
  for (const e of els) {
    if (!isTopic(e)) continue;
    const c = custom(e);
    out.push({
      id: e.id,
      parentId: typeof c.parentId === "string" ? c.parentId : null,
      order: typeof c.order === "number" ? c.order : 0,
      width: e.width,
      height: e.height,
      isDeleted: e.isDeleted,
    });
  }
  return out;
}

export function readLines(els: Els): ExistingLine[] {
  const out: ExistingLine[] = [];
  for (const e of els) {
    if (!isBranch(e) || e.type !== "line") continue;
    const pts = (e as ExcalidrawLinearElement).points;
    if (pts.length < 2) continue;
    const last = pts[pts.length - 1];
    out.push({
      id: e.id,
      childId: custom(e).childId ?? "",
      isDeleted: e.isDeleted,
      x1: e.x + pts[0][0],
      y1: e.y + pts[0][1],
      x2: e.x + last[0],
      y2: e.y + last[1],
    });
  }
  return out;
}

/** Where each living topic is now, and which of them are hand-placed (marked). */
export function readPlaces(d: Draft, tree: Tree): { actual: Map<string, Point>; pinned: Set<string> } {
  const actual = new Map<string, Point>();
  const pinned = new Set<string>();
  for (const id of tree.nodes.keys()) {
    const e = d.get(id);
    if (!e) continue;
    actual.set(id, { x: e.x, y: e.y });
    if (isPinned(e.customData)) pinned.add(id);
  }
  return { actual, pinned };
}

/** Adds or removes the "hand-placed" mark of a topic. This is the only place that writes it. */
export function setPinned(d: Draft, id: string, on: boolean) {
  const e = d.get(id);
  if (!e || isPinned(e.customData) === on) return;
  const { pinned: _old, ...rest } = (e.customData ?? {}) as Record<string, unknown>;
  d.set(id, { customData: on ? { ...rest, pinned: true } : rest });
}

/** Rectangle plus its text label. */
export function makeTopic(
  data: TreeData,
  x: number,
  y: number,
  text: string,
  isMain = false,
): ExcalidrawElement[] {
  return [
    ...convertToExcalidrawElements(
      [
        {
          type: "rectangle",
          id: data.id,
          x,
          y,
          width: isMain ? MAIN_W : TOPIC_W,
          height: isMain ? MAIN_H : TOPIC_H,
          backgroundColor: "#ffffff",
          fillStyle: "solid",
          label: { text },
          customData: { ym: "node", parentId: data.parentId, order: data.order },
        },
      ],
      { regenerateIds: false },
    ),
  ];
}

function makeLine(childId: string, l: Line): ExcalidrawElement {
  const dx = l.x2 - l.x1;
  const dy = l.y2 - l.y1;
  return convertToExcalidrawElements(
    [
      {
        type: "line",
        x: l.x1,
        y: l.y1,
        width: Math.abs(dx),
        height: Math.abs(dy),
        points: [
          [0, 0],
          [dx, dy],
        ],
        locked: true,
        customData: { ym: "branch", childId },
      },
    ],
    { regenerateIds: true },
  )[0];
}

export function setTreeData(d: Draft, t: TreeData) {
  const e = d.get(t.id);
  if (!e) return;
  d.set(t.id, { customData: { ...(e.customData ?? {}), ym: "node", parentId: t.parentId, order: t.order } });
}

/** The text label bound to a box, if it still exists. */
export function boundTextId(d: Draft, box: ExcalidrawElement): string | undefined {
  const b = box.boundElements?.find((x) => x.type === "text");
  return b && d.get(b.id) ? b.id : undefined;
}

/** Moves a topic and its text by the same offset. Moves under 0.5 px are ignored. */
export function moveTopic(d: Draft, id: string, x: number, y: number) {
  const box = d.get(id);
  if (!box) return;
  const dx = x - box.x;
  const dy = y - box.y;
  if (Math.abs(dx) < MOVE_EPSILON && Math.abs(dy) < MOVE_EPSILON) return;
  const tid = boundTextId(d, box);
  const text = tid ? d.get(tid) : undefined;
  d.set(id, { x, y });
  if (tid && text) d.set(tid, { x: text.x + dx, y: text.y + dy });
}

/** Marks a topic and its text deleted (its branch line goes with the next syncLines). */
export function removeTopic(d: Draft, id: string) {
  const box = d.get(id);
  if (!box) return;
  const tid = boundTextId(d, box);
  d.set(id, { isDeleted: true });
  if (tid) d.set(tid, { isDeleted: true });
}

/** Creates, moves and deletes branch lines so they match the topics' boxes. */
export function syncLines(d: Draft, tree: Tree) {
  syncArrows(d, tree);
  const boxes = new Map<string, Box>();
  for (const id of tree.nodes.keys()) {
    const e = d.get(id);
    if (e) boxes.set(id, { x: e.x, y: e.y, width: e.width, height: e.height });
  }
  const plan = planLines(tree, boxes, readLines(d.list));
  for (const id of plan.remove) d.set(id, { isDeleted: true });
  for (const m of plan.move) {
    const dx = m.line.x2 - m.line.x1;
    const dy = m.line.y2 - m.line.y1;
    d.set(m.lineId, {
      x: m.line.x1,
      y: m.line.y1,
      points: [
        [0, 0],
        [dx, dy],
      ],
      width: Math.abs(dx),
      height: Math.abs(dy),
    });
  }
  for (const c of plan.create) d.add(makeLine(c.childId, c.line));
}

/** Puts every automatic topic into the layout (hand-placed ones stay), then redraws the lines. Returns the tree. */
export function relayout(d: Draft): Tree {
  const tree = buildTree(readRecords(d.list));
  if (tree.mainId === null) return tree;
  const main = d.get(tree.mainId);
  if (!main) return tree;
  const { actual, pinned } = readPlaces(d, tree);
  const pos = placeTopics(tree, { x: main.x, y: main.y }, actual, pinned);
  for (const [id, p] of pos) if (!pinned.has(id) || id === tree.mainId) moveTopic(d, id, p.x, p.y);
  syncLines(d, tree);
  return tree;
}
