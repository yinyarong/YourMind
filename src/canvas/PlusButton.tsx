// The small "+" at the right edge of the one selected topic. It never takes keyboard focus (A12).
import { sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import { addChild, type Api } from "./actions";
import { selectedTopicId } from "./keys";

export type PlusPlace = { id: string; left: number; top: number };

const SIZE = 22;

/** Where the "+" goes, or null when it must be hidden (typing, dragging, another tool, no topic). */
export function plusPlace(api: Api): PlusPlace | null {
  const s = api.getAppState();
  if (s.editingTextElement || s.selectedElementsAreBeingDragged || s.newElement || s.resizingElement) return null;
  if (s.activeTool.type !== "selection") return null;
  const id = selectedTopicId(api);
  const el = id ? api.getSceneElements().find((e) => e.id === id) : undefined;
  if (!id || !el) return null;
  const p = sceneCoordsToViewportCoords({ sceneX: el.x + el.width, sceneY: el.y + el.height / 2 }, s);
  return { id, left: p.x - s.offsetLeft + 8, top: p.y - s.offsetTop - SIZE / 2 };
}

export const samePlace = (a: PlusPlace | null, b: PlusPlace | null) =>
  a === b || (!!a && !!b && a.id === b.id && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5);

export default function PlusButton({ api, place }: { api: Api; place: PlusPlace }) {
  return (
    <button
      type="button"
      className="plus-button"
      tabIndex={-1}
      aria-label="Add sub-topic"
      style={{ left: place.left, top: place.top, width: SIZE, height: SIZE }}
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => addChild(api, place.id)}
    >
      +
    </button>
  );
}
