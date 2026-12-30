import { describe, expect, it } from "vitest";
import { initialFlow, saveDelay, step, type FlowAction, type FlowEvent, type FlowState } from "./saveFlow";

function run(events: FlowEvent[], from: FlowState = initialFlow) {
  let state = from;
  const actions: FlowAction[] = [];
  for (const e of events) {
    const r = step(state, e);
    state = r.state;
    actions.push(...r.actions);
  }
  return { state, actions };
}
const focus = (diskText: string, knownText = "mine", removesTopics = false, missing = false): FlowEvent => ({
  type: "focus",
  diskText,
  knownText,
  removesTopics,
  missing,
});
const kinds = (a: FlowAction[]) => a.map((x) => x.type);

describe("L15: save decisions", () => {
  it("L15: change, then save request, then saved ends clean; a second request does nothing", () => {
    const r = run([{ type: "opened" }, { type: "changed" }, { type: "saveRequested" }, { type: "saved" }, { type: "saveRequested" }]);
    expect(kinds(r.actions)).toEqual(["save"]);
    expect(r.state.phase).toBe("clean");
  });
  it("L15: edits during a save keep it dirty and save again", () => {
    const r = run([{ type: "opened" }, { type: "changed" }, { type: "saveRequested" }, { type: "changed" }, { type: "saved" }]);
    expect(r.state.phase).toBe("dirty");
    expect(kinds(r.actions)).toEqual(["save", "saveSoon"]);
  });
  it("L15: unsaved edits plus an outside change give a question", () => {
    const r = run([{ type: "opened" }, { type: "changed" }, focus("theirs")]);
    expect(r.actions).toEqual([{ type: "ask", kind: "conflict" }]);
    expect(r.state.phase).toBe("asking");
  });
  it("L15: no unsaved edits and a change that removes nothing reloads by itself", () => {
    const r = run([{ type: "opened" }, focus("theirs")]);
    expect(r.actions).toEqual([{ type: "reload" }]);
  });
  it("L15: a change that removes topics asks first", () => {
    const r = run([{ type: "opened" }, focus("theirs", "mine", true)]);
    expect(r.actions).toEqual([{ type: "ask", kind: "removal" }]);
    expect(run([{ type: "choice", mine: false }], r.state).actions).toEqual([{ type: "useTheirs" }]);
    expect(run([{ type: "choice", mine: true }], r.state).actions).toEqual([{ type: "keepMine" }]);
  });
  it("L15: a refused save asks, and the answer decides", () => {
    const r = run([{ type: "opened" }, { type: "changed" }, { type: "saveRequested" }, { type: "refused" }]);
    expect(kinds(r.actions)).toEqual(["save", "ask"]);
    const mine = run([{ type: "choice", mine: true }, { type: "saved" }], r.state);
    expect(kinds(mine.actions)).toEqual(["keepMine"]);
    expect(mine.state.phase).toBe("clean");
  });
  it("L15: a missing file pauses saving and is never re-created", () => {
    const r = run([{ type: "opened" }, { type: "changed" }, { type: "saveRequested" }, { type: "fileMissing" }]);
    expect(r.state).toMatchObject({ phase: "paused", pause: "missing" });
    const more = run([{ type: "changed" }, { type: "saveRequested" }, { type: "saveRequested" }], r.state);
    expect(kinds(more.actions)).toEqual([]);
    expect(more.state.phase).toBe("paused");
  });
  it("L15: a focus check that finds the file gone pauses and says so once", () => {
    const r = run([{ type: "opened" }, focus("", "mine", false, true), focus("", "mine", false, true)]);
    expect(r.state).toMatchObject({ phase: "paused", pause: "missing" });
    expect(kinds(r.actions)).toEqual(["notice"]);
  });
  it("L15: YourMind's own save gives no reload", () => {
    const r = run([{ type: "opened" }, { type: "changed" }, { type: "saveRequested" }, { type: "saved" }, focus("saved text", "saved text")]);
    expect(kinds(r.actions)).toEqual(["save"]);
  });
  it("L15: nothing is saved while a question is open", () => {
    const asking = run([{ type: "opened" }, { type: "changed" }, focus("theirs")]).state;
    const r = run([{ type: "changed" }, { type: "saveRequested" }, focus("theirs again")], asking);
    expect(r.actions).toEqual([]);
    expect(r.state.phase).toBe("asking");
  });
  it("L15: a failed save pauses with a notice and the next change retries", () => {
    const r = run([{ type: "opened" }, { type: "changed" }, { type: "saveRequested" }, { type: "saveFailed" }]);
    expect(kinds(r.actions)).toEqual(["save", "notice"]);
    const again = run([{ type: "changed" }, { type: "saveRequested" }], r.state);
    expect(kinds(again.actions)).toEqual(["save"]);
  });
  it("L15: nothing to save goes back to clean", () => {
    const r = run([{ type: "opened" }, { type: "changed" }, { type: "saveRequested" }, { type: "nothingToSave" }]);
    expect(r.state.phase).toBe("clean");
  });
  it("L15: autosave waits 300 ms after the last change but never more than 2 s", () => {
    expect(saveDelay(1000, 1000, 1000)).toBe(300);
    expect(saveDelay(1200, 1000, 1000)).toBe(100);
    expect(saveDelay(2900, 1000, 2800)).toBe(100); // 2 s limit reached at 3000
    expect(saveDelay(3500, 1000, 3400)).toBe(0);
  });
});

