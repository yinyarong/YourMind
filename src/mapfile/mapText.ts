// A whole map file: scene elements -> text, and text -> what to put on the canvas.
// Plain code, no browser: elements are plain objects (the canvas hands in Excalidraw's).
import { buildTree, type NodeRecord, type Tree } from "../mindmap/tree";
import { normText } from "./escape";
import { splitFile, writeBlock, type BlockData, type MapEl } from "./block";
import { matchNodes, type PrevTopic } from "./match";
import { flatten, parseOutline, writeOutline, type OutlineNode } from "./outline";

type Custom = { ym?: string; parentId?: unknown; order?: unknown; pinned?: unknown };
const custom = (e: MapEl) => ((e.customData ?? {}) as Custom);
const isTopic = (e: MapEl) => custom(e).ym === "node";
const isBranch = (e: MapEl) => custom(e).ym === "branch";
const alive = (e: MapEl) => e.isDeleted !== true;

/** What the topics of a list of elements look like: tree, texts and label elements. */
function readTopics(els: MapEl[]) {
  const labels = new Map<string, MapEl>();
  for (const e of els) {
    if (e.type === "text" && alive(e) && typeof e.containerId === "string") labels.set(e.containerId, e);
  }
  const records: NodeRecord[] = [];
  for (const e of els) {
    if (!isTopic(e) || !alive(e)) continue;
    const c = custom(e);
    records.push({
      id: e.id,
      parentId: typeof c.parentId === "string" ? c.parentId : null,
      order: typeof c.order === "number" ? c.order : 0,
      width: typeof e.width === "number" ? e.width : 0,
      height: typeof e.height === "number" ? e.height : 0,
      isDeleted: false,
    });
  }
  const text = (id: string) => {
    const l = labels.get(id);
    return typeof l?.originalText === "string" ? l.originalText : typeof l?.text === "string" ? l.text : "";
  };
  return { tree: buildTree(records), text, labels };
}

/** The outline tree of a topic tree. */
function outlineOf(tree: Tree, text: (id: string) => string): OutlineNode {
  const make = (id: string): OutlineNode => ({
    text: text(id),
    children: (tree.nodes.get(id)?.children ?? []).map(make),
  });
  return tree.mainId === null ? { text: "", children: [] } : make(tree.mainId);
}

/** The file text for the current scene. Branch lines and deleted elements are left out. */
export function serializeMap(elements: MapEl[], background: string): string {
  const { tree, text } = readTopics(elements);
  const kept = elements.filter((e) => alive(e) && !isBranch(e));
  return writeOutline(outlineOf(tree, text)) + writeBlock({ background, elements: kept });
}

/** The topics of a scene with their paths (child numbers), for matching. */
function prevTopics(tree: Tree, text: (id: string) => string): PrevTopic[] {
  const out: PrevTopic[] = [];
  const visit = (id: string, path: number[]) => {
    out.push({ id, path, text: text(id) });
    (tree.nodes.get(id)?.children ?? []).forEach((c, i) => visit(c, [...path, i]));
  };
  if (tree.mainId !== null) visit(tree.mainId, []);
  return out;
}

export type NewTopic = {
  id: string;
  parentId: string | null;
  order: number;
  text: string;
  /** Set when an existing topic got new text: its old box and label (no longer in `elements`). */
  prevBox?: MapEl;
  prevLabel?: MapEl;
  /** Set when the renamed topic was hand-placed and keeps its parent (a new parent removes the mark). */
  pinned?: boolean;
};
export type ReadStatus = "ok" | "repaired" | "rebuilt" | "noBlock";

export type ReadResult = {
  status: ReadStatus;
  background: string | null;
  /** Elements to keep, with tree data brought in line with the outline. */
  elements: MapEl[];
  /** Topics to make (new ones, and renamed ones), parents before children. */
  toBuild: NewTopic[];
  removedIds: string[];
  removedNames: string[];
  structureChanged: boolean;
  mainId: string;
};

const defaultId = () => `t-${globalThis.crypto.randomUUID()}`;

/**
 * Reads a file. The outline decides which topics exist, their order and text; the block decides
 * ids, positions, styles and drawings. `fallback` is YourMind's own last-saved copy, used when the
 * block is missing or damaged.
 */
