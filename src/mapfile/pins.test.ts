// Hand-placed topics (customData.pinned) in the file: they survive saving, reading and outside edits.
import { describe, expect, it } from "vitest";
import type { MapEl } from "./block";
import { bigMixedScene, canon, sceneOf } from "./fixtures";
import { readMap, serializeMap } from "./mapText";

let counter = 0;
const newId = () => `new-${++counter}`;
const SPECS = [
  { id: "m", parent: null, text: "Main" },
  { id: "a", parent: "m", text: "A" },
  { id: "a1", parent: "a", text: "A1" },
  { id: "a2", parent: "a", text: "A2" },
  { id: "b", parent: "m", text: "B" },
  { id: "b1", parent: "b", text: "B1" },
  { id: "c", parent: "m", text: "C" },
];
/** The map with A (at 900.5/-400.25) and A2 (at -30/12) hand-placed. */
function pinnedScene(): MapEl[] {
  return sceneOf(SPECS).map((e) => {
    if (e.id === "a") return { ...e, x: 900.5, y: -400.25, customData: { ...(e.customData as object), pinned: true } };
    if (e.id === "a2") return { ...e, x: -30, y: 12, customData: { ...(e.customData as object), pinned: true } };
    return e;
  });
}
const BG = "#ffffff";
const OUTLINE = "# Main\n\n## A\n- A1\n- A2\n\n## B\n- B1\n\n## C\n\n";
const pin = (els: MapEl[], id: string) => (els.find((e) => e.id === id)?.customData as { pinned?: unknown }).pinned;
const withOutline = (text: string, outline: string) => outline + text.slice(text.indexOf("<!-- mindmap-data"));

describe("hand-placed topics in the file", () => {
  const text = serializeMap(pinnedScene(), BG);

  it("H01: the mark, x and y round-trip exactly, and automatic topics have no pinned key", () => {
    const r = readMap(text, "stem", { newId });
    expect(r.toBuild).toEqual([]);
    const a = r.elements.find((e) => e.id === "a") as MapEl & { x: number; y: number };
    expect([a.x, a.y, pin(r.elements, "a"), pin(r.elements, "a2")]).toEqual([900.5, -400.25, true, true]);
    for (const e of r.elements) {
      if (e.id === "a" || e.id === "a2") continue;
      expect(e.customData && "pinned" in (e.customData as object)).toBeFalsy();
    }
    expect(serializeMap(r.elements, r.background ?? "")).toBe(text);
  });

  it("H02: a topic added outside keeps the marks and the positions", () => {
    const r = readMap(withOutline(text, OUTLINE.replace("- B1\n", "- B1\n- From outside\n")), "stem", { newId });
    expect(r.toBuild.map((t) => t.text)).toEqual(["From outside"]);
    expect([pin(r.elements, "a"), pin(r.elements, "a2")]).toEqual([true, true]);
    const a2 = r.elements.find((e) => e.id === "a2") as MapEl & { x: number; y: number };
    expect([a2.x, a2.y]).toEqual([-30, 12]);
  });

  it("H03: a rename keeps the mark (and the old box with its position)", () => {
    const r = readMap(withOutline(text, OUTLINE.replace("## A\n", "## A renamed\n")), "stem", { newId });
    const t = r.toBuild.find((b) => b.id === "a");
    expect(t?.pinned).toBe(true);
    expect((t?.prevBox as { x: number } | undefined)?.x).toBe(900.5);
    // an automatic topic that is renamed carries no mark
    const r2 = readMap(withOutline(text, OUTLINE.replace("## B\n", "## B renamed\n")), "stem", { newId });
    expect(r2.toBuild.find((b) => b.id === "b")?.pinned).toBeUndefined();
  });

  it("H04: a new parent removes the mark", () => {
    const moved = "# Main\n\n## A\n- A1\n\n## B\n- B1\n\n## C\n- A2\n\n";
    const r = readMap(withOutline(text, moved), "stem", { newId });
    expect(r.toBuild).toEqual([]);
    const a2 = r.elements.find((e) => e.id === "a2");
    expect((a2?.customData as { parentId: string }).parentId).toBe("c");
    expect(a2?.customData && "pinned" in (a2.customData as object)).toBe(false);
    expect(pin(r.elements, "a")).toBe(true); // the other mark stays
    // moved and renamed at once: the rebuilt topic has no mark either
    const r2 = readMap(withOutline(text, moved.replace("A2", "A2 new")), "stem", { newId });
    expect(r2.toBuild.find((b) => b.id === "a2")?.pinned).toBeUndefined();
  });

  it("H05: a reorder keeps the mark", () => {
    const reordered = "# Main\n\n## C\n\n## A\n- A2\n- A1\n\n## B\n- B1\n\n";
    const r = readMap(withOutline(text, reordered), "stem", { newId });
    expect(r.toBuild).toEqual([]);
    expect([pin(r.elements, "a"), pin(r.elements, "a2")]).toEqual([true, true]);
  });

  it("H06: a file without marks reads exactly as before", () => {
    const { els } = bigMixedScene();
    const plain = serializeMap(els, BG);
    expect(plain).not.toContain("pinned");
    const r = readMap(plain, "stem", { newId });
    expect(canon(r.elements)).toEqual(canon(els));
    expect(serializeMap(r.elements, r.background ?? "")).toBe(plain);
  });
});
