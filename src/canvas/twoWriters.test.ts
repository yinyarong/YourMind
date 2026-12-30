// Two writers on one map file: the user (the window) and another program (a "tool"). The real Session,
// saveFlow and watchFlow run against a fake disk that behaves like the Rust side.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapEl } from "../mapfile/block";
import { splitFile } from "../mapfile/block";
import { rng, sceneOf, topicEls, drawings } from "../mapfile/fixtures";
import { serializeMap } from "../mapfile/mapText";

type F = { text: string | null; mtime: number; inode: number }; // text null = not text (binary)
let file: F | null = null;
let last: string | null = null; // what YourMind last read or wrote (Rust's `last`)
let clock = 1;
let inodes = 1;
let reads = 0;
let nextPick = "";
let backups: Array<{ reason: string; text: string }> = [];
let violations: string[] = [];
let sessionRef: { hasQuestion: () => boolean } | null = null;

const stat = () => ({ exists: !!file, size: (file?.text ?? "xxxxxxx").length, mtimeNs: String(file?.mtime ?? 0), inode: file?.inode ?? 0 });

vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTitle: async () => {} }) }));
vi.mock("@excalidraw/excalidraw", () => ({
  getSceneVersion: (els: readonly { version: number }[]) => els.reduce((n, e) => n + e.version, els.length),
}));
vi.mock("./loadScene", async () => {
  const fx = await import("../mapfile/fixtures");
  return {
    sceneFromRead: (r: { elements: MapEl[]; toBuild: Array<{ id: string; parentId: string | null; order: number; text: string }>; background: string | null }) => ({
      elements: [
        ...r.elements,
        ...r.toBuild.flatMap((t, i) => fx.topicEls({ id: t.id, parent: t.parentId, text: t.text }, t.order, 300, 2000 + i * 50)),
      ],
      appState: { viewBackgroundColor: r.background ?? "#ffffff" },
      scrollToContent: true,
    }),
  };
});
vi.mock("../lib/mapFiles", () => {
  class MapFileError extends Error {
    constructor(public kind: string, m: string) {
      super(m);
    }
  }  const write = (text: string) => void (file = { text, mtime: ++clock, inode: file?.inode ?? ++inodes });
  return {
    MapFileError,
    lastMap: async () => null,
    lastSavedCopy: async () => null,
    pickMapToOpen: async () => nextPick,
    statMap: async () => stat(),
    readMapText: async (_p: string, backupAs: string | null) => {
      reads++;
      if (!file) throw new MapFileError("NotFound", "gone");
      if (file.text === null) throw new MapFileError("NotText", "not text");
      if (backupAs && last !== null && last !== file.text) backups.push({ reason: backupAs, text: last });
      last = file.text;
      return { text: file.text, stat: stat() };
    },
    saveMap: async (_p: string, text: string) => {
      if (sessionRef?.hasQuestion()) violations.push("saved while a question is open");
      if (!file) return { status: "missing" };
      if (file.text === null) throw new MapFileError("NotText", "not text");
      if (file.text !== last) return { status: "changed", text: file.text, stat: stat() };
      write(text);
      last = text;
      return { status: "saved", stat: stat(), lastSavedOk: true };
    },
    replaceMap: async (_p: string, text: string, reason: string) => {
      if (file) backups.push({ reason, text: file.text ?? "<not text>" });
      write(text);
      last = text;
      return stat();
    },
    backupText: async (_p: string, reason: string, text: string) => void backups.push({ reason, text }),
  };
});

import { Session } from "./session";

const BG = "#ffffff";
const PATH = "/m/map.md";
const MAIN = [{ id: "m", parent: null, text: "Main" }, { id: "a", parent: "m", text: "Apple" }, { id: "b", parent: "m", text: "Banana" }];
const start = () => serializeMap(sceneOf(MAIN), BG);

