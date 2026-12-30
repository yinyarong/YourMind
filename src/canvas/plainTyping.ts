// Keeps macOS from changing what is typed on the map. While macOS shows a suggestion under a word, it
// takes the next click or Escape for itself: the page never gets it, typing goes on and the word may change.

// Excalidraw's own class name (0.18.1). The test cannot see a rename: recheck by hand after an upgrade.
const EDITOR = "textarea.excalidraw-wysiwyg";
const PLAIN = { autocorrect: "off", autocapitalize: "off", writingsuggestions: "false" };

type MaybeField = { matches?(selector: string): boolean; setAttribute?(name: string, value: string): void };

/** Switches off correction, automatic capitals and suggestions if the node is Excalidraw's text editor. */
export function makePlain(node: MaybeField) {
  if (!node.matches?.(EDITOR)) return;
  for (const [name, value] of Object.entries(PLAIN)) node.setAttribute?.(name, value);
}

/** Does so for every text editor Excalidraw adds inside the host; returns the function that stops it. */
export function keepTypingPlain(host: Element): () => void {
  const observer = new MutationObserver((changes) => {
    for (const change of changes) change.addedNodes.forEach((node) => makePlain(node as Node & MaybeField));
  });
  observer.observe(host, { childList: true, subtree: true });
  return () => observer.disconnect();
}
