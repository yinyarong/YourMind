// Test scenes for the file format tests (plain objects shaped like Excalidraw's elements).
import type { MapEl } from "./block";

export type Spec = { id: string; parent: string | null; text: string };

const base = { isDeleted: false, version: 3, versionNonce: 99, updated: 1700000000000, seed: 4242, angle: 0, opacity: 100 };

/** A topic: box plus its label. The label's `text` is a wrapped copy, `originalText` the real one. */
export function topicEls(s: Spec, order: number, x: number, y: number): MapEl[] {
  return [
    {
      ...base,
      id: s.id,
      type: "rectangle",
      x,
      y,
      width: 160.0004,
      height: 44,
      backgroundColor: "#ffffff",
      boundElements: [{ type: "text", id: s.id + "-l" }],
      customData: { ym: "node", parentId: s.parent, order },
    },
    {
      ...base,
      id: s.id + "-l",
      type: "text",
      x: x + 10,
      y: y + 10,
      width: 140,
      height: 24,
      containerId: s.id,
      text: s.text.replace(/ /g, "\n"),
      originalText: s.text,
      fontSize: 20,
      fontFamily: 5,
    },
  ];
}

/** Elements for a list of topic specs (parents listed before children). */
export function sceneOf(specs: Spec[]): MapEl[] {
  const orders = new Map<string, number>();
  const out: MapEl[] = [];
  specs.forEach((s, i) => {
    const k = s.parent ?? "";
    const order = orders.get(k) ?? 0;
    orders.set(k, order + 1);
    out.push(...topicEls(s, order, 300 * (s.parent ? 1 : 0), i * 50.12345));
  });
  return out;
}

/** A free text, a rectangle, a pen stroke and a labelled arrow bound to two topics. */
export function drawings(from: string, to: string): MapEl[] {
  return [
    { ...base, id: "free", type: "text", x: 10, y: 900, width: 120, height: 25, text: "Floating note 浮动文字", originalText: "Floating note 浮动文字" },
    { ...base, id: "rect", type: "rectangle", x: 5.5, y: 800, width: 100, height: 60 },
    { ...base, id: "pen", type: "freedraw", x: 50, y: 700, width: 40, height: 20, points: [[0, 0], [10, 5.1234567], [40, 20]], pressures: [] },
    {
      ...base,
      id: "arr",
      type: "arrow",
      x: 0,
      y: 0,
      width: 100,
      height: 50,
      points: [[0, 0], [100, 50]],
      startBinding: { elementId: from, focus: 0, gap: 4 },
      endBinding: { elementId: to, focus: 0, gap: 4 },
      boundElements: [{ type: "text", id: "arr-l" }],
    },
    { ...base, id: "arr-l", type: "text", x: 40, y: 20, width: 80, height: 25, containerId: "arr", text: "Arrow label", originalText: "Arrow label" },
  ];
}

/** Hard texts: every escaped character, Chinese, emoji, markup, numbers, backslashes, empty. */
export const HARD_TEXTS = [
  "苹果 Apple",
  "A --> B",
  "<b> & </b>",
  "*star* _under_ `tick` [link](x) ~tilde~ $dollar$",
  "1. not a list",
  "- not a bullet",
  "# not a heading",
  "> not a quote",
  "+ plus = equals | pipe",
  "back\\slash and \\* and \\#",
  "literal <br> inside",
  "two\nlines\nhere",
  "&amp; &#65; &copy; AT&T",
  "ends with #",
  "emoji \u{1f600} 你好",
  "",
  "  padded  ",
  "tab\tinside",
  "#tag and #not-a-tag",
  "2) paren list",
];

/** Seeded random numbers, so a failure can be repeated. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** The scene of L01: 60 topics (hard texts, 8 levels deep) plus drawings. */
export function bigMixedScene(): { els: MapEl[]; specs: Spec[] } {
  const specs: Spec[] = [{ id: "m", parent: null, text: "Main 主题" }];
  for (let i = 0; i < 59; i++) {
    const text = HARD_TEXTS[i % HARD_TEXTS.length] + (i >= HARD_TEXTS.length ? ` ${i}` : "");
    // First 8 topics make a chain 8 levels deep, then the rest spread over the first levels.
    const parent = i < 8 ? (i === 0 ? "m" : `t${i - 1}`) : i % 3 === 0 ? "m" : `t${i % 7}`;
    specs.push({ id: `t${i}`, parent, text });
  }
  return { els: [...sceneOf(specs), ...drawings("t1", "t4")], specs };
}

/** Elements as the block stores them: no volatile fields, rounded, keys sorted (for comparing). */
export function canon(els: MapEl[]): string[] {
  const clean = (v: unknown): unknown => {
    if (typeof v === "number") return Math.round(v * 1000) / 1000;
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const r: Record<string, unknown> = {};
      for (const k of Object.keys(o).sort()) if (!["version", "versionNonce", "updated"].includes(k) && o[k] !== undefined) r[k] = clean(o[k]);
      return r;
    }
    return v;
  };
  return els.map((e) => JSON.stringify(clean(e)));
}
