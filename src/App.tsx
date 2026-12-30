import { useEffect, useMemo, useSyncExternalStore } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./App.css";
import { installKeys } from "./canvas/keys";
import MindMapCanvas from "./canvas/MindMapCanvas";
import { Session } from "./canvas/session";
import Ask from "./ui/Ask";
import Notice from "./ui/Notice";
import StartCard from "./ui/StartCard";
import { terminal } from "./terminal/controller";
import { inTerminal } from "./terminal/inTerminal";
import TerminalPanel from "./terminal/TerminalPanel";
import TerminalToggle from "./terminal/TerminalToggle";

const timeout = (ms: number) => new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms));

/** Cmd+J: from the map to the terminal (opening it if needed), and back. */
function switchFocus(session: Session) {
  if (!session.getView().path) return;
  const st = terminal.getState();
  if (!st.open) return terminal.setOpen(true); // opening focuses the terminal
  if (inTerminal(document.activeElement)) {
    (document.activeElement as HTMLElement).blur();
    document.querySelector<HTMLElement>(".excalidraw-container")?.focus();
  } else {
    terminal.focus();
  }
}

function App() {
  const session = useMemo(() => new Session(), []);
  const view = useSyncExternalStore(session.subscribe, session.getView);
  const term = useSyncExternalStore(terminal.subscribe, terminal.getState);

  useEffect(() => {
    terminal.bind({ flush: () => session.flush(), hasQuestion: session.hasQuestion });
  }, [session]);
  // The terminal follows the map's folder (Open, New map, Save as).
  useEffect(() => void terminal.onMapChanged(view.path), [view.path]);

  useEffect(() => {
    void session.start();
    const removeKeys = installKeys(session.getApi, session);
    const win = getCurrentWindow();
    const unlisten: Array<Promise<() => void>> = [
      win.onFocusChanged(({ payload: focused }) => (focused ? void session.onFocus() : session.onBlur())),
      // Saves first, then closes the window itself (a JavaScript close listener makes Tauri wait for us).
      win.onCloseRequested(async (ev) => {
        ev.preventDefault();
        const saved = await Promise.race([session.flush(), timeout(3000)]);
        if (!saved && session.hasUnsaved() && !(await session.confirmClose())) return;
        await win.destroy();
      }),
    ];
    // The first key press or click on the map after it loads switches autosave on (not one in the terminal).
    const markInput = (ev: Event) => {
      if (!inTerminal(ev.target)) session.markInput();
    };
    const onJ = (ev: KeyboardEvent) => {
      if (!ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey || ev.key.toLowerCase() !== "j") return;
      ev.preventDefault();
      ev.stopPropagation();
      switchFocus(session);
    };
    window.addEventListener("keydown", markInput, true);
    window.addEventListener("pointerdown", markInput, true);
    window.addEventListener("keydown", onJ, true);
    return () => {
      removeKeys();
      unlisten.forEach((p) => void p.then((f) => f()));
      window.removeEventListener("keydown", markInput, true);
      window.removeEventListener("pointerdown", markInput, true);
      window.removeEventListener("keydown", onJ, true);
    };
  }, [session]);

  return (
    <>
      <div className="ym-row">
        <div className="ym-map">
          {view.scene ? (
            <MindMapCanvas session={session} scene={view.scene} />
          ) : (
            <StartCard session={session} message={view.startMessage} />
          )}
          {view.path && <TerminalToggle />}
          {view.notice && <Notice session={session} notice={view.notice} />}
        </div>
        {term.open && view.path && <TerminalPanel session={session} />}
      </div>
      {view.question && <Ask session={session} question={view.question} />}
    </>
  );
}

export default App;
