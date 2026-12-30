import { describe, expect, it } from "vitest";
import { matchNodes, type OutlineTopic, type PrevTopic } from "./match";

const p = (id: string, path: number[], text: string): PrevTopic => ({ id, path, text });
const o = (path: number[], text: string): OutlineTopic => ({ path, text });

describe("L14: matchNodes", () => {
  const prev = [p("m", [], "Main"), p("a", [0], "Apple"), p("b", [1], "Banana"), p("c", [2], "Cherry")];

  it("the main topic always matches, even renamed", () => {
    const r = matchNodes(prev, [o([], "Renamed main")]);
    expect(r.ids).toEqual(["m"]);
    expect(r.removed).toEqual(["a", "b", "c"]);
  });
  it("same place and text keeps ids", () => {
    const r = matchNodes(prev, [o([], "Main"), o([0], "Apple"), o([1], "Banana"), o([2], "Cherry")]);
    expect(r.ids).toEqual(["m", "a", "b", "c"]);
    expect(r.added).toEqual([]);
    expect(r.removed).toEqual([]);
  });
  it("a moved topic with unique text keeps its id", () => {
    const r = matchNodes(prev, [o([], "Main"), o([0], "Banana"), o([1], "Apple"), o([2], "Cherry")]);
    expect(r.ids).toEqual(["m", "b", "a", "c"]);
  });
  it("a renamed topic at the same place keeps its id", () => {
    const r = matchNodes(prev, [o([], "Main"), o([0], "Apple"), o([1], "Blueberry"), o([2], "Cherry")]);
    expect(r.ids).toEqual(["m", "a", "b", "c"]);
  });
  it("added and removed topics are reported", () => {
    const r = matchNodes(prev, [o([], "Main"), o([0], "Apple"), o([1], "Date"), o([1, 0], "Pit")]);
    expect(r.ids).toEqual(["m", "a", "b", null]);
    expect(r.added).toEqual([3]);
    expect(r.removed).toEqual(["c"]);
  });
  it("duplicates: place and text first; a leftover unique text then follows its topic", () => {
    const dup = [p("m", [], "M"), p("x1", [0], "Same"), p("x2", [1], "Same")];
    const r = matchNodes(dup, [o([], "M"), o([0], "Same"), o([1], "Same")]);
    expect(r.ids).toEqual(["m", "x1", "x2"]);
    const swapped = matchNodes(dup, [o([], "M"), o([0], "Same"), o([1], "Other"), o([2], "Same")]);
    expect(swapped.ids[1]).toBe("x1");
    expect(swapped.ids[2]).toBeNull(); // the leftover "Same" moved to the end and took x2 by unique text
    expect(swapped.ids[3]).toBe("x2");
  });
  it("uses each previous topic only once", () => {
    const r = matchNodes([p("m", [], "M"), p("a", [0], "A")], [o([], "M"), o([0], "A"), o([1], "A")]);
    expect(r.ids.filter((x) => x === "a").length).toBe(1);
  });
});
