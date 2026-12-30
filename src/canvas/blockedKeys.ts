// Excalidraw shortcuts that must do nothing in YourMind (their menu items are hidden, M2 item 4.5).

/** The parts of a keyboard event this check needs (so it can be tested without a browser). */
export type KeyLike = { key: string; code?: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean };

/**
 * Cmd+Shift+E (the export dialog would open invisibly and block the topic keys), also with Option
 * and/or Ctrl added (Cmd+Option+Shift+E, Cmd+Ctrl+Shift+E). Ctrl on Windows later.
 * With Option held the key letter changes on a Mac, so the physical key (code) is used when present.
 * Cmd+Shift+S is not blocked here any more: keys.ts hands it to "Save as" before Excalidraw sees it.
 */
export function isBlockedShortcut(ev: KeyLike): boolean {
  if (!ev.shiftKey || (!ev.metaKey && !ev.ctrlKey)) return false;
  const k = ev.code ? ev.code.toLowerCase() : "key" + ev.key.toLowerCase();
  return k === "keye";
}

/** Cmd+Backspace (Excalidraw would ask "Clear canvas"). Not blocked while typing: there it deletes a line. */
export function isClearCanvasShortcut(ev: KeyLike): boolean {
  return ev.key === "Backspace" && ev.metaKey !== ev.ctrlKey && !ev.altKey && !ev.shiftKey;
}
