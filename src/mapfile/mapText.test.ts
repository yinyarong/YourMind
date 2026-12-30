import { describe, expect, it } from "vitest";
import type { MapEl } from "./block";
import { splitFile } from "./block";
import { normalizeTopicText } from "./escape";
import { bigMixedScene, canon, drawings, HARD_TEXTS, rng, sceneOf, type Spec } from "./fixtures";
import { flatten, parseOutline } from "./outline";
import { readMap, removedTopicNames, serializeMap } from "./mapText";

const BG = "#fafafa";
let counter = 0;
const newId = () => `new-${++counter}`;
const topicsOf = (els: MapEl[]) =>
  els
    .filter((e) => (e.customData as { ym?: string } | undefined)?.ym === "node")
    .map((e) => {
      const c = e.customData as { parentId: string | null; order: number };
      const label = els.find((l) => l.containerId === e.id);
      return { id: e.id, parent: c.parentId, order: c.order, text: label?.originalText as string };
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));

describe("serializeMap and readMap", () => {
  it("L01: a map with hard texts and drawings comes back whole", () => {
    const { els, specs } = bigMixedScene();
    const text = serializeMap(els, BG);
    const r = readMap(text, "stem", { newId });
    expect(r.status).toBe("ok");
    expect(r.toBuild).toEqual([]);
    expect(r.removedIds).toEqual([]);
    expect(r.structureChanged).toBe(false);
    expect(r.background).toBe(BG);
    expect(topicsOf(r.elements)).toEqual(topicsOf(els));
    expect(canon(r.elements)).toEqual(canon(els));
    // the outline alone reads back to the exact texts
    const outline = splitFile(text).outline;
    const flat = flatten(parseOutline(outline, "stem"));
    expect(flat.length).toBe(specs.length);
    const byId = new Map(specs.map((s) => [s.id, s]));
    const expectedTexts = new Set(specs.map((s) => normalizeTopicText(s.text)));
    for (const f of flat) expect(expectedTexts.has(f.text), JSON.stringify(f.text)).toBe(true);
    expect(byId.size).toBe(60);
    // drawing text is not in the outline
    expect(outline).not.toMatch(/Floating note|Arrow label/);
    expect(text.split("\n").filter((l) => l.trim() === "-->").length).toBe(1);
  });

  it("L02: writing the read-back map again gives the same bytes", () => {
    const { els } = bigMixedScene();
    const text = serializeMap(els, BG);
    const r = readMap(text, "stem", { newId });
    expect(serializeMap(r.elements, r.background ?? "")).toBe(text);
  });

  it("deleted elements and branch lines are not written", () => {
    const els = sceneOf([
      { id: "m", parent: null, text: "M" },
      { id: "a", parent: "m", text: "A" },
    ]);
    els.push({ id: "line", type: "line", isDeleted: false, customData: { ym: "branch", childId: "a" } });
    els.push({ id: "gone", type: "rectangle", isDeleted: true });
    const text = serializeMap(els, BG);
    expect(text).not.toContain('"id":"line"');
    expect(text).not.toContain('"id":"gone"');
  });
});

const small = (): { els: MapEl[]; text: string } => {
  const specs: Spec[] = [
    { id: "m", parent: null, text: "Fruit plan" },
    { id: "f", parent: "m", text: "Fruit" },
    { id: "apple", parent: "f", text: "Apple" },
    { id: "green", parent: "apple", text: "Green apple" },
    { id: "pear", parent: "f", text: "Pear" },
    { id: "v", parent: "m", text: "Vegetables" },
    { id: "carrot", parent: "v", text: "Carrot" },
  ];
  const els = [...sceneOf(specs), ...drawings("apple", "carrot")];
  return { els, text: serializeMap(els, BG) };
};
const ids = (r: ReturnType<typeof readMap>) => topicsOf(r.elements).map((t) => t.id);

