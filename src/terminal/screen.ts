// The xterm screen: options, addons, and the Mac keys (Cmd+C copies a selection, Cmd+K clears).
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

/** `onData` gets what the user types; `onLink` a Cmd+click on a link (the caller decides whether it opens). */
export function createScreen(onData: (data: string) => void, onLink: (e: MouseEvent, uri: string) => void) {
  const term = new Terminal({
    scrollback: 5000,
    fontFamily: 'Menlo, "PingFang SC", monospace',
    fontSize: 13,
    allowProposedApi: true, // for the unicode11 addon
    macOptionClickForcesSelection: true,
    linkHandler: { activate: onLink, allowNonHttpProtocols: false },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = "11";
  term.loadAddon(new WebLinksAddon(onLink));
  term.onData(onData);
  term.attachCustomKeyEventHandler((ev) => {
    if (ev.type !== "keydown" || !ev.metaKey) return true;
    const k = ev.key.toLowerCase();
    if (k === "c" && term.hasSelection()) {
      void navigator.clipboard.writeText(term.getSelection());
      return false;
    }
    if (k === "k") {
      term.clear();
      return false;
    }
    return true; // everything else goes on to xterm
  });
  return { term, fit };
}
