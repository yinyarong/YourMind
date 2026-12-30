// The words of the terminal panel, and what each answer of "start a tool" does to the panel's state.
import type { TermState } from "./controller";
import * as api from "./terminalApi";
import type { RunOutcome, ToolId } from "./terminalApi";

export const errText = (e: unknown) => (e instanceof api.TerminalError ? e.message : String(e));
export const dirOf = (path: string | null) => (path ? path.slice(0, Math.max(0, path.lastIndexOf("/"))) || "/" : null);

export const MESSAGES = {
  busy: "Something is still running in the terminal. Quit it first (in Claude Code type /exit), or click Restart.",
  notReady: "The terminal is not ready yet. Type the tool's name yourself or click Restart.",
  notRunning: "The terminal is not running. Click Restart.",
  question: "Answer the question on the map first.",
  unsaved: "The map could not be saved; see the note on the map.",
  backup: "YourMind could not make a backup of the map, so nothing was started.",
  agy: "Antigravity starts in its own mode (it asks before it edits on this Mac). Shift+Tab switches modes inside it.",
};


/** What the panel shows after Rust answered a tool start. */
export function outcomePatch(out: RunOutcome, tool: ToolId, label: string): Partial<TermState> {
  switch (out.status) {
    case "started":
      return { message: tool === "agy" ? MESSAGES.agy : null };
    case "needsConfirmation":
      return { confirm: { tool, label, folder: out.folder } };
    case "busy":
      return { message: MESSAGES.busy };
    case "notReady":
      return { message: MESSAGES.notReady };
    case "notFound":
      return { message: `${label} is not installed on this Mac.` };
    case "backupFailed":
      return { message: `${MESSAGES.backup} (${out.message})` };
  }
}
