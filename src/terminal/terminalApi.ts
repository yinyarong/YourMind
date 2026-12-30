// One typed function per Rust terminal command. Components never call `invoke` directly.
import { Channel, invoke } from "@tauri-apps/api/core";

export type ToolId = "claude" | "agy" | "codex" | "gemini";
export type ToolInfo = { id: ToolId; label: string; installed: boolean; start: string };
export type RunOutcome =
  | { status: "started" }
  | { status: "needsConfirmation"; folder: string }
  | { status: "busy" }
  | { status: "notReady" }
  | { status: "notFound" }
  | { status: "backupFailed"; message: string };
export type StartInfo = { sessionId: string; folder: string; shell: string };
export type Status = { busy: boolean; folder: string };

/** An error from a terminal command, with a sentence the user can read. */
export class TerminalError extends Error {
  constructor(
    public kind: string,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    const o = e as { kind?: string; message?: string } | string;
    if (typeof o === "object" && o && typeof o.kind === "string") throw new TerminalError(o.kind, o.message ?? o.kind);
    throw new TerminalError("Io", String(e));
  }
}

/** Starts the shell in the folder of `mapPath`. Output arrives as raw bytes; `onExit` gets the exit code. */
export function terminalStart(
  mapPath: string,
  cols: number,
  rows: number,
  onOutput: (bytes: Uint8Array) => void,
  onExit: (code: number) => void,
): Promise<StartInfo> {
  const out = new Channel<ArrayBuffer>();
  out.onmessage = (buf) => onOutput(new Uint8Array(buf));
  const exit = new Channel<number>();
  exit.onmessage = onExit;
  return call<StartInfo>("terminal_start", { mapPath, cols, rows, onOutput: out, onExit: exit });
}

export const terminalWrite = (sessionId: string, data: string) => call<void>("terminal_write", { sessionId, data });
export const terminalResize = (sessionId: string, cols: number, rows: number) => call<void>("terminal_resize", { sessionId, cols, rows });
export const terminalAck = (sessionId: string, bytes: number) => call<void>("terminal_ack", { sessionId, bytes });
export const terminalStatus = (sessionId: string) => call<Status>("terminal_status", { sessionId });
export const terminalStop = (sessionId: string) => call<void>("terminal_stop", { sessionId });
export const listAiTools = () => call<ToolInfo[]>("list_ai_tools");
export const terminalRunTool = (sessionId: string, mapPath: string, tool: ToolId, confirmed: boolean) =>
  call<RunOutcome>("terminal_run_tool", { sessionId, mapPath, tool, confirmed });
