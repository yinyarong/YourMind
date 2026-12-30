import { describe, expect, it } from "vitest";
import { flatten, parseOutline, writeOutline, type OutlineNode } from "./outline";

const n = (text: string, ...children: OutlineNode[]): OutlineNode => ({ text, children });
const texts = (root: OutlineNode) => flatten(root).map((i) => i.text);
const allText = (root: OutlineNode) => texts(root).join("\n");

describe("writeOutline", () => {
  it("writes # main, ## first level, nested bullets with 2 spaces, blank lines", () => {
    const tree = n("Fruit plan", n("Fruit", n("Apple", n("Green apple")), n("苹果")), n("Vegetables"));
    expect(writeOutline(tree)).toBe(
      "# Fruit plan\n\n## Fruit\n- Apple\n  - Green apple\n- 苹果\n\n## Vegetables\n\n",
    );
  });
  it("writes a main topic alone, and an empty topic", () => {
    expect(writeOutline(n("Only"))).toBe("# Only\n\n");
    expect(writeOutline(n("", n(""), n("x", n(""))))).toBe("#\n\n##\n\n## x\n- \n\n");
  });
  it("reads back what it wrote (nested, deep)", () => {
    const tree = n("M", n("A", n("a1", n("a2", n("a3", n("a4")))), n("a1b")), n("B"), n("C", n("c1")));
    expect(parseOutline(writeOutline(tree), "stem")).toEqual(tree);
  });
});

describe("parseOutline", () => {
  it("L12: no # line gives the file name; an empty file gives a main topic alone", () => {
    expect(parseOutline("## A\n- x\n", "My map")).toEqual(n("My map", n("A", n("x"))));
    expect(parseOutline("", "Empty")).toEqual(n("Empty"));
    expect(parseOutline("\n\n  \n", "Empty")).toEqual(n("Empty"));
  });
  it("accepts *, + and numbered bullets, closing # runs, and 4-space indents", () => {
    const t = parseOutline("# M ##\n\n## A ###\n* a\n    + a1\n    1. a2\n        2) a3\n", "s");
    expect(t).toEqual(n("M", n("A", n("a", n("a1"), n("a2", n("a3"))))));
  });
  it("a second # is a first-level topic; ### and deeper hang under the nearest smaller heading", () => {
    const t = parseOutline("# M\n### deep\n## A\n#### deeper\n# Second\n- s\n", "s");
    expect(t).toEqual(n("M", n("deep"), n("A", n("deeper")), n("Second", n("s"))));
  });
  it("an indented line under a bullet joins it; other text is one topic per paragraph", () => {
    const t = parseOutline("# M\n\n## A\n- one\n  more\n\nfirst para\nsecond line\n\nnext para\n", "s");
    expect(t).toEqual(n("M", n("A", n("one\nmore"), n("first para\nsecond line"), n("next para"))));
  });
  it("skips lines that carry no words (separators, empty rules)", () => {
    expect(parseOutline("# M\n---\n***\n___\n===\n- - -\n- a\n", "s")).toEqual(n("M", n("a")));
  });
  it("L09: CRLF, a BOM and Tabs read like LF and spaces", () => {
    const lf = "# M\n\n## A\n- a\n  - b\n";
    const odd = "\uFEFF# M\r\n\r\n## A\r\n- a\r\n\t- b\r\n";
    expect(parseOutline(odd, "s")).toEqual(parseOutline(lf, "s"));
  });
  it("L10: text outside the grammar is kept, every word in some topic", () => {
    const src = [
      "front matter line",
      "# Real title",
      "Some paragraph with words.",
      "> a quote about things",
      "```js",
      "let codeWord = 1;",
      "```",
      "| col1 | col2 |",
      "| ---- | ---- |",
      "| cellA | cellB |",
      "<!-- comment words -->",
      "- [ ] task item",
      "- [x] done task",
      "see [a link](http://example.com/x)",
      "# Second heading",
      "### Third level",
    ].join("\n");
    const root = parseOutline(src, "stem");
    const have = allText(root);
    expect(root.text).toBe("Real title");
    const words = src.match(/[\p{L}\p{N}]+/gu) ?? [];
    for (const w of words) expect(have, w).toContain(w);
  });
});