/** A window with a Session, a fake canvas that follows reloads, and a "typing" switch. */
async function openWindow(initial: string, extra: MapEl[] = []) {
  file = { text: initial, mtime: ++clock, inode: ++inodes };
  last = null;
  nextPick = PATH;
  const s = new Session();
  sessionRef = s;
  const w = {
    s,
    els: [] as MapEl[],
    key: -1,
    typing: false,
    n: 0,
    sync() {
      const sc = s.getView().scene;
      if (!sc || sc.key === w.key) return;
      w.key = sc.key;
      w.els = sc.data.elements as MapEl[];
      s.attach({
        getSceneElementsIncludingDeleted: () => w.els,
        getAppState: () => ({ viewBackgroundColor: BG, scrollX: 0, scrollY: 0, zoom: { value: 1 }, editingTextElement: w.typing ? {} : null }),
      } as never);
      s.noteChange(w.els as never, BG); // Excalidraw's first report
    },
    add(text: string) {
      const kids = w.els.filter((e) => (e.customData as { parentId?: string } | undefined)?.parentId === "m").length;
      w.els.push(...topicEls({ id: `u${++w.n}`, parent: "m", text }, kids, 300, 100 * w.n));
      s.markInput();
      s.noteChange(w.els as never, BG);
    },
    saved: () => serializeMap(w.els, BG),
  };
  await s.openDialog();
  w.sync();
  w.els.push(...extra);
  s.markInput();
  return w;
}
type Win = Awaited<ReturnType<typeof openWindow>>;

const tick = (ms = 50) => vi.advanceTimersByTimeAsync(ms);
/** Two looks 400 ms apart: enough for a settled change to be read. */
async function looks(w: Win, n = 2) {
  for (let i = 0; i < n; i++) {
    await tick(400);
    await w.s.checkNow();
    await tick(10);
    w.sync();
  }
}
const outside = (text: string, newInode = false) =>
  void (file = { text, mtime: ++clock, inode: newInode ? ++inodes : (file?.inode ?? ++inodes) });
const binary = () => void (file = { text: null, mtime: ++clock, inode: file!.inode }); // the file turns into bytes that are not text
const diskText = () => file?.text ?? "";
const question = (w: Win) => w.s.getView().question;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_700_000_000_000);
  [file, last, reads, backups, violations] = [null, null, 0, [], []];
});
afterEach(() => vi.useRealTimers());

describe("W07: two writers in random order", () => {
  for (const seed of [7, 1234, 99991]) {
    it(`W07: seed ${seed}, 300 rounds: nothing either side wrote is lost`, async () => {
      const rand = rng(seed);
      const w = await openWindow(start());
      const tokens = new Set<string>();
      let toolView = diskText();
      let n = 0;
      const check = (where: string) => {
        for (const t of tokens) {
          const ok = diskText().includes(t) || w.saved().includes(t) || backups.some((b) => b.text.includes(t));
          expect(ok, `${t} lost after ${where}`).toBe(true);
        }
        expect(violations).toEqual([]);
      };
      for (let round = 0; round < 300; round++) {
        const r = Math.floor(rand() * 12);
        const tok = `tok${++n}x`;
        if (r <= 2) {
          if (!question(w)) {
            w.add(tok);
            tokens.add(tok);
          }
        } else if (r === 3 || r === 4) {
          // The tool appends: to what is on disk (in place or by rename), or to an old read (the user's later saves are dropped).
          outside((r === 3 ? diskText() : toolView) + `- O${tok}\n`, r === 3 && rand() < 0.5);
          tokens.add(`O${tok}`);
          toolView = diskText();
        } else if (r === 5) {
          const lines = diskText().split("\n");
          const i = lines.findIndex((l) => /^- tok/.test(l) || l === "- Apple" || l === "- Banana");
          if (i >= 0) outside(lines.filter((_, j) => j !== i).join("\n")); // a topic removed
        } else if (r === 6) {
          const sp = splitFile(diskText());
          if (sp.status === "ok") outside(sp.outline.trimEnd() + "\n"); // the hidden block removed
        } else if (r === 7) {
          toolView = diskText(); // the tool reads
        } else if (r === 8) {
          await w.s.flush();
        } else if (r === 9 || r === 10) {
          await looks(w, 1 + Math.floor(rand() * 3));
        } else if (question(w)) {
          const values = question(w)!.choices.map((c) => c.value);
          w.s.answer(values[Math.floor(rand() * values.length)]);
        }
        await tick(20);
        w.sync();
        check(`round ${round} (action ${r})`);
      }
      // Settle: answer what is open, look until quiet, save.
      for (let i = 0; i < 12; i++) {
        if (question(w)) w.s.answer(question(w)!.choices[i % 2].value);
        await looks(w, 2);
        await w.s.flush();
      }
      check("the end");
    });
  }
});