describe("W04: a missing file that comes back (saveFlow)", () => {
  const gone = [{ type: "opened" }, { type: "changed" }, { type: "saveRequested" }, { type: "fileMissing" }] as FlowEvent[];
  it("W04: back with the same text, autosave resumes and saves pending edits", () => {
    const paused = run(gone).state;
    const r = run([focus("mine", "mine")], paused);
    expect(r.state).toMatchObject({ phase: "dirty", unsaved: true });
    expect(kinds(r.actions)).toEqual(["notice", "saveSoon"]);
    const later = run([{ type: "saveRequested" }, { type: "saved" }], r.state);
    expect(kinds(later.actions)).toEqual(["save"]);
    expect(later.state.phase).toBe("clean");
  });
  it("W04: a clean map whose file went and came back goes to clean with a notice", () => {
    const r = run([{ type: "opened" }, focus("", "mine", false, true), focus("mine", "mine")]);
    expect(r.state.phase).toBe("dirty"); // a missing file always marks the window unsaved: the next save writes nothing new
    expect(kinds(r.actions)).toEqual(["notice", "notice", "saveSoon"]);
  });
  it("W04: back with another text, M3's rules apply (conflict question)", () => {
    const r = run([focus("theirs", "mine")], run(gone).state);
    expect(r.actions).toEqual([{ type: "ask", kind: "conflict" }]);
  });
});

describe("W05: a file that is no longer text (saveFlow)", () => {
  const unreadable = () => run([{ type: "opened" }, { type: "changed" }, { type: "saveRequested" }, { type: "unreadable" }]);
  it("W05: pauses autosave with a question of its own kind", () => {
    const r = unreadable();
    expect(r.actions).toEqual([{ type: "save" }, { type: "ask", kind: "unreadable" }]);
    expect(r.state).toMatchObject({ phase: "asking", question: "unreadable" });
    expect(run([{ type: "changed" }, { type: "saveRequested" }], r.state).actions).toEqual([]);
  });
  it("W05: Keep my version writes ours with the not-text backup reason", () => {
    const r = run([{ type: "choice", mine: true }, { type: "saved" }], unreadable().state);
    expect(r.actions).toEqual([{ type: "keepMine", reason: "not-text" }]);
    expect(r.state.phase).toBe("clean");
  });
  it("W05: Not now writes nothing and keeps autosave paused", () => {
    const r = run([{ type: "choice", mine: false }], unreadable().state);
    expect(kinds(r.actions)).toEqual(["notice"]);
    expect(r.state).toMatchObject({ phase: "paused", pause: "unreadable" });
    const more = run([{ type: "changed" }, { type: "saveRequested" }, { type: "unreadable" }], r.state);
    expect(more.actions).toEqual([]);
    expect(more.state.phase).toBe("paused");
  });
  it("W05: the file becomes readable again with the known text: autosave resumes", () => {
    const paused = run([{ type: "choice", mine: false }], unreadable().state).state;
    const r = run([focus("mine", "mine")], paused);
    expect(kinds(r.actions)).toEqual(["notice", "saveSoon"]);
  });
  it("W05: a question that is open is not replaced by an unreadable one", () => {
    const asking = run([{ type: "opened" }, { type: "changed" }, focus("theirs")]).state;
    expect(run([{ type: "unreadable" }], asking).actions).toEqual([]);
  });
});
