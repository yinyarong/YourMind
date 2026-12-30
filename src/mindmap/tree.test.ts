import { describe, expect, it } from "vitest";
import {
  buildTree,
  planAddChild,
  planAddSibling,
  planDelete,
  selectionAfterDelete,
  type NodeRecord,
} from "./tree";

const rec = (
  id: string,
  parentId: string | null,
  order = 0,
  isDeleted = false,
): NodeRecord => ({ id, parentId, order, width: 160, height: 60, isDeleted });

describe("buildTree", () => {
  it("children follow order, ties by id", () => {
    const t = buildTree([
      rec("main", null),
      rec("c", "main", 1),
      rec("b", "main", 1),
      rec("a", "main", 2),
      rec("z", "main", 0),
    ]);
    expect(t.nodes.get("main")?.children).toEqual(["z", "b", "c", "a"]);
  });

  it("dead parent: hangs under the nearest living ancestor", () => {
    const t = buildTree([
      rec("main", null),
      rec("a", "main", 0),
      rec("b", "a", 0, true),
      rec("c", "b", 0),
    ]);
    expect(t.nodes.get("c")?.parentId).toBe("a");
    expect(t.nodes.get("a")?.children).toEqual(["c"]);
    expect(t.nodes.has("b")).toBe(false);
  });

  it("no living ancestor: hangs under the main topic", () => {
    const t = buildTree([
      rec("main", null),
      rec("b", "gone", 0, true),
      rec("c", "b", 0),
      rec("d", "missing", 1),
    ]);
    expect(t.nodes.get("c")?.parentId).toBe("main");
    expect(t.nodes.get("d")?.parentId).toBe("main");
  });

  it("parent loop: no hang, no crash", () => {
    const t = buildTree([
      rec("main", null),
      rec("a", "b", 0),
      rec("b", "a", 0),
      rec("s", "s", 0),
    ]);
    for (const id of ["a", "b", "s"]) {
      let cur: string | null = id;
      let steps = 0;
      while (cur !== null && steps < 10) {
        cur = t.nodes.get(cur)?.parentId ?? null;
        steps++;
      }
      expect(cur).toBeNull();
    }
    expect(t.nodes.size).toBe(4);
  });

  it("two roots: the first is the main topic", () => {
    const t = buildTree([rec("y", null, 1), rec("x", null, 0), rec("w", null, 0)]);
    expect(t.mainId).toBe("w");
    expect(t.nodes.get("x")?.parentId).toBe("w");
    expect(t.nodes.get("y")?.parentId).toBe("w");
  });

  it("no living topic: empty tree", () => {
    const t = buildTree([rec("main", null, 0, true)]);
    expect(t.mainId).toBeNull();
    expect(t.nodes.size).toBe(0);
  });
});

describe("plans", () => {
  const base = () =>
    buildTree([
      rec("main", null),
      rec("a", "main", 0),
      rec("b", "main", 1),
      rec("c", "main", 2),
      rec("a1", "a", 0),
    ]);

  it("add child goes last", () => {
    const p = planAddChild(base(), "main", "n");
    expect(p.added).toEqual({ id: "n", parentId: "main", order: 3 });
    expect(p.updates).toEqual([]);
    expect(planAddChild(base(), "b", "n").added).toEqual({ id: "n", parentId: "b", order: 0 });
  });

  it("add sibling inserts directly below and renumbers", () => {
    const p = planAddSibling(base(), "a", "n");
    expect(p.added).toEqual({ id: "n", parentId: "main", order: 1 });
    expect(p.updates).toEqual([
      { id: "b", parentId: "main", order: 2 },
      { id: "c", parentId: "main", order: 3 },
    ]);
  });

  it("add sibling repairs gaps in stored order", () => {
    const t = buildTree([rec("main", null), rec("a", "main", 5), rec("b", "main", 9)]);
    const p = planAddSibling(t, "a", "n");
    expect(p.added.order).toBe(1);
    expect(p.updates).toEqual([
      { id: "a", parentId: "main", order: 0 },
      { id: "b", parentId: "main", order: 2 },
    ]);
  });

  it("Enter on the main topic adds a child", () => {
    const p = planAddSibling(base(), "main", "n");
    expect(p.added).toEqual({ id: "n", parentId: "main", order: 3 });
  });

  it("delete takes whole sub-trees, removes duplicates, keeps the main topic", () => {
    const t = base();
    expect(planDelete(t, ["a"]).sort()).toEqual(["a", "a1"]);
    expect(planDelete(t, ["a", "a1", "a"]).sort()).toEqual(["a", "a1"]);
    expect(planDelete(t, ["main", "b"])).toEqual(["b"]);
    expect(planDelete(t, ["main"])).toEqual([]);
    expect(planDelete(t, ["nope"])).toEqual([]);
  });

  it("selection after delete: next sibling, else previous, else parent", () => {
    const t = base();
    expect(selectionAfterDelete(t, ["a"])).toBe("b");
    expect(selectionAfterDelete(t, ["c"])).toBe("b");
    expect(selectionAfterDelete(t, ["a1"])).toBe("a");
    expect(selectionAfterDelete(t, ["a", "b"])).toBe("c");
    expect(selectionAfterDelete(t, ["a", "b", "c"])).toBe("main");
    expect(selectionAfterDelete(t, ["main"])).toBeNull();
  });
});
