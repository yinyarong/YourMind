// Opening a map never writes its file. The session runs here against a fake disk and a fake canvas.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MapEl } from "../mapfile/block";
import { sceneOf } from "../mapfile/fixtures";

const stat = (n: number) => ({ exists: true, size: n, mtimeNs: "1", inode: 1 });
const disk = new Map<string, string>();
const calls: string[] = [];
const saves: Array<{ path: string; text: string }> = [];
let nextPick = "";

vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTitle: async () => {} }) }));
vi.mock("@excalidraw/excalidraw", () => ({
  getSceneVersion: (els: readonly { version: number }[]) => els.reduce((n, e) => n + e.version, els.length),
}));
vi.mock("./loadScene", () => ({
  // A scene whose text differs from any foreign file: the case that used to write on a switch.
  sceneFromRead: () => ({ elements: sceneOf([{ id: "m", parent: null, text: "Notes" }]), appState: { viewBackgroundColor: "#ffffff" }, scrollToContent: true }),
}));
vi.mock("../lib/mapFiles", () => {
  class MapFileError extends Error {
    constructor(public kind: string, m: string) {
      super(m);
    }
  }
  const read = async (p: string) => ({ text: disk.get(p) ?? "", stat: stat((disk.get(p) ?? "").length) });
  return {
    MapFileError,
    sameStat: () => true,
    lastMap: async () => null,
    lastSavedCopy: async () => null,
    pickMapToOpen: async () => nextPick,
    readMapText: read,
    statMap: async (p: string) => stat((disk.get(p) ?? "").length),
    backupText: async (p: string, reason: string, text: string) => void calls.push(`backup:${reason}:${p}:${text.length}`),
    replaceMap: async () => stat(0),
    saveMap: async (path: string, text: string) => {
      saves.push({ path, text });
      disk.set(path, text);
      return { status: "saved", stat: stat(text.length), lastSavedOk: true };
    },
  };
});

import { Session } from "./session";

const FOREIGN = "# Notes\n\nSome text I wrote.\n\n## Ideas\n- One\n- Two\n";
const OTHER = "# Other\n";

function fakeApi(els: MapEl[]) {
  return {
    getSceneElementsIncludingDeleted: () => els,
    getAppState: () => ({ viewBackgroundColor: "#ffffff", scrollX: 0, scrollY: 0, zoom: { value: 1 } }),
  } as never;
}

/** Menu, Open...: picks `path` and says "Open as mind map" to the foreign-file question. */
async function switchTo(s: Session, path: string) {
  nextPick = path;
  const opening = s.openDialog();
  for (let i = 0; i < 50 && !s.hasQuestion(); i++) await new Promise((r) => setTimeout(r, 1));
  if (s.hasQuestion()) s.answer("open");
  await opening;
}

/** Opens `path`, answering the "not made by YourMind" question with "Open as mind map", then attaches a fake canvas. */
async function openForeign(s: Session, path: string) {
  await switchTo(s, path);
  const els = (s.getView().scene as { data: { elements: MapEl[] } }).data.elements;
  s.attach(fakeApi(els));
  s.noteChange(els as never, "#ffffff"); // Excalidraw's first report after mounting
  return els;
}

describe("opening a map never writes it", () => {
  beforeEach(() => {
    disk.clear();
    calls.length = 0;
    saves.length = 0;
    disk.set("/a/Plain notes.md", FOREIGN);
    disk.set("/a/Other.md", OTHER);
  });

  it("opening a foreign file, then clicking and switching away with no edit leaves its bytes alone", async () => {
    const s = new Session();
    await openForeign(s, "/a/Plain notes.md");
    expect(calls.filter((c) => c.startsWith("backup:original"))).toHaveLength(1);
    s.markInput(); // the click on Menu or Open counts as the first input
    await switchTo(s, "/a/Other.md");
    expect(saves).toEqual([]);
    expect(disk.get("/a/Plain notes.md")).toBe(FOREIGN);
    expect(s.getView().path).toBe("/a/Other.md");
  });

  it("the same holds for a window blur and for Save now after a click", async () => {
    const s = new Session();
    await openForeign(s, "/a/Plain notes.md");
    s.markInput();
    s.onBlur();
    await s.flush();
    expect(saves).toEqual([]);
    expect(disk.get("/a/Plain notes.md")).toBe(FOREIGN);
  });

  it("one real edit (reported to the session) is written, and the original was backed up first", async () => {
    const s = new Session();
    const els = await openForeign(s, "/a/Plain notes.md");
    s.markInput();
    const label = els.find((e) => e.type === "text") as unknown as { originalText: string; text: string; version: number };
    label.originalText = "Notes edited";
    label.text = "Notes edited";
    label.version += 1;
    s.noteChange(els as never, "#ffffff");
    await s.flush();
    expect(saves).toHaveLength(1);
    expect(saves[0].text).toContain("# Notes edited");
    expect(calls.findIndex((c) => c.startsWith("backup:original"))).toBeGreaterThanOrEqual(0);
  });

  it("an edit that Excalidraw has not reported yet is still saved when leaving", async () => {
    const s = new Session();
    const els = await openForeign(s, "/a/Plain notes.md");
    s.markInput();
    const label = els.find((e) => e.type === "text") as unknown as { originalText: string; text: string; version: number };
    label.originalText = "Late edit";
    label.text = "Late edit";
    label.version += 1;
    await switchTo(s, "/a/Other.md");
    expect(saves).toHaveLength(1);
    expect(saves[0].path).toBe("/a/Plain notes.md");
    expect(saves[0].text).toContain("# Late edit");
  });

  it("a changed background colour that was not reported yet is saved too", async () => {
    const s = new Session();
    const els = await openForeign(s, "/a/Plain notes.md");
    let bg = "#ffffff";
    s.attach({
      getSceneElementsIncludingDeleted: () => els,
      getAppState: () => ({ viewBackgroundColor: bg, scrollX: 0, scrollY: 0, zoom: { value: 1 } }),
    } as never);
    s.markInput();
    bg = "#ffeedd";
    await s.flush();
    expect(saves).toHaveLength(1);
  });
});
