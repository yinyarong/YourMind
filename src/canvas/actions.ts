// Actions the user starts (key, button, menu). Each one reads the scene, plans with the plain
// code in src/mindmap, lays out, and makes ONE updateScene with IMMEDIATELY (one undo step).
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { GAP_X } from "../mindmap/layout";
import { buildTree, planAddChild, planAddSibling, planDelete, selectionAfterDelete } from "../mindmap/tree";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { getVisibleSceneBounds } from "@excalidraw/excalidraw";
import { Draft, makeTopic, readRecords, relayout, removeTopic, setTreeData } from "./elements";

export type Api = ExcalidrawImperativeAPI;

const newId = () => `t-${crypto.randomUUID()}`;

/** One undoable write that also selects the given topic (or nothing). */
export function commit(api: Api, d: Draft, selectId: string | null) {
  api.updateScene({
    elements: d.list,
    appState: { selectedElementIds: selectId ? { [selectId]: true } : {} },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

/** Scrolls the view (not the zoom) when the topic is outside it. */
function ensureVisible(api: Api, el: ExcalidrawElement | undefined) {
  if (!el) return;
  const [minX, minY, maxX, maxY] = getVisibleSceneBounds(api.getAppState());
  if (el.x < minX || el.y < minY || el.x + el.width > maxX || el.y + el.height > maxY) {
    api.scrollToContent(el, { animate: true });
  }
}

/** Adds a last child under `parentId`, selects it and starts typing in it. */
export function addChild(api: Api, parentId: string): string | null {
  const d = new Draft(api.getSceneElementsIncludingDeleted());
  const tree = buildTree(readRecords(d.list));
  const parent = d.get(parentId);
  if (!parent || !tree.nodes.has(parentId)) return null;
  const id = newId();
  const plan = planAddChild(tree, parentId, id);
  plan.updates.forEach((u) => setTreeData(d, u));
  d.add(...makeTopic(plan.added, parent.x + parent.width + GAP_X, parent.y, "Topic"));
  relayout(d);
  commit(api, d, id);
  ensureVisible(api, d.get(id));
  startEditing(api, id);
  return id;
}

/** Adds a topic directly below `nodeId` (on the main topic: a child), selects it, starts typing. */
export function addSibling(api: Api, nodeId: string): string | null {
  const d = new Draft(api.getSceneElementsIncludingDeleted());
  const tree = buildTree(readRecords(d.list));
  const node = d.get(nodeId);
  if (!node || !tree.nodes.has(nodeId)) return null;
  const id = newId();
  const plan = planAddSibling(tree, nodeId, id);
  plan.updates.forEach((u) => setTreeData(d, u));
  const parent = plan.added.parentId ? d.get(plan.added.parentId) : undefined;
  const x = parent ? parent.x + parent.width + GAP_X : node.x + node.width + GAP_X;
  d.add(...makeTopic(plan.added, x, node.y + node.height, "Topic"));
  relayout(d);
  commit(api, d, id);
  ensureVisible(api, d.get(id));
  startEditing(api, id);
  return id;
}

/** Deletes the given topics with all their sub-topics, in one step. The main topic is kept. */
export function deleteTopics(api: Api, ids: string[]) {
  const d = new Draft(api.getSceneElementsIncludingDeleted());
  const tree = buildTree(readRecords(d.list));
  const gone = planDelete(tree, ids);
  if (gone.length === 0) return;
  const next = selectionAfterDelete(tree, ids);
  gone.forEach((id) => removeTopic(d, id));
  relayout(d);
  commit(api, d, next);
}

/**
 * Starts typing in a topic: a flagged synthetic Enter on the document (Excalidraw starts editing
 * the one selected box), after the next frame; a synthetic double-click when that did not work.
 */
export function startEditing(api: Api, id: string) {
  requestAnimationFrame(() => {
    const ev = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true });
    (ev as unknown as { ymSynthetic: boolean }).ymSynthetic = true;
    document.dispatchEvent(ev);
    // React applies the state change after this event, so look again one frame later.
    requestAnimationFrame(() => {
      if (api.getAppState().editingTextElement) return;
      const box = api.getSceneElements().find((e) => e.id === id);
      const canvas = document.querySelector<HTMLCanvasElement>("canvas.interactive");
      if (!box || !canvas) return;
      const s = api.getAppState();
      const r = canvas.getBoundingClientRect();
      const cx = r.left + (box.x + box.width / 2 + s.scrollX) * s.zoom.value;
      const cy = r.top + (box.y + box.height / 2 + s.scrollY) * s.zoom.value;
      canvas.dispatchEvent(
        new MouseEvent("dblclick", { clientX: cx, clientY: cy, bubbles: true, cancelable: true, detail: 2 }),
      );
    });
  });
}
