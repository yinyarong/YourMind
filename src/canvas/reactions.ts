// Reactions to scene changes made by the user (drag, typing). Called from onChange.
// They only move boxes and branch lines (plain planners); they never write tree data or text.
// Writes use EVENTUALLY, so they join the user's own undo step.
import { CaptureUpdateAction, getSceneVersion } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { buildTree } from "../mindmap/tree";
import { Draft, readRecords, relayout, syncLines } from "./elements";
import type { Follow } from "./follow";

let escapeAt = -1000;
/** keys.ts calls this on every Escape key press. */
export function noteEscape() {
  escapeAt = performance.now();
}

export function createReactions(getApi: () => ExcalidrawImperativeAPI | null, follow: Follow) {
  let lastVersion = -1;
  let writing = false; // ignore the onChange caused by our own write
  let wasEditing = false;
  const heights = new Map<string, number>();
  const boxes = new Map<string, { x: number; y: number; width: number; height: number }>(); // each topic's box after our last write
  let editedBox: string | null = null; // the box whose text was being typed in

  return function onChange(elements: readonly ExcalidrawElement[], appState: AppState) {
    const api = getApi();
    if (!api || writing || appState.isLoading) return;
    const editing = appState.editingTextElement !== null;

    // R4: after Escape ends typing and nothing is selected, select the box again (A12).
    if (editing) {
      editedBox = (appState.editingTextElement as { containerId?: string | null }).containerId ?? null;
    } else if (editedBox !== null) {
      const box = elements.find((e) => e.id === editedBox);
      editedBox = null;
      if (box && !box.isDeleted && Object.keys(appState.selectedElementIds).length === 0 && performance.now() - escapeAt < 1000) {
        writing = true;
        try {
          api.updateScene({
            appState: { selectedElementIds: { [box.id]: true } },
            captureUpdate: CaptureUpdateAction.EVENTUALLY,
          });
        } finally {
          writing = false;
        }
      }
    }

    const version = getSceneVersion(elements);
    if (version === lastVersion) return;
    lastVersion = version;

    const draft = new Draft(elements);
    const records = readRecords(draft.list);
    const tree = buildTree(records);
    if (tree.mainId === null) return;

    for (const id of Object.keys(appState.selectedElementIds)) draft.keepArrows.add(id); // Excalidraw moves selected arrows itself
    follow.apply(draft, tree, appState); // R5: sub-topics follow a dragged topic
    // R2: while a topic's text is being edited (or just was), a changed height makes room.
    let grew = false;
    for (const r of records) {
      if (r.isDeleted) continue;
      if (heights.has(r.id) && heights.get(r.id) !== r.height) grew = true;
      heights.set(r.id, r.height);
      // A box that Excalidraw resized while typing: arrows follow from its previous box (M5 spike d).
      const now = draft.get(r.id);
      const was = boxes.get(r.id);
      if ((editing || wasEditing) && now && was && (was.width !== now.width || was.height !== now.height)) draft.setBase(r.id, was);
    }
    if ((editing || wasEditing) && grew) relayout(draft);
    else syncLines(draft, tree); // R1: lines follow boxes
    wasEditing = editing;
    for (const r of records) {
      const e = r.isDeleted ? undefined : draft.get(r.id);
      if (e) boxes.set(r.id, { x: e.x, y: e.y, width: e.width, height: e.height });
    }

    if (!draft.changed) return;
    writing = true;
    try {
      api.updateScene({ elements: draft.list, captureUpdate: CaptureUpdateAction.EVENTUALLY });
    } finally {
      writing = false;
    }
    lastVersion = getSceneVersion(draft.list);
  };
}
