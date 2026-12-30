// Turns what readMap found in a file into Excalidraw's initialData: restored elements, new and
// renamed topics made, branch lines built BEFORE mounting (so the user's first undo step stays clean).
import { restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { GAP_X } from "../mindmap/layout";
import { buildTree } from "../mindmap/tree";
import type { ReadResult } from "../mapfile/mapText";
import { withRenamedBoxes } from "./renamedBoxes";
import { Draft, makeTopic, readRecords, relayout, syncLines } from "./elements";

export type LoadedScene = {
  elements: ExcalidrawElement[];
  appState: Record<string, unknown>;
  scrollToContent: boolean;
};

export type View = { scrollX: number; scrollY: number; zoom: { value: number } };

// Style a renamed topic keeps from its old box and label.
const BOX_STYLE = ["backgroundColor", "strokeColor", "strokeWidth", "strokeStyle", "fillStyle", "roughness", "opacity", "roundness", "link"];
const LABEL_STYLE = ["fontFamily", "fontSize", "strokeColor", "textAlign", "verticalAlign", "opacity"];

const pick = (from: Record<string, unknown> | undefined, keys: string[]) => {
  const out: Record<string, unknown> = {};
  if (from) for (const k of keys) if (k in from) out[k] = from[k];
  return out;
};

export function sceneFromRead(r: ReadResult, view?: View): LoadedScene {
  // Old boxes of renamed topics join the restore so arrows keep their bindings, then leave again (rebuilt below).
  const { forRestore, renamedIds } = withRenamedBoxes(r);
  const kept = (restoreElements(forRestore as never, null, { repairBindings: true }) as ExcalidrawElement[]).filter(
    (e) => !renamedIds.has(e.id),
  );
  const d = new Draft(kept);
  for (const t of r.toBuild) {
    const parent = t.parentId ? d.get(t.parentId) : undefined;
    const x = t.prevBox?.x ?? (parent ? parent.x + parent.width + GAP_X : 0);
    const y = t.prevBox?.y ?? parent?.y ?? 0;
    const made = makeTopic({ id: t.id, parentId: t.parentId, order: t.order }, x as number, y as number, t.text, t.id === r.mainId);
    if (t.prevBox) {
      const old = t.prevBox as unknown as { boundElements?: Array<{ type: string; id: string }> };
      const others = (old.boundElements ?? []).filter((b) => b.type !== "text");
      made[0] = { ...made[0], ...pick(t.prevBox, BOX_STYLE), boundElements: [...others, ...(made[0].boundElements ?? [])] } as ExcalidrawElement;
      if (t.pinned) made[0] = { ...made[0], customData: { ...(made[0].customData ?? {}), pinned: true } } as ExcalidrawElement;
      if (made[1]) made[1] = { ...made[1], ...pick(t.prevLabel, LABEL_STYLE) } as ExcalidrawElement;
    }
    d.add(...made);
    if (t.prevBox) {
      const o = t.prevBox as unknown as { x: number; y: number; width: number; height: number };
      d.setBase(t.id, { x: o.x, y: o.y, width: o.width, height: o.height }); // arrows follow from the old box
    }
  }
  const tree = buildTree(readRecords(d.list));
  if (r.structureChanged || r.toBuild.length > 0) relayout(d);
  else syncLines(d, tree);
  return {
    elements: d.list,
    appState: {
      viewBackgroundColor: r.background ?? "#ffffff",
      ...(view ? { scrollX: view.scrollX, scrollY: view.scrollY, zoom: view.zoom } : {}),
    },
    scrollToContent: !view,
  };
}
