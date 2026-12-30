// Plain logic for "sub-topics follow a dragged topic" and "a dragged topic is hand-placed".
// No Excalidraw, no browser: runs in Node tests.
import type { Point } from "./layout";
import type { Tree } from "./tree";

export type FollowPlan = {
  /** Target position of every sub-topic that must follow (never a selected topic: Excalidraw moves those). */
  moves: Map<string, Point>;
  /** The wanted mark of every selected topic that moved (true = hand-placed). */
  pins: Map<string, boolean>;
};

/** True only for `pinned === true` in a topic's customData (anything else counts as automatic). */
export function isPinned(customData: unknown): boolean {
  return typeof customData === "object" && customData !== null && (customData as { pinned?: unknown }).pinned === true;
}

/**
 * `start` is where the topics were when the gesture began, `now` where they are. Each selected topic that
 * moved takes its sub-topics along: their target is their start position plus the topic's total move (so the
 * result does not depend on how many steps the mouse took). A topic is marked when it moved by at least
 * `minMove` (the main topic never); below that it keeps the mark it had at the start.
 */
export function planFollow(
  tree: Tree,
  start: Map<string, Point>,
  now: Map<string, Point>,
  selected: Set<string>,
  minMove: number,
  pinnedAtStart: Set<string>,
): FollowPlan {
  const plan: FollowPlan = { moves: new Map(), pins: new Map() };
  for (const id of selected) {
    const node = tree.nodes.get(id);
    const a = start.get(id);
    const b = now.get(id);
    if (!node || !a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dx === 0 && dy === 0) continue;
    plan.pins.set(id, id === tree.mainId ? false : Math.hypot(dx, dy) >= minMove || pinnedAtStart.has(id));
    const stack = [...node.children];
    while (stack.length) {
      const k = stack.pop() as string;
      const kid = tree.nodes.get(k);
      if (!kid) continue;
      stack.push(...kid.children);
      const s = start.get(k);
      if (!s || selected.has(k) || plan.moves.has(k)) continue;
      plan.moves.set(k, { x: s.x + dx, y: s.y + dy });
    }
  }
  return plan;
}
