import { describe, expect, it } from "vitest";
import { BLOCK_HEADER, BLOCK_NOTE, splitFile, writeBlock, type MapEl } from "./block";
import { drawings, sceneOf } from "./fixtures";

const BS = String.fromCharCode(92);
const els = (): MapEl[] => [
  ...sceneOf([
    { id: "m", parent: null, text: "A --> B <b> & </b>" },
    { id: "a", parent: "m", text: "苹果" },
  ]),
  ...drawings("a", "m"),
];
const file = () => "# Main\n\n## x\n\n" + writeBlock({ background: "#fafafa", elements: els() });

describe("writeBlock", () => {
  it("L03: no raw < > &, no -->, no blank line; exactly one backslash before u003e", () => {
    const b = writeBlock({ background: "#fff", elements: els() });
    const json = b.split("\n").slice(2, -2).join("\n");
    expect(json).not.toMatch(/[<>&]/);
    expect(b.split("\n").filter((l) => l.trim() === "-->").length).toBe(1);
    expect(b).not.toContain("\n\n");
    expect(b.startsWith(BLOCK_HEADER + "\n" + BLOCK_NOTE + "\n")).toBe(true);
    expect(b.endsWith("\n-->\n")).toBe(true);
    const gt = b.split(BS + "u003e").length - 1;
    expect(gt).toBeGreaterThan(0);
    expect(b).not.toContain(BS + BS + "u003e"); // one backslash, never two
    expect(b).toContain(BS + "u003c");
    expect(b).toContain(BS + "u0026");
  });
  it("leaves out version fields, rounds to 3 decimals, sorts keys, one element per line", () => {
    const b = writeBlock({ background: "#fff", elements: els() });
    expect(b.split("\n").slice(3).join("\n")).not.toMatch(/"version"|"versionNonce"|"updated"/);
    expect(b).toContain('"width":160');
    expect(b).toContain("5.123");
    const line = b.split("\n").find((l) => l.includes('"id":"m"') && l.includes('"rectangle"')) ?? "";
    const keys = Object.keys(JSON.parse(line.replace(/,$/, "")));
    expect(keys).toEqual([...keys].sort());
  });
  it("writes an empty element list", () => {
    const s = splitFile("# M\n\n" + writeBlock({ background: "#fff", elements: [] }));
    expect(s.status).toBe("ok");
    expect(s.data?.elements).toEqual([]);
  });
});

describe("splitFile", () => {
  it("reads back what writeBlock wrote, with the exact texts", () => {
    const s = splitFile(file());
    expect(s.status).toBe("ok");
    expect(s.data?.background).toBe("#fafafa");
    expect(s.data?.elements.length).toBe(els().length);
    expect(s.data?.elements.find((e) => e.id === "m-l")?.originalText).toBe("A --> B <b> & </b>");
    expect(s.outline.trim()).toBe("# Main\n\n## x");
  });
  it("L05: a missing block gives status missing and the whole text as outline", () => {
    const s = splitFile("# M\n\n- a\n");
    expect(s.status).toBe("missing");
    expect(s.outline).toBe("# M\n\n- a\n");
  });
  it("L04: a block cut in half is damaged, and no JSON piece lands in the outline", () => {
    const f = file();
    const at = f.indexOf(BLOCK_NOTE) + 400;
    for (const cut of [f.slice(0, at), f.slice(0, at) + "\n-->\n"]) {
      const s = splitFile(cut);
      expect(s.status).toBe("damaged");
      expect(s.data).toBeNull();
      expect(s.outline).not.toMatch(/[{}]|"id"/);
    }
  });
  it("L06: a raw --> line inside the block makes it damaged, pieces stay out of the outline", () => {
    const lines = file().split("\n");
    const i = lines.findIndex((l) => l.includes('"id":"a"'));
    lines.splice(i, 0, "-->");
    const s = splitFile(lines.join("\n"));
    expect(s.status).toBe("damaged");
    expect(s.outline).not.toMatch(/[{}]|"id"/);
  });
  it("L16: lines after the block are outline", () => {
    const s = splitFile(file() + "\n- appended bullet\n\n## Appended section\n");
    expect(s.status).toBe("ok");
    expect(s.outline).toContain("- appended bullet");
    expect(s.outline).toContain("## Appended section");
  });
  it("rejects a block of another format or a newer version", () => {
    const mk = (obj: string) => `# M\n\n${BLOCK_HEADER}\nnote\n${obj}\n-->\n`;
    expect(splitFile(mk('{"format":"other","version":1,"elements":[]}')).status).toBe("damaged");
    expect(splitFile(mk('{"format":"yourmind-map","version":2,"elements":[]}')).status).toBe("damaged");
    expect(splitFile(mk('{"format":"yourmind-map","version":1,"elements":[{"x":1}]}')).status).toBe("damaged");
  });
});
