import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Excalidraw, newElementWith } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import "@excalidraw/excalidraw/index.css";
import AppMenu from "./AppMenu";
import PlusButton, { plusPlace, samePlace, type PlusPlace } from "./PlusButton";
import { createFollow } from "./follow";
import { keepTypingPlain } from "./plainTyping";
import { createReactions } from "./reactions";
import type { Session } from "./session";
import type { LoadedScene } from "./loadScene";
import { inTerminal } from "../terminal/inTerminal";

/** Copies of topics (paste, Cmd+D, Alt-drag) become plain drawings: no tree data, not locked (A4). */
function plainCopies(next: readonly ExcalidrawElement[], prev: readonly ExcalidrawElement[]) {
  const old = new Set(prev.map((e) => e.id));
  return next.map((e) =>
    !old.has(e.id) && e.customData && "ym" in e.customData
      ? newElementWith(e, { customData: {}, locked: false })
      : e,
  );
}

// Constant props, so a re-render of this component (the "+" moving) does not re-render Excalidraw.
const UI_OPTIONS = {
  tools: { image: false }, // pictures come in M6
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    export: false as const,
    saveAsImage: false,
    clearCanvas: false,
  },
};

type Props = { session: Session; scene: { key: number; data: LoadedScene } };

/** True when the clipboard holds a picture or a file (pictures are refused until M6). */
function hasPicture(ev: ClipboardEvent | null): boolean {
  const c = ev?.clipboardData;
  return !!c && (c.files.length > 0 || Array.from(c.items).some((i) => i.kind === "file"));
}

export default function MindMapCanvas({ session, scene }: Props) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const follow = useMemo(() => createFollow(), [scene.key]);
  const reactions = useMemo(() => createReactions(() => apiRef.current, follow), [scene.key, follow]);
  const host = useRef<HTMLDivElement | null>(null);
  const offPointer = useRef<(() => void) | null>(null);
  const [plus, setPlus] = useState<PlusPlace | null>(null);

  const refreshPlus = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    const next = plusPlace(api);
    setPlus((prev) => (samePlace(prev, next) ? prev : next));
  }, []);

  const onChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState) => {
      reactions(elements, appState);
      refreshPlus();
      session.noteChange(elements, appState.viewBackgroundColor);
    },
    [reactions, refreshPlus, session],
  );
  const onApi = useCallback(
    (api: ExcalidrawImperativeAPI | null) => {
      apiRef.current = api;
      offPointer.current?.();
      offPointer.current = api ? follow.attach(api) : null;
      session.attach(api);
    },
    [session, follow],
  );
  const onPaste = useCallback(
    (_data: unknown, ev: ClipboardEvent | null) => {
      if (!hasPicture(ev)) return true;
      session.notify("Pictures come in a later version");
      return false;
    },
    [session],
  );
  const menu = useMemo(() => <AppMenu session={session} />, [session]);

  // A reload remounts Excalidraw. It takes the keyboard focus only when the focus is not in the terminal,
  // and a terminal that had the focus keeps it (the next letters typed for the AI must not become map shortcuts).
  const kept = useMemo(() => (inTerminal(document.activeElement) ? (document.activeElement as HTMLElement) : null), [scene.key]);
  useEffect(() => {
    if (kept && kept.isConnected && document.activeElement !== kept) kept.focus();
  }, [scene.key, kept]);

  // Excalidraw's own "Images are disabled" box would open on a pasted picture: stop it first.
  useEffect(() => {
    const onPasteCapture = (ev: ClipboardEvent) => {
      if (inTerminal(ev.target) || !hasPicture(ev)) return;
      ev.preventDefault();
      ev.stopPropagation();
      session.notify("Pictures come in a later version");
    };
    window.addEventListener("paste", onPasteCapture, true);
    return () => window.removeEventListener("paste", onPasteCapture, true);
  }, [session]);

  useEffect(() => (host.current ? keepTypingPlain(host.current) : undefined), []);

  return (
    <div className="canvas-host" ref={host}>
      <Excalidraw
        autoFocus={!kept}
        handleKeyboardGlobally
        key={scene.key}
        initialData={scene.data as never}
        UIOptions={UI_OPTIONS}
        excalidrawAPI={onApi}
        onChange={onChange}
        onScrollChange={refreshPlus}
        onDuplicate={plainCopies}
        onPaste={onPaste}
      >
        {menu}
      </Excalidraw>
      {plus && apiRef.current && <PlusButton api={apiRef.current} place={plus} />}
    </div>
  );
}
