// The terminal of the window: ONE controller at module level (so React's double mount in development never
// starts a second shell). It owns the xterm screen and the Rust session: start, restart, stop, tool start,
// map-folder changes, and the state the panel shows. Components only read the state and call its methods.
import { openUrl } from "@tauri-apps/plugin-opener";
import type { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import { Acker } from "./flow";
import { createScreen } from "./screen";
import * as api from "./terminalApi";
import { dirOf, errText, MESSAGES, outcomePatch } from "./messages";
import type { ToolId, ToolInfo } from "./terminalApi";

export { dirOf };

const ESC = String.fromCharCode(27);
const WIDTH_KEY = "ym-terminal-width";
const TOOL_KEY = "ym-terminal-tool";

export type Hooks = { flush: () => Promise<boolean>; hasQuestion: () => boolean };

export type TermState = {
  open: boolean;
  phase: "idle" | "starting" | "running" | "ended" | "error";
  sessionId: string | null;
  /** The folder the shell really runs in. */
  folder: string | null;
  /** The folder of the open map. */
  mapFolder: string | null;
  /** A program runs in front of the shell. */
  busy: boolean;
  message: string | null;
  confirm: { tool: ToolId; label: string; folder: string } | null;
  switchAsk: { folder: string } | null;
  tools: ToolInfo[] | null;
  lastTool: ToolId;
  /** The width asked for (the saved one or a drag); the panel clamps it to the window. */
  wanted: number | null;
};


class TerminalController {
  private state: TermState = {
    open: false,
    phase: "idle",
    sessionId: null,
    folder: null,
    mapFolder: null,
    busy: false,
    message: null,
    confirm: null,
    switchAsk: null,
    tools: null,
    lastTool: (localStorage.getItem(TOOL_KEY) as ToolId | null) ?? "claude",
    wanted: Number(localStorage.getItem(WIDTH_KEY)) || null,
  };
  private listeners = new Set<() => void>();
  private hooks: Hooks | null = null;
  private mapPath: string | null = null;
  private term: Terminal | null = null;
  private fit: FitAddon | null = null;
  private container: HTMLDivElement | null = null;
  private gen = 0;
  private sent = { cols: 0, rows: 0 };
  private ackDebt = 0;
  private acker: Acker | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  dragging = false;

  // ---- state store ----
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;
  private set(patch: Partial<TermState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((f) => f());
  }
  bind(hooks: Hooks) {
    this.hooks = hooks;
  }
  hasQuestion = () => this.hooks?.hasQuestion() ?? false;
  flush = () => this.hooks?.flush() ?? Promise.resolve(true);

  // ---- the screen ----
  private create() {
    const { term, fit } = createScreen(
      (d) => {
        const id = this.state.sessionId;
        if (id) api.terminalWrite(id, d).catch((e) => this.quietStale(e));
      },
      (e, uri) => this.openLink(e, uri),
    );
    this.term = term;
    this.fit = fit;
    this.container = document.createElement("div");
    this.container.style.cssText = "width:100%;height:100%";
  }

  /** Only a Cmd+click on an http or https address opens the browser. */
  private openLink(e: MouseEvent, uri: string) {
    if (!e.metaKey || !/^https?:\/\//i.test(uri)) return;
    openUrl(uri).catch((err) => this.set({ message: errText(err) }));
  }

  private quietStale(e: unknown) {
    if (e instanceof api.TerminalError && e.kind === "StaleSession") return; // the session was replaced
    this.set({ message: errText(e) });
  }

  /** Puts the screen into `host` (the panel's body). The screen and the shell survive a closed panel. */
  attach(host: HTMLElement) {
    if (!this.term) this.create();
    const container = this.container!;
    host.appendChild(container);
    if (!container.querySelector(".xterm")) this.term!.open(container);
    this.refit();
  }

  /** Fits to the panel and tells the shell, once per real change of size. */
  refit() {
    const { term, fit, container } = this;
    if (!term || !fit || !container || !container.isConnected || container.clientWidth === 0) return;
    fit.fit();
    const id = this.state.sessionId;
    if (id && (term.cols !== this.sent.cols || term.rows !== this.sent.rows)) {
      this.sent = { cols: term.cols, rows: term.rows };
      api.terminalResize(id, term.cols, term.rows).catch((e) => this.quietStale(e));
    }
  }

  focus() {
    this.term?.focus();
  }

  /** Pasted text (already cleaned) goes in with the bracketed-paste marks xterm adds. */
  paste(text: string) {
    this.term?.paste(text);
  }

  private note(text: string) {
    this.term?.writeln(`${ESC}[2mYourMind: ${text}${ESC}[0m`);
  }

  // ---- panel ----
  setOpen(open: boolean) {
    this.set({ open });
  }
  toggle() {
    this.set({ open: !this.state.open });
  }
  setWanted(width: number, save: boolean) {
    this.set({ wanted: width });
    if (save) localStorage.setItem(WIDTH_KEY, String(Math.round(width)));
  }
  dismissMessage = () => this.set({ message: null });

  /** The panel is on screen: starts the shell the first time. */
  opened() {
    if (this.state.phase === "idle") void this.start();
    window.setTimeout(() => this.focus(), 0);
  }

  // ---- the shell ----
  async start(note?: string) {
    const path = this.mapPath;
    const term = this.term;
    if (!path || !term) {
      this.set({ phase: "idle", message: path ? null : "Open or create a map first." });
      return;
    }
    const gen = ++this.gen;
    this.stopPolling();
    this.ackDebt = 0;
    this.acker = new Acker((n) => this.sendAck(n));
    this.sent = { cols: 0, rows: 0 };
    this.set({ phase: "starting", sessionId: null, message: null, confirm: null, switchAsk: null, busy: false, mapFolder: dirOf(path) });
    term.reset();
    if (note) this.note(note);
    this.fit?.fit();
    try {
      const info = await api.terminalStart(
        path,
        term.cols,
        term.rows,
        (bytes) => this.onOutput(gen, bytes),
        (code) => this.onExit(gen, code),
      );
      if (gen !== this.gen) {
        api.terminalStop(info.sessionId).catch((e) => this.quietStale(e));
        return;
      }
      this.sent = { cols: term.cols, rows: term.rows };
      this.set({ phase: "running", sessionId: info.sessionId, folder: info.folder });
      if (this.ackDebt > 0) this.sendAck(0);
      this.startPolling();
    } catch (e) {
      if (gen === this.gen) this.set({ phase: "error", sessionId: null, folder: null, message: errText(e) });
    }
  }

  private onOutput(gen: number, bytes: Uint8Array) {
    if (gen !== this.gen || !this.term) return;
    this.term.write(bytes, () => this.acker?.add(bytes.length));
  }

  private sendAck(n: number) {
    this.ackDebt += n;
    const id = this.state.sessionId;
    if (!id || this.ackDebt === 0) return; // bytes drawn before the session id is known are reported once it is
    const debt = this.ackDebt;
    this.ackDebt = 0;
    api.terminalAck(id, debt).catch((e) => this.quietStale(e));
  }

  private onExit(gen: number, code: number) {
    if (gen !== this.gen) return;
    this.stopPolling();
    this.set({ phase: "ended", sessionId: null, busy: false, confirm: null, switchAsk: null });
    this.note(`The terminal has ended (exit code ${code}).`);
  }

  restart() {
    void this.start();
  }

  private startPolling() {
    this.stopPolling();
    this.poll = setInterval(() => {
      const id = this.state.sessionId;
      if (!id) return;
      api
        .terminalStatus(id)
        .then((s) => {
          if (id === this.state.sessionId && (s.busy !== this.state.busy || s.folder !== this.state.folder)) this.set({ busy: s.busy, folder: s.folder });
        })
        .catch((e) => this.quietStale(e));
    }, 1500);
  }

  private stopPolling() {
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
  }

  // ---- the map's folder changes (Open, New map, Save as) ----
  async onMapChanged(path: string | null) {
    this.mapPath = path;
    const folder = dirOf(path);
    this.set({ mapFolder: folder });
    const { phase, folder: at, sessionId } = this.state;
    if (!path || !sessionId || phase !== "running" || folder === at) return;
    try {
      const s = await api.terminalStatus(sessionId);
      if (!s.busy) await this.start(`the terminal moved to ${folder}`);
      else this.set({ switchAsk: { folder: folder ?? "" } });
    } catch (e) {
      this.quietStale(e);
    }
  }
  chooseSwitch(stop: boolean) {
    if (stop) void this.start(`the terminal moved to ${this.state.mapFolder}`);
    else this.set({ switchAsk: null });
  }

  // ---- AI tools ----
  async loadTools() {
    try {
      this.set({ tools: await api.listAiTools() });
    } catch (e) {
      this.set({ message: errText(e) });
    }
  }

  async runTool(tool: ToolId, confirmed = false) {
    const { sessionId, phase } = this.state;
    const info = this.state.tools?.find((t) => t.id === tool);
    this.set({ message: null, confirm: null });
    if (!sessionId || phase !== "running" || !this.mapPath) return this.set({ message: MESSAGES.notRunning });
    if (this.hasQuestion()) return this.set({ message: MESSAGES.question });
    if (!(await this.flush())) return this.set({ message: MESSAGES.unsaved });
    try {
      const out = await api.terminalRunTool(sessionId, this.mapPath, tool, confirmed);
      localStorage.setItem(TOOL_KEY, tool);
      this.set({ lastTool: tool });
      this.set(outcomePatch(out, tool, info?.label ?? tool));
      if (out.status === "started") this.focus();
    } catch (e) {
      this.quietStale(e);
    }
  }
  cancelConfirm = () => this.set({ confirm: null });
}

export const terminal = new TerminalController();
