// The map session: which file is open, autosave, the check when the window gets focus, and
// New map / Open / Save as. The decisions live in src/mapfile/saveFlow.ts (plain, tested).
import { getSceneVersion } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { getCurrentWindow } from "@tauri-apps/api/window";
import * as files from "../lib/mapFiles";
import type { MapEl } from "../mapfile/block";
import { serializeMap } from "../mapfile/mapText";
import { initialFlow, saveDelay, step, type FlowAction, type FlowEvent, type FlowState, type QuestionKind } from "../mapfile/saveFlow";
import type { LoadedScene } from "./loadScene";
import * as words from "./sessionText";
import type { Notice, Question } from "./sessionText";

export type SessionView = {
  path: string | null;
  scene: { key: number; data: LoadedScene } | null;
  notice: Notice | null;
  question: Question | null;
  startMessage: string | null;
};

type Disk = { text: string; stat: files.FileStat };
export const asEls = (els: readonly ExcalidrawElement[]) => els as unknown as MapEl[];
export const errText = (e: unknown) => (e instanceof files.MapFileError ? e.message : String(e));

export abstract class SessionCore {
  protected view: SessionView = { path: null, scene: null, notice: null, question: null, startMessage: null };
  protected listeners = new Set<() => void>();
  protected flow: FlowState = initialFlow;
  protected api: ExcalidrawImperativeAPI | null = null;
  protected known = ""; // the text last read from or written to the file
  protected knownStat: files.FileStat | null = null;
  protected pending: Disk | null = null; // what the disk held when a question was raised
  protected armed = false; // set by the first key press or click after a load
  protected lastVersion = -1;
  protected lastBg = "";
  protected timer: ReturnType<typeof setTimeout> | null = null;
  protected firstUnsavedAt = 0;
  protected lastChangeAt = 0;
  protected inflight: Promise<void> | null = null;
  protected counter = 0;
  protected resolver: ((v: string) => void) | null = null;
  protected warnedCopy = false;

  // ---- view store ----
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getView = () => this.view;
  protected set(patch: Partial<SessionView>) {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((f) => f());
  }
  notify(text: string, backups = false) {
    this.set({ notice: { id: ++this.counter, text, backups } });
  }
  dismissNotice = () => this.set({ notice: null });
  hasQuestion = () => this.view.question !== null;
  hasUnsaved = () => this.flow.unsaved || this.flow.phase === "dirty";
  showBackups = () => {
    if (this.view.path) files.showBackups(this.view.path).catch((e) => this.notify(errText(e)));
  };

  protected ask(q: Omit<Question, "id">): Promise<string> {
    return new Promise((resolve) => {
      this.resolver = resolve;
      this.set({ question: { ...q, id: ++this.counter } });
    });
  }
  answer = (value: string) => {
    const r = this.resolver;
    this.resolver = null;
    this.set({ question: null });
    r?.(value);
  };

  protected abstract applyDisk(notice: string | null): Promise<void>;
  protected abstract askOutside(kind: QuestionKind): Promise<void>;
  protected abstract keepMine(reason?: "not-text"): Promise<void>;
  protected abstract useTheirs(): Promise<void>;

  // ---- the canvas tells us ----
  attach(api: ExcalidrawImperativeAPI | null) {
    this.api = api;
  }
  getApi = () => this.api;
  markInput = () => {
    this.armed = true;
  };
  /** Called from Excalidraw's onChange. Changes count only after the first user input. */
  noteChange(elements: readonly ExcalidrawElement[], bg: string) {
    if (!this.view.path) return;
    const v = getSceneVersion(elements);
    if (!this.armed) {
      this.lastVersion = v;
      this.lastBg = bg;
      return;
    }
    if (v === this.lastVersion && bg === this.lastBg) return;
    this.lastVersion = v;
    this.lastBg = bg;
    this.lastChangeAt = Date.now();
    if (this.flow.phase === "clean" || this.flow.phase === "paused") this.firstUnsavedAt = this.lastChangeAt;
    this.dispatch({ type: "changed" });
    this.schedule();
  }

  /** True when the scene differs from the one Excalidraw last reported (a change not yet reported to noteChange). */
  protected sceneChanged(): boolean {
    const api = this.api;
    if (!api || this.lastVersion === -1) return false;
    return (
      getSceneVersion(api.getSceneElementsIncludingDeleted()) !== this.lastVersion ||
      api.getAppState().viewBackgroundColor !== this.lastBg
    );
  }

