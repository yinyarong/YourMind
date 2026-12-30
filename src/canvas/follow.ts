// Dragging and nudging topics. A dragged topic takes its sub-topics along and becomes hand-placed
// (ADR 0007). Dragging: Excalidraw moves the selected boxes; apply() runs inside the reaction in
// reactions.ts and moves the sub-topics. Arrow keys: Excalidraw's own nudge cannot be undone (it
// records nothing), so topics are nudged here, in one undo step per key press.
import { CaptureUpdateAction, getSceneVersion } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { Point } from "../mindmap/layout";
import { isPinned, planFollow } from "../mindmap/move";
import { buildTree, type Tree } from "../mindmap/tree";
import { Draft, isTopic, moveTopic, readRecords, setPinned, syncLines } from "./elements";

type Api = ExcalidrawImperativeAPI;

/** A drag moves a topic only if it went at least this many screen px (a click can slip by one). */
const DRAG_SLOP_PX = 3;

export function createFollow() {
  let active = false; // between pointer down and the end of its last change
  let ending = false; // pointer is up; the next change is the last one
  let start = new Map<string, Point>();
  let pinnedAtStart = new Set<string>();

  const snapshot = (api: Api) => {
    start = new Map();
    pinnedAtStart = new Set();
    for (const e of api.getSceneElements()) {
      if (!isTopic(e)) continue;
      start.set(e.id, { x: e.x, y: e.y });
      if (isPinned(e.customData)) pinnedAtStart.add(e.id);
    }
  };

  /** Subscribes to pointer down and up; returns the function that unsubscribes. */
  function attach(api: Api): () => void {
    const offDown = api.onPointerDown(() => {
      snapshot(api);
      active = true;
      ending = false;
    });
    const offUp = api.onPointerUp(() => {
      ending = true;
      // A click that changes nothing makes no change event: end the gesture one frame later.
      requestAnimationFrame(() => {
        if (ending) active = false;
      });
    });
    return () => {
      offDown();
      offUp();
      active = false;
    };
  }

  /** Inside the reaction: moves the sub-topics of dragged topics and sets the marks, on the draft. */
  function apply(d: Draft, tree: Tree, s: AppState) {
    if (!active) return;
    if (ending) active = false;
    if (s.isResizing || s.isRotating || s.resizingElement) return;
    const selected = new Set(Object.keys(s.selectedElementIds).filter((id) => tree.nodes.has(id)));
    const now = new Map<string, Point>();
    for (const id of selected) {
      const e = d.get(id);
      if (e) now.set(id, { x: e.x, y: e.y });
    }
    const plan = planFollow(tree, start, now, selected, DRAG_SLOP_PX / s.zoom.value, pinnedAtStart);
    for (const [id, p] of plan.moves) moveTopic(d, id, p.x, p.y);
    for (const [id, on] of plan.pins) setPinned(d, id, on);
  }

  return { attach, apply };
}

export type Follow = ReturnType<typeof createFollow>;

// The scene before the first nudge of a run, and the version after the last one.
let nudgeStart: readonly ExcalidrawElement[] | null = null;
let nudgeVersion = 0;

/** Moves the given topics (and all their sub-topics) by dx, dy and marks them hand-placed. Not yet an undo step. */
export function nudgeTopics(api: Api, ids: string[], dx: number, dy: number) {
  const before = api.getSceneElementsIncludingDeleted();
  const d = new Draft(before);
  const tree = buildTree(readRecords(d.list));
  const sel = new Set(ids.filter((id) => tree.nodes.has(id)));
  if (sel.size === 0) return;
  const stack = [...sel];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(tree.nodes.get(id)?.children ?? []));
    const e = d.get(id);
    if (e) moveTopic(d, id, e.x + dx, e.y + dy);
  }
  for (const id of sel) setPinned(d, id, id !== tree.mainId);
  syncLines(d, tree);
  nudgeStart ??= before;
  nudgeVersion = getSceneVersion(d.list);
  api.updateScene({ elements: d.list, captureUpdate: CaptureUpdateAction.EVENTUALLY });
}

/**
 * Closes the undo step of the nudges so far: one step per key press, one for a held key.
 * Excalidraw's IMMEDIATELY write ignores elements that changed earlier without a capture, so the scene
 * first goes back to its state before the run (EVENTUALLY: no history), then the final state is written
 * with IMMEDIATELY in the same moment.
 */
export function endNudge(api: Api) {
  if (!nudgeStart) return;
  const start = nudgeStart;
  nudgeStart = null;
  const final = api.getSceneElementsIncludingDeleted();
  if (getSceneVersion(final) === nudgeVersion) {
    api.updateScene({ elements: start, captureUpdate: CaptureUpdateAction.EVENTUALLY });
  }
  api.updateScene({ elements: final, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}
