import { describe, expect, it } from "vitest";
import { readMap, serializeMap } from "../mapfile/mapText";
import { withRenamedBoxes } from "./renamedBoxes";

const topic = (id: string, parentId: string | null, order: number) => ({
  id, type: "rectangle", x: 0, y: 0, width: 40, height: 20, customData: { ym: "node", parentId, order },
});
const label = (id: string, text: string) => ({ id: `l-${id}`, type: "text", containerId: id, text, originalText: text });
const arrow = { id: "ar", type: "arrow", x: 0, y: 0, width: 5, height: 5, points: [[0, 0], [5, 5]],
  startBinding: { elementId: "a1", focus: 0, gap: 1 }, endBinding: { elementId: "m", focus: 0, gap: 1 } };

describe("R01 renamed topic keeps its box for the restore", () => {
  const els = [topic("m", null, 0), label("m", "Main"), topic("a1", "m", 0), label("a1", "A1"), arrow];
  const file = serializeMap(els, "#fff").replace(/^(\W*)A1$/m, "$1A1 renamed");
  const r = readMap(file, "Main");

  it("readMap drops the renamed box but keeps the arrow's binding (the cause)", () => {
    expect(r.elements.find((e) => e.id === "a1")).toBeUndefined();
    expect((r.elements.find((e) => e.id === "ar") as typeof arrow).startBinding.elementId).toBe("a1");
  });

  it("the restore input holds the old box, so the binding has a box to point at", () => {
    const { forRestore, renamedIds } = withRenamedBoxes(r);
    expect(forRestore.some((e) => e.id === "a1")).toBe(true);
    expect([...renamedIds]).toEqual(["a1"]);
    expect(forRestore.length).toBe(r.elements.length + 1);
  });

  it("nothing is added when no topic was renamed", () => {
    const same = readMap(serializeMap(els, "#fff"), "Main");
    const { forRestore, renamedIds } = withRenamedBoxes(same);
    expect(forRestore).toEqual(same.elements);
    expect(renamedIds.size).toBe(0);
  });
});