describe("W08: an outside write while a topic is typed", () => {
  it("W08: nothing happens until typing ends; then the conflict question; both versions stay", async () => {
    const w = await openWindow(start());
    w.typing = true;
    w.add("typedtopic");
    outside(diskText() + "- OutsideKiwi\n");
    const before = reads;
    await looks(w, 4);
    expect(reads).toBe(before);
    expect(question(w)).toBeNull();
    w.typing = false;
    await looks(w, 2);
    expect(question(w)?.title).toBe("The file was changed by another program");
    w.s.answer("mine");
    await tick(20);
    expect(diskText()).toContain("typedtopic");
    expect(backups.some((b) => b.text.includes("OutsideKiwi"))).toBe(true);
  });
  it("W08: a refused autosave while typing shows its question only after typing ends", async () => {
    const w = await openWindow(start());
    w.typing = true;
    w.add("typedtopic");
    outside(diskText() + "- OutsideKiwi\n"); // lands before the autosave: compare-and-write refuses
    await tick(2500);
    expect(question(w)).toBeNull();
    w.typing = false;
    await tick(500);
    expect(question(w)?.title).toBe("The file was changed by another program");
    expect(violations).toEqual([]);
  });
});
it("W09: with no last-saved copy the drawings come back from the open map", async () => {
  const w = await openWindow(start(), drawings("a", "b"));
  w.add("Kept"); // one real edit, so the drawings are written with the map
  await w.s.flush();
  expect(splitFile(diskText()).data?.elements.some((e) => e.id === "free")).toBe(true);
  outside(splitFile(diskText()).outline.trimEnd() + "\n");
  await looks(w, 3);
  const ids = (w.s.getView().scene!.data.elements as MapEl[]).map((e) => e.id);
  for (const id of ["free", "rect", "pen", "arr", "arr-l"]) expect(ids).toContain(id);
  expect(w.s.getView().notice?.text).toContain("restored");
  expect(question(w)).toBeNull();
});
it("W04: two looks pause autosave and nothing is re-created; back with the same text it resumes and saves", async () => {
  const w = await openWindow(start());
  const original = diskText();
  file = null;
  await looks(w, 1);
  expect(w.s.getView().notice).toBeNull(); // one look is not enough
  await looks(w, 2);
  expect(w.s.getView().notice?.text).toContain("gone");
  w.add("whileGone");
  await w.s.flush();
  expect(file).toBeNull(); // not re-created
  outside(original);
  await looks(w, 3);
  expect(w.s.getView().notice?.text).toContain("back");
  await w.s.flush();
  expect(diskText()).toContain("whileGone");
});

describe("W05: the file is no longer text", () => {
  it("W05: a look finds it: question; Keep my version writes ours; the bytes go to backups as not-text", async () => {
    const w = await openWindow(start());
    binary();
    await looks(w, 2);
    expect(question(w)?.title).toContain("can't be read as text");
    w.s.answer("mine");
    await tick(20);
    expect(diskText()).toContain("Apple");
    expect(backups.filter((b) => b.reason === "not-text")).toEqual([{ reason: "not-text", text: "<not text>" }]);
  });
  it("W05: Not now writes nothing, keeps autosave paused and does not ask again for the same file", async () => {
    const w = await openWindow(start());
    binary();
    await looks(w, 2);
    w.s.answer("later");
    await tick(20);
    w.add("later1");
    await w.s.flush();
    await looks(w, 4);
    expect(question(w)).toBeNull();
    expect(file!.text).toBeNull();
    expect(backups).toEqual([]);
  });
  it("W05: a save that meets a non-text file asks the same question (not 'can't save here')", async () => {
    const w = await openWindow(start());
    binary();
    w.add("edit");
    await w.s.flush();
    expect(question(w)?.title).toContain("can't be read as text");
  });
});