export function readMap(
  text: string,
  fileStem: string,
  opts: { fallback?: BlockData | null; newId?: () => string } = {},
): ReadResult {
  const newId = opts.newId ?? defaultId;
  const split = splitFile(text);
  const data = split.data ?? opts.fallback ?? null;
  const status: ReadStatus =
    split.status === "ok" ? "ok" : data ? "repaired" : split.status === "damaged" ? "rebuilt" : "noBlock";

  const els = data ? data.elements : [];
  const prev = readTopics(els);
  const prevList = prevTopics(prev.tree, prev.text);
  const prevById = new Map(prevList.map((p) => [p.id, p]));
  const flat = flatten(parseOutline(split.outline, fileStem));
  const m = matchNodes(prevList, flat);

  const finalIds = m.ids.map((id) => id ?? newId());
  const mainId = finalIds[0];
  const prevParent = (id: string) => prev.tree.nodes.get(id)?.parentId ?? null;
  const prevOrder = (id: string) => {
    const p = prev.tree.nodes.get(id)?.parentId;
    return p ? (prev.tree.nodes.get(p)?.children.indexOf(id) ?? 0) : 0;
  };

  let structureChanged = m.added.length > 0 || m.removed.length > 0;
  const toBuild: NewTopic[] = [];
  const treeData = new Map<string, { parentId: string | null; order: number }>();
  const dropIds = new Set<string>();
  flat.forEach((item, i) => {
    const id = finalIds[i];
    const parentId = item.parent < 0 ? null : finalIds[item.parent];
    const order = item.path.length ? item.path[item.path.length - 1] : 0;
    treeData.set(id, { parentId, order });
    if (m.ids[i] === null) {
      toBuild.push({ id, parentId, order, text: item.text });
      return;
    }
    if (prevParent(id) !== parentId || prevOrder(id) !== order) structureChanged = true;
    const old = prevById.get(id);
    if (old && normText(old.text) !== normText(item.text)) {
      structureChanged = true;
      const prevBox = els.find((e) => e.id === id);
      const prevLabel = prev.labels.get(id);
      const pinned = (prevBox ? custom(prevBox).pinned === true : false) && prevParent(id) === parentId;
      toBuild.push({ id, parentId, order, text: item.text, prevBox, prevLabel, ...(pinned ? { pinned } : {}) });
      dropIds.add(id);
      if (prevLabel) dropIds.add(prevLabel.id);
    }
  });

  const removed = new Set(m.removed);
  const removedBoxes = new Set(m.removed);
  const removedNames = m.removed.map((id) => prevById.get(id)?.text ?? "");
  for (const id of removed) {
    dropIds.add(id);
    const l = prev.labels.get(id);
    if (l) dropIds.add(l.id);
  }

  const unbind = (b: unknown) =>
    b && typeof b === "object" && removedBoxes.has((b as { elementId?: string }).elementId ?? "") ? null : b;
  const elements: MapEl[] = [];
  for (const e of els) {
    if (dropIds.has(e.id) || (isTopic(e) && !alive(e))) continue;
    if (isBranch(e)) continue;
    let out = e;
    if (isTopic(e) && treeData.has(e.id)) {
      const { pinned: wasPinned, ...rest } = (e.customData ?? {}) as { pinned?: unknown };
      // A topic that now hangs under another parent belongs to that branch's layout: it loses its mark.
      const keep = wasPinned !== undefined && prevParent(e.id) === treeData.get(e.id)?.parentId;
      out = { ...e, customData: { ...rest, ...(keep ? { pinned: wasPinned } : {}), ...treeData.get(e.id) } };
    }
    if ("startBinding" in out || "endBinding" in out) {
      const sb = unbind(out.startBinding);
      const eb = unbind(out.endBinding);
      if (sb !== out.startBinding || eb !== out.endBinding) out = { ...out, startBinding: sb, endBinding: eb };
    }
    elements.push(out);
  }

  return {
    status,
    background: data ? data.background : null,
    elements,
    toBuild,
    removedIds: m.removed,
    removedNames,
    structureChanged,
    mainId,
  };
}

/** Names of the scene's topics that a file's outline no longer has (for the "topics removed" question). */
export function removedTopicNames(text: string, fileStem: string, scene: MapEl[]): string[] {
  const prev = readTopics(scene);
  const prevList = prevTopics(prev.tree, prev.text);
  const flat = flatten(parseOutline(splitFile(text).outline, fileStem));
  const m = matchNodes(prevList, flat);
  const byId = new Map(prevList.map((p) => [p.id, p.text]));
  return m.removed.map((id) => byId.get(id) ?? "");
}
