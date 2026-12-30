// The tool button of the panel header: the last used tool as the main button, and a menu of the four tools.
import { useEffect, useState } from "react";
import { terminal, type TermState } from "./controller";
import type { ToolId } from "./terminalApi";

const NAMES: Record<ToolId, string> = { claude: "Claude Code", agy: "Antigravity", codex: "Codex", gemini: "Gemini CLI" };
const HOW: Record<ToolId, string> = {
  claude: "asks before edits",
  agy: "starts in its own mode",
  codex: "asks before edits",
  gemini: "asks before edits",
};
// Header buttons must not take the keyboard focus from the terminal.
const keep = (e: React.MouseEvent) => e.preventDefault();

export default function ToolMenu({ state, showBackups }: { state: TermState; showBackups: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (ev: PointerEvent) => {
      if (!(ev.target as Element | null)?.closest?.(".ym-toolmenu")) setOpen(false);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [open]);

  const running = state.phase === "running";
  const choose = (id: ToolId) => {
    setOpen(false);
    void terminal.runTool(id);
  };
  const toggle = () => {
    if (!open && !state.tools) void terminal.loadTools();
    setOpen(!open);
  };

  return (
    <div className="ym-toolmenu">
      <button type="button" tabIndex={-1} className="ym-term-btn primary" disabled={!running} onMouseDown={keep} onClick={() => choose(state.lastTool)}>
        {NAMES[state.lastTool]}
      </button>
      <button type="button" tabIndex={-1} className="ym-term-btn" aria-label="AI tools" onMouseDown={keep} onClick={toggle}>
        ▾
      </button>
      {open && (
        <div className="ym-toolmenu-list" role="menu">
          {!state.tools && <div className="ym-toolmenu-note">Checking…</div>}
          {state.tools?.map((t) => (
            <button
              key={t.id}
              type="button"
              tabIndex={-1}
              role="menuitem"
              className="ym-toolmenu-item"
              disabled={!t.installed || !running}
              onMouseDown={keep}
              onClick={() => choose(t.id)}
            >
              <span>{t.label}</span>
              <small>{t.installed ? HOW[t.id] : "not installed"}</small>
            </button>
          ))}
          <button
            type="button"
            tabIndex={-1}
            role="menuitem"
            className="ym-toolmenu-item"
            onMouseDown={keep}
            onClick={() => {
              setOpen(false);
              showBackups();
            }}
          >
            <span>Show backups of this map</span>
          </button>
        </div>
      )}
    </div>
  );
}
