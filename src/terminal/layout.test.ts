import { describe, expect, it } from "vitest";
import { panelWidth } from "./layout";

describe("panel width", () => {
  it("uses 480 by default when the window is wide enough", () => {
    expect(panelWidth(1600, null)).toBe(480);
    expect(panelWidth(1600, undefined)).toBe(480);
  });
  it("is at most 464 at the default 1200 px window (the map keeps 730, the divider 6)", () => {
    expect(panelWidth(1200, null)).toBe(464);
    expect(panelWidth(1200, 900)).toBe(464);
    expect(1200 - 6 - panelWidth(1200, 900)).toBe(730);
  });
  it("clamps a saved or dragged width between 360 and what the map leaves", () => {
    expect(panelWidth(1600, 100)).toBe(360);
    expect(panelWidth(1600, 700)).toBe(700);
    expect(panelWidth(1600, 5000)).toBe(1600 - 6 - 730);
  });
  it("keeps 360 px below 1096 px (the map may use the phone layout then)", () => {
    expect(panelWidth(1096, 480)).toBe(360);
    expect(panelWidth(900, 480)).toBe(360);
    expect(panelWidth(800, null)).toBe(360);
  });
  it("ignores a width that is not a number", () => {
    expect(panelWidth(1600, Number.NaN)).toBe(480);
    expect(panelWidth(1600, Number.POSITIVE_INFINITY)).toBe(480);
  });
});
