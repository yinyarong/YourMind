import { describe, expect, it } from "vitest";
import { cleanPaste } from "./paste";

// Control characters are built from character codes (a backslash escape typed into a tool call can be decoded).
const ESC = String.fromCharCode(27);
const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);
const TAB = String.fromCharCode(9);

describe("cleaning pasted text", () => {
  it("removes ESC, so colour codes and the end-of-paste mark lose their meaning", () => {
    const hostile = `${ESC}[31mred${ESC}[0m ${ESC}[201~echo PWNED${CR}`;
    const out = cleanPaste(hostile);
    expect(out).not.toContain(ESC);
    expect(out).toBe(`[31mred[0m [201~echo PWNED${CR}`);
  });
  it("removes other control characters but keeps Tab, line feed and carriage return", () => {
    const codes = [0, 1, 7, 8, 11, 12, 14, 27, 31, 127, 128, 133, 159];
    const noisy = codes.map((c) => String.fromCharCode(c)).join("") + `a${TAB}b${LF}c${CR}d`;
    expect(cleanPaste(noisy)).toBe(`a${TAB}b${LF}c${CR}d`);
  });
  it("keeps Chinese, emoji and ordinary text", () => {
    const text = "echo 思维导图 ✅ ok \u{1f600} é ü";
    expect(cleanPaste(text)).toBe(text);
    expect(cleanPaste("")).toBe("");
  });
  it("keeps characters just above the control range", () => {
    expect(cleanPaste(String.fromCharCode(160) + String.fromCharCode(32))).toBe(String.fromCharCode(160) + String.fromCharCode(32));
  });
});