  protected schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.dispatch({ type: "saveRequested" }), saveDelay(Date.now(), this.firstUnsavedAt, this.lastChangeAt));
  }

  protected dispatch(e: FlowEvent) {
    const r = step(this.flow, e);
    this.flow = r.state;
    r.actions.forEach((a) => this.run(a));
  }

  protected run(a: FlowAction) {
    switch (a.type) {
      case "save":
        this.inflight = this.doSave().finally(() => (this.inflight = null));
        break;
      case "saveSoon":
        this.firstUnsavedAt = Date.now();
        this.lastChangeAt = this.firstUnsavedAt;
        this.schedule();
        break;
      case "reload":
        void this.applyDisk(words.UPDATED);
        break;
      case "ask":
        void this.askOutside(a.kind);
        break;
      case "keepMine":
        void this.keepMine(a.reason);
        break;
      case "useTheirs":
        void this.useTheirs();
        break;
      case "notice":
        this.notify(a.text);
        break;
    }
  }

  protected serialize(): string {
    const api = this.api;
    if (!api) return this.known;
    return serializeMap(asEls(api.getSceneElementsIncludingDeleted()), api.getAppState().viewBackgroundColor);
  }

  protected async doSave() {
    const path = this.view.path;
    if (!path || !this.api) return this.dispatch({ type: "nothingToSave" });
    const text = this.serialize();
    if (text === this.known) return this.dispatch({ type: "nothingToSave" });
    try {
      const out = await files.saveMap(path, text);
      if (out.status === "saved") {
        this.known = text;
        this.knownStat = out.stat;
        if (!out.lastSavedOk && !this.warnedCopy) {
          this.warnedCopy = true;
          this.notify("YourMind could not keep its own copy of this map for repairs.");
        }
        this.dispatch({ type: "saved" });
      } else if (out.status === "changed") {
        this.pending = { text: out.text, stat: out.stat };
        this.dispatch({ type: "refused" });
      } else {
        this.dispatch({ type: "fileMissing" });
      }
    } catch (e) {
      // A file that is no longer text is not "can't save here": it gets its own question.
      const notText = e instanceof files.MapFileError && (e.kind === "NotText" || e.kind === "TooLarge");
      this.dispatch({ type: notText ? "unreadable" : "saveFailed" });
    }
  }

  /** Saves what is unsaved now. True when nothing is left unsaved. */
  async flush(): Promise<boolean> {
    if (!this.view.path) return true;
    if (this.timer) clearTimeout(this.timer);
    // A change made a moment ago may not have reached noteChange yet (Excalidraw reports it a frame later).
    // Compare the scene's version, not its text: a map opened from a foreign or repaired file serializes
    // differently from the file even when nobody has touched it, and opening must never write.
    if (this.armed && this.flow.phase === "clean" && this.api && this.sceneChanged()) {
      this.dispatch({ type: "changed" });
    }
    for (let i = 0; i < 4; i++) {
      if (this.flow.phase === "dirty") this.dispatch({ type: "saveRequested" });
      if (this.inflight) await this.inflight;
      else break;
    }
    return this.flow.phase === "clean" || this.flow.phase === "noMap";
  }

  /** Before leaving the open map: saves; when that fails, asks. True when it is fine to go on. */
  protected async leaveCurrent(): Promise<boolean> {
    if (this.view.question) return false;
    if (await this.flush()) return true;
    if (this.flow.phase === "asking") return false;
    return (await this.ask(words.leaveQuestion())) === "leave";
  }

  async confirmClose(): Promise<boolean> {
    return (await this.ask(words.leaveQuestion())) === "leave";
  }

  protected scene = () => (this.api ? asEls(this.api.getSceneElementsIncludingDeleted()) : []);
  protected name = () => words.nameOf(this.view.path ?? "");

  protected mount(path: string, disk: Disk, data: LoadedScene) {
    this.known = disk.text;
    this.knownStat = disk.stat;
    this.armed = false;
    this.lastVersion = -1;
    this.lastBg = "";
    this.api = null;
    this.set({ path, scene: { key: ++this.counter, data }, startMessage: null });
    void getCurrentWindow().setTitle(words.nameOf(path));
  }
}
