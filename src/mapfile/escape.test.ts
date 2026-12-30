import { describe, expect, it } from "vitest";
import { escapeTopic, normText, normalizeTopicText, unescapeTopic } from "./escape";

const rt = (t: string) => unescapeTopic(escapeTopic(t));

describe("escapeTopic", () => {
  it("puts a backslash before the characters that are special anywhere", () => {
    expect(escapeTopic("a*b_c`d[e]f<g~h$i\\j")).toBe("a\\*b\\_c\\`d\\[e\\]f\\<g\\~h\\$i\\\\j");
  });
  it("escapes # > - + = | only at the start", () => {
    for (const c of ["#", ">", "-", "+", "=", "|"]) {
      expect(escapeTopic(c + "x")).toBe("\\" + c + "x");
      expect(escapeTopic("x" + c + "y")).toBe("x" + c + "y");
    }
  });
  it("escapes the dot or bracket after a leading number", () => {
    expect(escapeTopic("1. one")).toBe("1\\. one");
    expect(escapeTopic("23) two")).toBe("23\\) two");
    expect(escapeTopic("a 1. b")).toBe("a 1. b");
  });
  it("escapes a closing # run that follows a space", () => {
    expect(escapeTopic("Foo #")).toBe("Foo \\#");
    expect(escapeTopic("Foo ##")).toBe("Foo \\#\\#");
    expect(escapeTopic("Foo#")).toBe("Foo#");
  });
  it("escapes & only when it starts an entity", () => {
    expect(escapeTopic("a &amp; b")).toBe("a \\&amp; b");
    expect(escapeTopic("a &#65; b")).toBe("a \\&#65; b");
    expect(escapeTopic("A & B")).toBe("A & B");
  });
  it("turns line breaks into <br>, drops edge spaces, replaces control characters", () => {
    expect(escapeTopic("  one\ntwo\r\nthree  ")).toBe("one<br>two<br>three");
    expect(escapeTopic("a\u0001b")).toBe("a b");
    expect(escapeTopic("a\tb")).toBe("a\tb");
  });
  it("a literal <br> in the text stays text", () => {
    expect(rt("x <br> y")).toBe("x <br> y");
    expect(escapeTopic("x <br> y")).toBe("x \\<br> y");
  });
});

describe("unescapeTopic", () => {
  it("reads <br> in any case and form, and the common entities", () => {
    expect(unescapeTopic("a<br>b<BR/>c<br />d")).toBe("a\nb\nc\nd");
    expect(unescapeTopic("&amp; &lt; &gt; &quot; &#65; &#x4e2d;")).toBe('& < > " A 中');
  });
  it("keeps a backslash that is not before punctuation, and unknown entities", () => {
    expect(unescapeTopic("C:\\Users &copy;")).toBe("C:\\Users &copy;");
  });
  it("normText ignores spacing differences", () => {
    expect(normText("a   b \n  c ")).toBe("a b\nc");
  });
});

// A small seeded random generator, so a failure can be repeated.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe("L11: random texts come back unchanged", () => {
  it("L11: 1000 random strings round-trip after trimming", () => {
    const r = rng(7);
    const pool: string[] = [];
    for (let c = 33; c < 127; c++) pool.push(String.fromCharCode(c)); // every ASCII punctuation, digits, letters
    pool.push(" ", " ", " ", "\n", "\t", "中", "文", String.fromCodePoint(0x1f600), "é");
    for (let n = 0; n < 1000; n++) {
      const len = Math.floor(r() * 14);
      let t = "";
      for (let i = 0; i < len; i++) t += pool[Math.floor(r() * pool.length)];
      expect(rt(t), JSON.stringify(t)).toBe(normalizeTopicText(t));
      expect(escapeTopic(t)).not.toContain("\n");
    }
  });
});
