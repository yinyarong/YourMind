// The icon at the bottom right of the map that opens and closes the terminal panel.
import { useSyncExternalStore } from "react";
import "./terminal.css";
import { terminal } from "./controller";

export default function TerminalToggle() {
  const s = useSyncExternalStore(terminal.subscribe, terminal.getState);
  const hiddenButRunning = !s.open && s.phase === "running";
  return (
    <button
      type="button"
      className={"ym-term-toggle" + (s.open ? " active" : "")}
      aria-label="Terminal (Cmd+J)"
      title="Terminal (Cmd+J)"
      tabIndex={-1}
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => terminal.toggle()}
    >
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="1.5" y="2.5" width="15" height="13" rx="2.5" />
        <path d="M5 7l3 2.2L5 11.4M9.5 12h3.5" />
      </svg>
      {hiddenButRunning && <span className="ym-term-dot" />}
    </button>
  );
}
