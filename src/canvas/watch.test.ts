import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BusyTracker, COMPOSE_STALE_MS } from "./watch";

const typing = (on: boolean) => ({ getAppState: () => ({ editingTextElement: on ? {} : null }) });

describe("busy tracking", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => vi.useRealTimers());

  it("is busy while a text is typed, the mouse is down, or a composition is open", () => {
    const t = new BusyTracker();
    expect(t.isBusy(typing(false))).toBe(false);
    expect(t.isBusy(null)).toBe(false);
    expect(t.isBusy(typing(true))).toBe(true);
    t.mouseDown = true;
    expect(t.isBusy(typing(false))).toBe(true);
    t.mouseDown = false;
    t.composing = true;
    t.composedAt = Date.now();
    expect(t.isBusy(typing(false))).toBe(true);
  });
  it("a composition whose end was never reported stops counting after 20 s", () => {
    const t = new BusyTracker();
    t.composing = true;
    t.composedAt = Date.now();
    vi.setSystemTime(1_000_000 + COMPOSE_STALE_MS - 1);
    expect(t.isBusy(null)).toBe(true);
    vi.setSystemTime(1_000_000 + COMPOSE_STALE_MS);
    expect(t.isBusy(null)).toBe(false);
  });
});
