// The map session: open, New map, Save as, and the check when the window gets focus.
// The store, autosave and flushing are in sessionCore.ts; the decisions in src/mapfile/saveFlow.ts.
import * as files from "../lib/mapFiles";
import type { BlockData } from "../mapfile/block";
import { splitFile } from "../mapfile/block";
import { escapeTopic } from "../mapfile/escape";
import { readMap, removedTopicNames, serializeMap } from "../mapfile/mapText";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { QuestionKind } from "../mapfile/saveFlow";
import { BusyTracker, Watcher } from "./watch";
import { sceneFromRead } from "./loadScene";
import { SessionCore, asEls, errText } from "./sessionCore";
import * as words from "./sessionText";

export type { SessionView } from "./sessionCore";

export class Session extends SessionCore {
  // ---- outside changes: the 1 s check (watch.ts) decides when; this class decides what ----
  protected tracker = new BusyTracker();
  protected watcher = new Watcher({
    path: () => this.view.path,
    known: () => this.knownStat,
    goneReported: () => this.flow.phase === "paused" && this.flow.pause === "missing",
    busy: () => this.tracker.isBusy(this.api),
    blocked: () => this.view.question !== null || this.flow.phase === "saving" || this.flow.phase === "asking",
    stat: (path) => files.statMap(path),
    onMissing: () => this.dispatch({ type: "focus", missing: true, diskText: "", knownText: this.known, removesTopics: false }),
    onRead: (stat) => this.readOutside(stat),
  });

  /** Starts the 1 s check and the busy tracking; returns the function that stops them. */
  startWatching(): () => void {
    if (this.stopWatch) return this.stopWatch;
    const off = this.tracker.install();
    this.watcher.start();
    this.stopWatch = () => {
      off();
      this.watcher.stop();
      this.stopWatch = null;
    };
    return this.stopWatch;
  }
  protected stopWatch: (() => void) | null = null;
  /** One look at the file now (also what a window focus does). */
  checkNow = () => this.watcher.look();
  async onFocus() {
    await this.watcher.poke();
  }
  onBlur() {
    void this.flush();
  }

  /** Reads the changed file and lets the save flow decide: reload, conflict question or removal question. */
  protected async readOutside(look: files.FileStat) {
    const path = this.view.path;
    if (!path) return;
    try {
      const disk = await files.readMapText(path, "before-reload", true);
      this.pending = { text: disk.text, stat: disk.stat };
      if (disk.text === this.known) this.knownStat = disk.stat;
      const removed = removedTopicNames(disk.text, words.stemOf(path), this.scene());
      this.dispatch({ type: "focus", missing: false, diskText: disk.text, knownText: this.known, removesTopics: removed.length > 0 });
    } catch (e) {
      this.knownStat = look; // this version has been looked at: do not read it again every second
      if (e instanceof files.MapFileError && (e.kind === "NotText" || e.kind === "TooLarge")) this.dispatch({ type: "unreadable" });
      else this.notify(errText(e));
    }
  }

  /** Waits until the user is not typing, dragging or composing, then shows the question. */
  protected async askOutside(kind: QuestionKind) {
    while (this.tracker.isBusy(this.api)) await new Promise((r) => setTimeout(r, 200));
    const path = this.view.path ?? "";
    const q =
      kind === "conflict"
        ? words.conflictQuestion(this.name())
        : kind === "unreadable"
          ? words.unreadableQuestion(this.name())
          : words.removalQuestion(this.name(), removedTopicNames(this.pending?.text ?? "", words.stemOf(path), this.scene()));
    const value = await this.ask(q);
    this.dispatch({ type: "choice", mine: value === "mine" });
  }

  protected async keepMine(reason?: "not-text") {
    const path = this.view.path;
    if (!path) return;
    try {
      const text = this.serialize();
      const stat = await files.replaceMap(path, text, reason ?? "outside-before-keep-mine");
      this.known = text;
      this.knownStat = stat;
      this.dispatch({ type: "saved" });
    } catch (e) {
      this.notify(errText(e), true);
      this.dispatch({ type: "saveFailed" });
    }
  }

  protected async useTheirs() {
    const path = this.view.path;
    if (!path) return;
    try {
      await files.backupText(path, "unsaved-before-reload", this.serialize());
    } catch (e) {
      this.notify(errText(e));
      return this.dispatch({ type: "saveFailed" });
    }
    await this.applyDisk(null);
  }

