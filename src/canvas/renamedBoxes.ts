// A topic renamed outside is rebuilt after restoreElements runs. Excalidraw's repair would drop the
// arrows' bindings to the (then missing) box, so the old box takes part in the restore and is stripped after.
import type { MapEl } from "../mapfile/block";
import type { ReadResult } from "../mapfile/mapText";

/** Elements to hand to restoreElements: the kept ones plus the old box of each renamed topic. */
export function withRenamedBoxes(r: Pick<ReadResult, "elements" | "toBuild">): { forRestore: MapEl[]; renamedIds: Set<string> } {
  const have = new Set(r.elements.map((e) => e.id));
  const old = r.toBuild.flatMap((t) => (t.prevBox && !have.has(t.id) ? [t.prevBox] : []));
  return { forRestore: [...r.elements, ...old], renamedIds: new Set(old.map((e) => e.id)) };
}
