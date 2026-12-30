// Plain tree logic for the mind map. No Excalidraw, no browser: runs in Node tests.

/** One topic as stored on the canvas (box size comes from the box itself). */
export type NodeRecord = {
  id: string;
  parentId: string | null;
  order: number;
  width: number;
  height: number;
  isDeleted: boolean;
};

export type TreeNode = {
  id: string;
  /** Where the topic hangs after tolerant reading (null only for the main topic). */
  parentId: string | null;
  children: string[];
  record: NodeRecord;
};

export type Tree = {
  mainId: string | null;
  nodes: Map<string, TreeNode>;
};

/** Tree data of one topic, as written to the canvas. */
export type TreeData = { id: string; parentId: string | null; order: number };

export type AddPlan = {
  /** The new topic's tree data. */
  added: TreeData;
  /** Existing topics whose tree data changes (renumbering). */
  updates: TreeData[];
};

const byOrderThenId = (a: NodeRecord, b: NodeRecord) =>
  a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Nearest living ancestor, walking through dead records; null when there is none. */
function nearestLivingAncestor(
  rec: NodeRecord,
  byId: Map<string, NodeRecord>,
): string | null {
  const seen = new Set<string>([rec.id]);
  let p = rec.parentId;
  while (p !== null && !seen.has(p)) {
    seen.add(p);
    const r = byId.get(p);
    if (!r) return null;
    if (!r.isDeleted) return r.id;
    p = r.parentId;
  }
  return null;
}

export function buildTree(records: NodeRecord[]): Tree {
  const byId = new Map(records.map((r) => [r.id, r]));
  const living = records.filter((r) => !r.isDeleted).sort(byOrderThenId);
  const roots = living.filter((r) => r.parentId === null);
  const main = roots[0];
  const nodes = new Map<string, TreeNode>();
  if (!main) return { mainId: null, nodes };

  const parentOf = new Map<string, string>();
  for (const r of living) {
    if (r.id === main.id) continue;
    parentOf.set(r.id, nearestLivingAncestor(r, byId) ?? main.id);
  }
  // Break parent loops: the topic that closes a loop moves under the main topic.
  for (const r of [...living].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const path = new Set<string>();
    let cur: string | undefined = r.id;
    while (cur !== undefined && cur !== main.id) {
      path.add(cur);
      const next: string | undefined = parentOf.get(cur);
      if (next !== undefined && path.has(next)) {
        parentOf.set(cur, main.id);
        break;
      }
      cur = next;
    }
  }

  for (const r of living) {
    nodes.set(r.id, {
      id: r.id,
      parentId: r.id === main.id ? null : (parentOf.get(r.id) ?? main.id),
      children: [],
      record: r,
    });
  }
  for (const r of living) {
    const parent = nodes.get(parentOf.get(r.id) ?? "");
    if (r.id !== main.id && parent) parent.children.push(r.id);
  }
  return { mainId: main.id, nodes };
}

/** Tree data that differs from what is stored, for one parent's children in the given order. */
function renumber(tree: Tree, parentId: string, ids: string[], skipId?: string): TreeData[] {
  const out: TreeData[] = [];
  ids.forEach((id, order) => {
    if (id === skipId) return;
    const rec = tree.nodes.get(id)?.record;
    if (!rec || rec.parentId !== parentId || rec.order !== order) {
      out.push({ id, parentId, order });
    }
  });
  return out;
}

/** New last child of `parentId`. */
export function planAddChild(tree: Tree, parentId: string, newId: string): AddPlan {
  const parent = tree.nodes.get(parentId);
  const kids = parent ? parent.children : [];
  const ids = [...kids, newId];
  return {
    added: { id: newId, parentId, order: ids.length - 1 },
    updates: renumber(tree, parentId, ids, newId),
  };
}

/** New topic directly below `nodeId`; on the main topic it adds a child instead. */
export function planAddSibling(tree: Tree, nodeId: string, newId: string): AddPlan {
  const node = tree.nodes.get(nodeId);
  if (!node || node.parentId === null) {
    return planAddChild(tree, tree.mainId ?? nodeId, newId);
  }
  const kids = tree.nodes.get(node.parentId)?.children ?? [];
  const at = kids.indexOf(nodeId);
  const ids = [...kids.slice(0, at + 1), newId, ...kids.slice(at + 1)];
  return {
    added: { id: newId, parentId: node.parentId, order: at + 1 },
    updates: renumber(tree, node.parentId, ids, newId),
  };
}

/** Whole sub-trees of the given topics, without duplicates, never the main topic. */
export function planDelete(tree: Tree, ids: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    const node = tree.nodes.get(id);
    if (!node) return;
    seen.add(id);
    out.push(id);
    node.children.forEach(visit);
  };
  for (const id of ids) if (id !== tree.mainId) visit(id);
  return out;
}

/** What to select after deleting: next sibling, else previous, else parent. */
export function selectionAfterDelete(tree: Tree, ids: string[]): string | null {
  const gone = new Set(planDelete(tree, ids));
  const first = ids.find((id) => gone.has(id));
  if (first === undefined) return null;
  // Walk up to the highest removed topic so the neighbour is a survivor.
  let top = first;
  for (;;) {
    const p = tree.nodes.get(top)?.parentId;
    if (p && gone.has(p)) top = p;
    else break;
  }
  const parentId = tree.nodes.get(top)?.parentId ?? null;
  if (parentId === null) return tree.mainId;
  const kids = tree.nodes.get(parentId)?.children ?? [];
  const at = kids.indexOf(top);
  for (let i = at + 1; i < kids.length; i++) if (!gone.has(kids[i])) return kids[i];
  for (let i = at - 1; i >= 0; i--) if (!gone.has(kids[i])) return kids[i];
  return parentId;
}