  /** Shows the file's current version, keeping scroll and zoom. */
  protected async applyDisk(notice: string | null) {
    const path = this.view.path;
    if (!path) return;
    try {
      const disk = await files.readMapText(path, null, true);
      const s = this.api?.getAppState();
      const view = s ? { scrollX: s.scrollX, scrollY: s.scrollY, zoom: { value: s.zoom.value } } : undefined;
      // A file that lost its hidden block is repaired from the open map's own data (the newest copy).
      const own = splitFile(disk.text).status === "ok" ? null : splitFile(this.serialize()).data;
      const fallback = own ?? (await this.fallbackFor(path, disk.text));
      const result = readMap(disk.text, words.stemOf(path), { fallback });
      this.mount(path, disk, sceneFromRead(result, view));
      this.dispatch({ type: "reloaded" });
      if (result.status === "repaired") this.notify(words.REPAIRED, true);
      else if (notice) this.notify(notice, true);
    } catch (e) {
      this.notify(errText(e));
      this.dispatch({ type: "saveFailed" });
    }
  }

  protected async fallbackFor(path: string, text: string): Promise<BlockData | null> {
    if (splitFile(text).status === "ok") return null;
    const copy = await files.lastSavedCopy(path).catch(() => null);
    return copy ? splitFile(copy).data : null;
  }

  // ---- open, new, save as ----
  async start() {
    this.startWatching();
    try {
      const last = await files.lastMap();
      if (last) await this.openPath(last, true);
    } catch (e) {
      this.set({ startMessage: errText(e) });
    }
  }

  async openDialog() {
    if (!(await this.leaveCurrent())) return;
    try {
      const path = await files.pickMapToOpen();
      if (path) await this.openPath(path, false);
    } catch (e) {
      this.notify(errText(e));
    }
  }

  protected async openPath(path: string, startup: boolean): Promise<void> {
    const name = words.nameOf(path);
    try {
      const probe = await files.readMapText(path, null, false);
      const fallback = await this.fallbackFor(path, probe.text);
      const result = readMap(probe.text, words.stemOf(path), { fallback });
      if (result.status === "noBlock" && probe.text.trim() !== "") {
        if ((await this.ask(words.foreignQuestion(name))) !== "open") return;
        await files.backupText(path, "original", probe.text);
      }
      if (result.status === "repaired" || result.status === "rebuilt") {
        await files.backupText(path, "before-repair", probe.text);
      }
      const disk = await files.readMapText(path, null, true);
      if (disk.text !== probe.text) return this.openPath(path, startup); // changed in between: read again
      this.mount(path, disk, sceneFromRead(result));
      this.dispatch({ type: "opened" });
      if (result.status === "repaired") this.notify(words.REPAIRED, true);
      if (result.status === "rebuilt") this.notify(words.NO_COPY_AND_DAMAGED, true);
      if (disk.stat.size > 1_000_000) this.notify(words.BIG_FILE);
    } catch (e) {
      const m = e instanceof files.MapFileError ? words.problemOpening(name, e.kind, e.message) : errText(e);
      if (startup) this.set({ startMessage: m });
      else this.notify(m);
    }
  }

  async newMap() {
    if (!(await this.leaveCurrent())) return;
    try {
      const path = await files.pickMapToSave("New map.md");
      if (!path) return;
      const stem = words.stemOf(path);
      const scene = sceneFromRead(readMap("# " + escapeTopic(stem) + "\n\n", stem, {}));
      const text = serializeMap(asEls(scene.elements), (scene.appState.viewBackgroundColor as string) ?? "#ffffff");
      const stat = await files.replaceMap(path, text, "replaced");
      this.mount(path, { text, stat }, scene);
      this.dispatch({ type: "opened" });
    } catch (e) {
      this.notify(errText(e));
    }
  }

  async saveAs() {
    const path = this.view.path;
    if (!path || !this.api || this.view.question) return;
    await this.flush(); // best effort: Save as is also the way out when saving here fails
    if (this.flow.phase === "asking") return;
    try {
      const target = await files.pickMapToSave(words.nameOf(path), words.folderOf(path));
      if (!target) return;
      const text = this.serialize();
      const stat = await files.replaceMap(target, text, "replaced");
      this.known = text;
      this.knownStat = stat;
      this.set({ path: target });
      this.dispatch({ type: "opened" });
      void getCurrentWindow().setTitle(words.nameOf(target));
    } catch (e) {
      this.notify(errText(e));
    }
  }

  async saveNow() {
    if (!this.view.path) return;
    if (await this.flush()) this.notify("Saved");
  }
}
