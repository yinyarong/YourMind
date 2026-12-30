import { describe, expect, it } from "vitest";
import { inTerminal } from "./inTerminal";

/** A fake element: `closest` finds the terminal root when `inside` is true. */
const el = (inside: boolean) => ({ closest: (sel: string) => (inside && sel === "[data-ym-terminal]" ? {} : null) });

describe("inTerminal", () => {
  it("is true for an element inside the terminal panel", () => {
    expect(inTerminal(el(true) as never)).toBe(true);
  });
  it("is false for an element on the map", () => {
    expect(inTerminal(el(false) as never)).toBe(false);
  });
  it("is false for things that are not elements (window, document, null, undefined, plain objects)", () => {
    expect(inTerminal(null)).toBe(false);
    expect(inTerminal(undefined)).toBe(false);
    expect(inTerminal({} as never)).toBe(false);
    expect(inTerminal({ closest: 5 } as never)).toBe(false);
  });
  it("asks for exactly the terminal marker", () => {
    const asked: string[] = [];
    inTerminal({ closest: (s: string) => (asked.push(s), null) } as never);
    expect(asked).toEqual(["[data-ym-terminal]"]);
  });
});
