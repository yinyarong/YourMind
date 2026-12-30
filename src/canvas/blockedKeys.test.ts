import { describe, expect, it } from "vitest";
import { isBlockedShortcut, isClearCanvasShortcut, type KeyLike } from "./blockedKeys";

const ev = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("blocked Excalidraw shortcuts", () => {
  it("blocks Cmd+Shift+E (either letter case) and the Ctrl version", () => {
    expect(isBlockedShortcut(ev("e", { metaKey: true, shiftKey: true }))).toBe(true);
    expect(isBlockedShortcut(ev("E", { metaKey: true, shiftKey: true }))).toBe(true);
    expect(isBlockedShortcut(ev("E", { ctrlKey: true, shiftKey: true }))).toBe(true);
  });
  it("lets Cmd+Shift+S through to keys.ts, which turns it into Save as", () => {
    expect(isBlockedShortcut(ev("s", { metaKey: true, shiftKey: true }))).toBe(false);
  });
  it("lets every other key through", () => {
    expect(isBlockedShortcut(ev("s", { metaKey: true }))).toBe(false);
    expect(isBlockedShortcut(ev("S", { shiftKey: true }))).toBe(false);
    expect(isBlockedShortcut(ev("z", { metaKey: true, shiftKey: true }))).toBe(false);
    expect(isBlockedShortcut(ev("Tab"))).toBe(false);
  });
  it("blocks Cmd+Option+Shift+E and Cmd+Ctrl+Shift+E (Option changes the letter, so the physical key counts)", () => {
    expect(isBlockedShortcut(ev("e", { metaKey: true, shiftKey: true, altKey: true }))).toBe(true);
    expect(isBlockedShortcut(ev("\u00b4", { code: "KeyE", metaKey: true, shiftKey: true, altKey: true }))).toBe(true);
    expect(isBlockedShortcut(ev("E", { metaKey: true, ctrlKey: true, shiftKey: true }))).toBe(true);
  });
  it("blocks Cmd+Backspace (Clear canvas) but not plain or other Backspace", () => {
    expect(isClearCanvasShortcut(ev("Backspace", { metaKey: true }))).toBe(true);
    expect(isClearCanvasShortcut(ev("Backspace", { ctrlKey: true }))).toBe(true);
    expect(isClearCanvasShortcut(ev("Backspace"))).toBe(false);
    expect(isClearCanvasShortcut(ev("Backspace", { metaKey: true, altKey: true }))).toBe(false);
    expect(isClearCanvasShortcut(ev("Delete", { metaKey: true }))).toBe(false);
  });
});
