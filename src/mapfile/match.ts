// Matching the topics of an outline to the topics a map already has (so ids, positions and
// arrows survive an outside edit). Plain code, no browser.
import { normText } from "./escape";

export type PrevTopic = { id: string; path: number[]; text: string };
export type OutlineTopic = { path: number[]; text: string };

export type Matching = {
  /** For each outline index: the id it keeps, or null for a new topic. */
  ids: Array<string | null>;
  added: number[];
  removed: string[];
};

const key = (p: number[]) => p.join("/");

/**
 * Rules: the main topic (empty path) always matches. Then: same place and same text; then same
 * text when it is unique among what is left on both sides; then same place with other text.
 */
export function matchNodes(previous: PrevTopic[], outline: OutlineTopic[]): Matching {
  const ids: Array<string | null> = outline.map(() => null);
  const usedPrev = new Set<string>();
  const take = (i: number, p: PrevTopic) => {
    ids[i] = p.id;
    usedPrev.add(p.id);
  };

  const prevMain = previous.find((p) => p.path.length === 0);
  const outMain = outline.findIndex((o) => o.path.length === 0);
  if (prevMain && outMain >= 0) take(outMain, prevMain);

  const freePrev = () => previous.filter((p) => !usedPrev.has(p.id));
  const freeOut = () => outline.map((_o, i) => i).filter((i) => ids[i] === null);

  // 1. same place and same text
  const atPlace = new Map<string, PrevTopic>();
  for (const p of freePrev()) atPlace.set(key(p.path), p);
  for (const i of freeOut()) {
    const p = atPlace.get(key(outline[i].path));
    if (p && !usedPrev.has(p.id) && normText(p.text) === normText(outline[i].text)) take(i, p);
  }
  // 2. same text, unique on both sides
  const prevByText = new Map<string, PrevTopic[]>();
  for (const p of freePrev()) prevByText.set(normText(p.text), [...(prevByText.get(normText(p.text)) ?? []), p]);
  const outByText = new Map<string, number[]>();
  for (const i of freeOut()) outByText.set(normText(outline[i].text), [...(outByText.get(normText(outline[i].text)) ?? []), i]);
  for (const [t, is] of outByText) {
    const ps = prevByText.get(t);
    if (is.length === 1 && ps && ps.length === 1) take(is[0], ps[0]);
  }
  // 3. same place, other text
  const atPlace3 = new Map<string, PrevTopic>();
  for (const p of freePrev()) atPlace3.set(key(p.path), p);
  for (const i of freeOut()) {
    const p = atPlace3.get(key(outline[i].path));
    if (p && !usedPrev.has(p.id)) take(i, p);
  }

  return {
    ids,
    added: ids.map((id, i) => (id === null ? i : -1)).filter((i) => i >= 0),
    removed: previous.filter((p) => !usedPrev.has(p.id)).map((p) => p.id),
  };
}
