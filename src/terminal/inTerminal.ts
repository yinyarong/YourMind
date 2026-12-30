// True when an event target sits inside the terminal panel. Every window-wide listener of YourMind
// must call this first, so that keys typed for the terminal never become map shortcuts.
type MaybeElement = { closest?: (selector: string) => unknown } | null | undefined;

export function inTerminal(target: EventTarget | MaybeElement): boolean {
  const el = target as MaybeElement;
  return !!el && typeof el.closest === "function" && el.closest("[data-ym-terminal]") !== null;
}