describe("L07: rewrites made by VMark", () => {
  it("L07: blank lines, * bullets, 4-space indents, unescaped # and a trailing blank line change nothing", () => {
    const specs: Spec[] = [
      { id: "m", parent: null, text: "Main" },
      { id: "a", parent: "m", text: "A" },
      { id: "a1", parent: "a", text: "#not-a-tag" },
      { id: "a2", parent: "a1", text: "deep" },
      { id: "b", parent: "m", text: "B" },
      { id: "b1", parent: "b", text: "x" },
    ];
    const els = sceneOf(specs);
    const text = serializeMap(els, BG);
    const [head, block] = [text.slice(0, text.indexOf("<!-- mindmap-data")), text.slice(text.indexOf("<!-- mindmap-data"))];
    const rewritten = head
      .replace(/\\#/g, "#")
      .replace(/^( *)- /gm, "$1* ")
      .replace(/^((?: {2})+)/gm, (m) => m + m)
      .replace(/^(\* .*)$/gm, "$1\n");
    const r = readMap(rewritten + block + "\n", "stem", { newId });
    expect(r.status).toBe("ok");
    expect(r.toBuild).toEqual([]);
    expect(r.removedIds).toEqual([]);
    expect(topicsOf(r.elements)).toEqual(topicsOf(els));
  });
});

describe("L08: outside edits", () => {
  it("L08: added, renamed, moved, deleted and reordered topics follow the matching rules", () => {
    const { text } = small();
    const outline = [
      "# Fruit plan",
      "",
      "## Fruit",
      "- Pear", // reordered before Apple
      "- Apple",
      "  - Green apple",
      "  - Lime", // added
      "- Carrot", // moved from Vegetables
      "",
      "## Greens", // Vegetables renamed
      "",
    ].join("\n");
    const edited = outline + text.slice(text.indexOf("<!-- mindmap-data"));
    const r = readMap(edited, "stem", { newId });
    const t = new Map(topicsOf(r.elements).map((x) => [x.id, x]));
    expect(r.status).toBe("ok");
    expect(t.get("pear")).toMatchObject({ parent: "f", order: 0 });
    expect(t.get("apple")).toMatchObject({ parent: "f", order: 1 });
    expect(t.get("carrot")).toMatchObject({ parent: "f", order: 2 });
    expect(r.toBuild.map((x) => x.text)).toEqual(["Lime", "Greens"]);
    const greens = r.toBuild.find((x) => x.text === "Greens");
    expect(greens?.id).toBe("v"); // renamed keeps its id
    expect(greens?.prevBox?.id).toBe("v");
    expect(r.elements.find((e) => e.id === "v")).toBeUndefined(); // rebuilt by the caller
    expect(r.structureChanged).toBe(true);
    expect(r.removedIds).toEqual([]);
  });

  it("L08: a deleted topic goes with its label; an arrow bound to it is kept but unbound", () => {
    const { text } = small();
    const outline = "# Fruit plan\n\n## Fruit\n- Apple\n  - Green apple\n- Pear\n\n## Vegetables\n\n";
    const r = readMap(outline + text.slice(text.indexOf("<!-- mindmap-data")), "stem", { newId });
    expect(r.removedIds).toEqual(["carrot"]);
    expect(r.removedNames).toEqual(["Carrot"]);
    expect(ids(r)).not.toContain("carrot");
    expect(r.elements.find((e) => e.id === "carrot-l")).toBeUndefined();
    const arrow = r.elements.find((e) => e.id === "arr");
    expect(arrow).toBeDefined();
    expect(arrow?.endBinding).toBeNull();
    expect(arrow?.startBinding).toMatchObject({ elementId: "apple" });
    expect(r.structureChanged).toBe(true);
  });
});

describe("removedTopicNames", () => {
  it("lists the scene's topics that the file no longer has", () => {
    const { els, text } = small();
    expect(removedTopicNames(text, "s", els)).toEqual([]);
    const outline = "# Fruit plan\n\n## Fruit\n- Apple\n  - Green apple\n\n## Vegetables\n\n";
    expect(removedTopicNames(outline, "s", els).sort()).toEqual(["Carrot", "Pear"]);
  });
});

describe("damaged files", () => {
  it("L05/L04: a missing or damaged block rebuilds the map from the outline, all texts present", () => {
    const { text } = small();
    const at = text.indexOf("<!-- mindmap-data");
    const missing = readMap(text.slice(0, at), "stem", { newId });
    expect(missing.status).toBe("noBlock");
    const damaged = readMap(text.slice(0, at + 300), "stem", { newId });
    expect(damaged.status).toBe("rebuilt");
    for (const r of [missing, damaged]) {
      expect(r.toBuild.map((x) => x.text).sort()).toEqual(
        ["Apple", "Carrot", "Fruit", "Fruit plan", "Green apple", "Pear", "Vegetables"].sort(),
      );
      expect(r.elements).toEqual([]);
      expect(r.toBuild[0].parentId).toBeNull();
    }
  });
  it("a damaged block is repaired from the last-saved copy (every element back)", () => {
    const { els, text } = small();
    const copy = splitFile(text).data;
    const broken = text.slice(0, text.indexOf("<!-- mindmap-data") + 300);
    const r = readMap(broken, "stem", { fallback: copy, newId });
    expect(r.status).toBe("repaired");
    expect(r.toBuild).toEqual([]);
    expect(canon(r.elements)).toEqual(canon(els));
  });
  it("L16: a bullet and a section appended after the block are read as outline", () => {
    const { text } = small();
    const r = readMap(text + "\n- Appended bullet\n\n## Appended section\n", "stem", { newId });
    expect(r.status).toBe("ok");
    const added = r.toBuild.map((x) => x.text).sort();
    expect(added).toEqual(["Appended bullet", "Appended section"]);
  });
  it("L12: a file that holds only a block gives a map with the file name; no crash", () => {
    const { text } = small();
    const only = text.slice(text.indexOf("<!-- mindmap-data"));
    const r = readMap(only, "My map", { newId });
    expect(r.status).toBe("ok");
    expect(r.mainId).toBe("m");
    expect(r.removedIds.length).toBe(6);
    expect(readMap("", "Empty", { newId }).toBuild.map((x) => x.text)).toEqual(["Empty"]);
  });
});

describe("L11: random maps and damage", () => {
  const WORDS = ["alpha", "beta", "gamma", "苹果", "香蕉", "w1", "w22", "kiwi", "plum"];
  const randomSpecs = (r: () => number): Spec[] => {
    const n = 1 + Math.floor(r() * 12);
    const specs: Spec[] = [{ id: "m", parent: null, text: "root " + WORDS[Math.floor(r() * WORDS.length)] }];
    for (let i = 1; i < n; i++) {
      const parent = specs[Math.floor(r() * specs.length)].id;
      const text = r() < 0.4 ? HARD_TEXTS[Math.floor(r() * HARD_TEXTS.length)] : WORDS[Math.floor(r() * WORDS.length)] + " " + i;
      specs.push({ id: `t${i}`, parent, text });
    }
    return specs;
  };
  it("L11: 200 seeded random maps round-trip exactly", () => {
    const r = rng(2024);
    for (let k = 0; k < 200; k++) {
      const els = sceneOf(randomSpecs(r));
      const text = serializeMap(els, BG);
      const back = readMap(text, "s", { newId });
      expect(back.toBuild, `map ${k}`).toEqual([]);
      expect(topicsOf(back.elements), `map ${k}`).toEqual(topicsOf(els));
      // the outline alone gives the same texts in the same tree shape
      const flat = flatten(parseOutline(splitFile(text).outline, "s"));
      expect(flat.map((f) => f.text).sort()).toEqual(topicsOf(els).map((t) => normalizeTopicText(t.text)).sort());
    }
  });
  it("L11: 200 random damages to the outline lose no word", () => {
    const r = rng(99);
    const words = (s: string) => (s.replace(/<br\s*\/?>/gi, " ").match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !/^(amp|copy)$/.test(w));
    for (let k = 0; k < 200; k++) {
      const specs = randomSpecs(r).map((s) => ({ ...s, text: s.text.replace(/&\w+;|&#\d+;/g, "x") }));
      const lines = splitFile(serializeMap(sceneOf(specs), BG)).outline.split("\n");
      for (let d = 0; d < 1 + Math.floor(r() * 4); d++) {
        const at = Math.floor(r() * lines.length);
        const kind = Math.floor(r() * 4);
        if (kind === 0) lines.splice(at, 0, "stray words " + k + "x" + d);
        else if (kind === 1) lines.splice(at, 1);
        else if (kind === 2) lines[at] = "      " + lines[at];
        else lines[at] = lines[at].replace(/^(#+|-) ?/, "");
      }
      const damaged = lines.join("\n");
      const have = flatten(parseOutline(damaged, "s")).map((f) => f.text).join("\n");
      for (const w of words(damaged)) expect(have, `${k}: ${w}`).toContain(w);
    }
  });
});

describe("L13: a big map", () => {
  it("L13: 1000 topics and 200 drawings write and read in under 200 ms each", () => {
    const specs: Spec[] = [{ id: "m", parent: null, text: "Main" }];
    for (let i = 1; i < 1000; i++) specs.push({ id: `t${i}`, parent: i < 20 ? "m" : `t${1 + (i % 19)}`, text: `Topic number ${i} 中文` });
    const els = sceneOf(specs);
    for (let i = 0; i < 200; i++) els.push({ id: `d${i}`, type: "rectangle", x: i * 3.3, y: i, width: 10, height: 10, isDeleted: false, version: 1 });
    let t0 = performance.now();
    const text = serializeMap(els, BG);
    const writeMs = performance.now() - t0;
    t0 = performance.now();
    const r = readMap(text, "s", { newId });
    const readMs = performance.now() - t0;
    console.log(`L13 size ${text.length} bytes, write ${writeMs.toFixed(0)} ms, read ${readMs.toFixed(0)} ms`);
    expect(r.toBuild).toEqual([]);
    expect(r.elements.length).toBe(els.length);
    expect(writeMs).toBeLessThan(200);
    expect(readMs).toBeLessThan(200);
  });
});
