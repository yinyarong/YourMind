// Widths of the terminal panel. Excalidraw switches to its phone layout below 730 px, so the map keeps at
// least 730 px; the panel keeps at least 360 px, even when that makes the window too narrow for both.
export const DIVIDER = 6;
export const MIN_MAP = 730;
export const MIN_PANEL = 360;
export const DEFAULT_PANEL = 480;

/** The panel width for a window of `windowWidth` px; `wanted` is the width asked for (the saved one, or a drag). */
export function panelWidth(windowWidth: number, wanted: number | null | undefined): number {
  const asked = typeof wanted === "number" && Number.isFinite(wanted) ? wanted : DEFAULT_PANEL;
  const most = Math.max(MIN_PANEL, windowWidth - DIVIDER - MIN_MAP);
  return Math.round(Math.min(most, Math.max(MIN_PANEL, asked)));
}
