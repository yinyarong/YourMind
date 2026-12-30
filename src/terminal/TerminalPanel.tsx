// The panel on the right of the window: a divider (its left edge), a header with the folder, the tool
// button, Restart and Close, short messages, and the terminal screen. It is a sibling of the map, never
// inside Excalidraw's box. Its root keeps keyboard, clipboard and wheel events from reaching the map.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import "./terminal.css";
import type { Session } from "../canvas/session";
import { terminal, dirOf } from "./controller";
import { DEFAULT_PANEL, panelWidth } from "./layout";
import TerminalView from "./TerminalView";
import ToolMenu from "./ToolMenu";

const keep = (e: React.MouseEvent) => e.preventDefault();
const base = (p: string | null) => (p ? (p.split("/").filter(Boolean).pop() ?? "/") : "");
const stop = (e: React.SyntheticEvent) => e.stopPropagation();

export default function TerminalPanel({ session }: { session: Session }) {
  const s = useSyncExternalStore(terminal.subscribe, terminal.getState);
  const [winW, setWinW] = useState(window.innerWidth);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const width = panelWidth(winW, s.wanted);
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => {
    const onResize = () => {
      setWinW(window.innerWidth);
      window.setTimeout(() => terminal.refit(), 150);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Safari's pinch and rotate gestures must not zoom the map behind the terminal.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const names = ["gesturestart", "gesturechange", "gestureend"];
    const halt = (ev: Event) => ev.stopPropagation();
    names.forEach((n) => el.addEventListener(n, halt));
    return () => names.forEach((n) => el.removeEventListener(n, halt));
  }, []);

  const down = (ev: React.PointerEvent) => {
    ev.preventDefault();
    (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
    drag.current = { x: ev.clientX, w: widthRef.current };
    terminal.dragging = true;
  };
  const move = (ev: React.PointerEvent) => {
    if (drag.current) terminal.setWanted(drag.current.w - (ev.clientX - drag.current.x), false);
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    terminal.dragging = false;
    terminal.setWanted(widthRef.current, true);
    window.setTimeout(() => {
      terminal.refit();
      terminal.focus(); // the divider must not keep the keyboard focus
    }, 50);
  };

  const at = s.folder ?? s.mapFolder;
  const elsewhere = !!s.folder && !!s.mapFolder && s.folder !== s.mapFolder;

  return (
    <>
      <div className="ym-divider" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onMouseDown={keep} />
      <div
        ref={root}
        className="ym-terminal"
        style={{ width: width || DEFAULT_PANEL }}
        data-ym-terminal
        onKeyDown={stop}
        onKeyUp={stop}
        onKeyPress={stop}
        onCopy={stop}
        onCut={stop}
        onPaste={stop}
        onWheel={stop}
      >
        <div className="ym-term-head">
          <span className="ym-term-folder" title={at ?? ""}>
            {base(at)}
          </span>
          {elsewhere && (
            <span className="ym-term-warn" title={`The terminal works in ${s.folder}, not in the map's folder ${dirOf(session.getView().path)}`}>
              ⚠ other folder
            </span>
          )}
          <span className="ym-term-spacer" />
          <ToolMenu state={s} showBackups={session.showBackups} />
          <button type="button" tabIndex={-1} className="ym-term-btn" onMouseDown={keep} onClick={() => terminal.restart()}>
            Restart
          </button>
          <button type="button" tabIndex={-1} className="ym-term-btn" aria-label="Close terminal" onMouseDown={keep} onClick={() => terminal.setOpen(false)}>
            ×
          </button>
        </div>
        {s.message && (
          <div className="ym-term-banner" role="status">
            <span>{s.message}</span>
            <button type="button" tabIndex={-1} className="ym-term-btn" aria-label="Dismiss" onMouseDown={keep} onClick={terminal.dismissMessage}>
              ×
            </button>
          </div>
        )}
        {s.confirm && (
          <div className="ym-term-banner" role="alert">
            <span>
              The AI tool will be able to see every file in {s.confirm.folder}, not only this map. Safer: put the map in its own folder.
            </span>
            <button type="button" tabIndex={-1} className="ym-term-btn primary" onMouseDown={keep} onClick={terminal.cancelConfirm}>
              Cancel
            </button>
            <button type="button" tabIndex={-1} className="ym-term-btn" onMouseDown={keep} onClick={() => void terminal.runTool(s.confirm!.tool, true)}>
              Start anyway
            </button>
          </div>
        )}
        {s.switchAsk && (
          <div className="ym-term-banner" role="alert">
            <span>The map is now in {s.switchAsk.folder}, but a program is still running in the terminal.</span>
            <button type="button" tabIndex={-1} className="ym-term-btn primary" onMouseDown={keep} onClick={() => terminal.chooseSwitch(true)}>
              Stop it and switch
            </button>
            <button type="button" tabIndex={-1} className="ym-term-btn" onMouseDown={keep} onClick={() => terminal.chooseSwitch(false)}>
              Keep it running
            </button>
          </div>
        )}
        {s.phase === "ended" && (
          <div className="ym-term-banner" role="status">
            <span>The terminal has ended.</span>
            <button type="button" tabIndex={-1} className="ym-term-btn primary" onMouseDown={keep} onClick={() => terminal.restart()}>
              Start again
            </button>
          </div>
        )}
        <TerminalView />
      </div>
    </>
  );
}
