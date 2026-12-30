// Keyboard handling for topics: one capture-phase listener on window.
import type { AppState } from "@excalidraw/excalidraw/types";
import type { ExcalidrawTextElement } from "@excalidraw/excalidraw/element/types";
import { addChild, addSibling, deleteTopics, startEditing, type Api } from "./actions";
import { buildTree } from "../mindmap/tree";
import { isTopic, readRecords } from "./elements";
import { endNudge, nudgeTopics } from "./follow";
import { isBlockedShortcut, isClearCanvasShortcut } from "./blockedKeys";
import { noteEscape } from "./reactions";
import type { Session } from "./session";
import { inTerminal } from "../terminal/inTerminal";

/** Ids of the selected elements, when every one of them is a topic (and there is at least one). */
export function selectedTopicIds(api: Api): string[] {
  const ids = Object.keys(api.getAppState().selectedElementIds);
  if (ids.length === 0) return [];
  const byId = new Map(api.getSceneElements().map((e) => [e.id, e]));
  return ids.every((id) => {
    const el = byId.get(id);
    return el !== undefined && isTopic(el);
  })
    ? ids
    : [];
}

/** The one selected topic's id, or null. */
export function selectedTopicId(api: Api): string | null {
  const ids = selectedTopicIds(api);
  return ids.length === 1 ? ids[0] : null;
}

/** The topic whose text is being typed in, or null (free text and text in drawn shapes: null). */
function editingTopicId(api: Api): string | null {
  const t = api.getAppState().editingTextElement as ExcalidrawTextElement | null;
  if (!t?.containerId) return null;
  const box = api.getSceneElements().find((e) => e.id === t.containerId);
  return box && isTopic(box) ? box.id : null;
}

const flagged = (ev: Event) => (ev as unknown as { ymSynthetic?: boolean }).ymSynthetic === true;

/** True when the key must go to someone else (Chinese input, dialogs, text fields, drags). */
function passThrough(ev: KeyboardEvent, s: AppState): boolean {
  if (flagged(ev)) return true;
  if (ev.isComposing || ev.keyCode === 229) return true;
  if (s.openDialog || s.openMenu || s.openPopup) return true;
  if (s.selectedElementsAreBeingDragged) return true;
  const t = ev.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
}

/** Ends typing the way Excalidraw's own Escape does (it saves the text and selects the box again). */
function endTyping(editor: EventTarget | null) {
  const ev = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true });
  (ev as unknown as { ymSynthetic: boolean }).ymSynthetic = true;
  editor?.dispatchEvent(ev);
}

function act(ev: KeyboardEvent) {
  ev.preventDefault();
  ev.stopPropagation();
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const dialogOpen = () => document.querySelector("[data-ym-dialog]") !== null;

/**
 * File keys: Cmd+N new map, Cmd+O open, Cmd+S save now, Shift+Cmd+S save as. They go to the
 * session before Excalidraw sees them (this also keeps its eyedropper off Shift+Cmd+S).
 */
function fileKey(ev: KeyboardEvent, session: Session, typing: boolean): boolean {
  if (!ev.metaKey || ev.ctrlKey || ev.altKey) return false;
  const k = ev.key.toLowerCase();
  if (k === "s") {
    act(ev);
    if (ev.shiftKey) void session.saveAs();
    else void session.saveNow();
    return true;
  }
  if (ev.shiftKey || (k !== "n" && k !== "o")) return false;
  act(ev);
  if (!typing) void (k === "n" ? session.newMap() : session.openDialog());
  return true;
}

/** Installs the listener; returns the function that removes it. */
export function installKeys(getApi: () => Api | null, session: Session): () => void {
  const onKeyDown = (ev: KeyboardEvent) => {
    if (inTerminal(ev.target)) {
      // A key typed for the terminal never becomes a map shortcut. While a question is open it waits;
      // otherwise only the file keys (Cmd+N, Cmd+O, Cmd+S, Shift+Cmd+S) work from here.
      if (dialogOpen()) act(ev);
      else fileKey(ev, session, false);
      return;
    }
    if (ev.key === "Escape") noteEscape();
    // While a question is open, no key reaches Excalidraw or the topic keys (Enter still presses the focused button).
    if (dialogOpen()) {
      ev.stopPropagation();
      // A topic editor may still hold the focus: keep typed letters out of it.
      if (!(ev.target as Element | null)?.closest?.("[data-ym-dialog]")) ev.preventDefault();
      return;
    }
    if (isBlockedShortcut(ev)) {
      act(ev);
      return;
    }
    if (isClearCanvasShortcut(ev)) {
      const t = ev.target as HTMLElement | null;
      if (!(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable))) {
        act(ev);
        return;
      }
    }
    if (flagged(ev) || ev.isComposing || ev.keyCode === 229) return;
    const api = getApi();
    if (fileKey(ev, session, !!api?.getAppState().editingTextElement)) return;
    if (!api) return;
    const s = api.getAppState();
    if (s.openDialog || s.openMenu || s.openPopup || s.selectedElementsAreBeingDragged) return;
    const plain = !ev.metaKey && !ev.ctrlKey && !ev.altKey;

    // While typing in a topic (D1): Enter ends typing, Tab ends typing and adds a sub-topic.
    const typing = editingTopicId(api);
    if (typing && plain) {
      if (ev.key === "Enter" && !ev.shiftKey) {
        act(ev);
        endTyping(ev.target);
      } else if (ev.key === "Tab") {
        act(ev);
        endTyping(ev.target);
        if (!ev.shiftKey) requestAnimationFrame(() => addChild(api, typing));
      }
      return;
    }
    if (passThrough(ev, s) || s.editingTextElement) return;

    if (ev.key in ARROWS && plain) {
      // Arrow keys nudge selected topics here (Excalidraw's own nudge cannot be undone). Drawings: Excalidraw's.
      const ids = selectedTopicIds(api);
      if (ids.length === 0) return;
      act(ev);
      const [dx, dy] = ARROWS[ev.key];
      const step = ev.shiftKey ? 5 : 1;
      nudgeTopics(api, ids, dx * step, dy * step);
    } else if (ev.key === "Tab" && plain) {
      // Tab never moves keyboard focus off the canvas (A12).
      ev.preventDefault();
      if (ev.shiftKey) return;
      const id = selectedTopicId(api);
      if (id) {
        ev.stopPropagation();
        addChild(api, id);
      }
    } else if (ev.key === "Enter" && plain && !ev.shiftKey) {
      const id = selectedTopicId(api);
      if (id) {
        act(ev);
        addSibling(api, id);
      }
    } else if (ev.key === "F2" && plain) {
      const id = selectedTopicId(api);
      if (id) {
        act(ev);
        startEditing(api, id);
      }
    } else if ((ev.key === "Delete" || ev.key === "Backspace") && plain) {
      const ids = selectedTopicIds(api);
      if (ids.length === 0) return;
      act(ev);
      const mainId = buildTree(readRecords(api.getSceneElementsIncludingDeleted())).mainId;
      if (ids.every((id) => id === mainId)) {
        api.setToast({ message: "The main topic can't be deleted", duration: 2500 });
      } else {
        deleteTopics(api, ids);
      }
    }
  };
  // The nudges of one key press (or one held key) end at the key release, or when the window loses focus.
  const onKeyUp = (ev: KeyboardEvent) => {
    const api = getApi();
    if (api && ev.key in ARROWS) endNudge(api);
  };
  const onBlur = () => {
    const api = getApi();
    if (api) endNudge(api);
  };
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("blur", onBlur);
  return () => {
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("blur", onBlur);
  };
}
