import { describe, expect, it } from "vitest";
import { answerReady, GUARD_MS } from "./askGuard";

describe("W10: the question guard", () => {
  it("W10: answers in the first 800 ms are ignored", () => {
    expect(GUARD_MS).toBe(800);
    expect(answerReady(1000, 1000)).toBe(false);
    expect(answerReady(1000, 1500)).toBe(false);
    expect(answerReady(1000, 1799)).toBe(false);
  });
  it("W10: from 800 ms on, answers count", () => {
    expect(answerReady(1000, 1800)).toBe(true);
    expect(answerReady(1000, 5000)).toBe(true);
  });
});
