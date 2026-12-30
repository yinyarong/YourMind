// The decisions behind autosave, as a plain state machine: no timers, no files, no browser.
// `step(state, event)` returns the next state and what to do. The session runs the actions.

export type Phase = "noMap" | "clean" | "dirty" | "saving" | "asking" | "paused";
export type PauseReason = "missing" | "error" | "unreadable";

export type FlowState = {
  phase: Phase;
  /** Edits made since the last save (also while saving or asking). */
  unsaved: boolean;
  pause?: PauseReason;
  /** The kind of the open question, while `phase` is "asking". */
  question?: QuestionKind;
};

export type QuestionKind = "conflict" | "removal" | "unreadable";

export type FlowEvent =
  | { type: "opened" }
  | { type: "closed" }
  | { type: "changed" }
  | { type: "saveRequested" }
  /** The text to write equals what is on disk already: nothing to do. */
  | { type: "nothingToSave" }
  | { type: "saved" }
  | { type: "refused" } // compare-and-write found another program's change
  | { type: "fileMissing" }
  | { type: "saveFailed" }
  /** The file is no longer readable as text (binary, or above 10 MB), met while reading or saving. */
  | { type: "unreadable" }
  /** The window got focus; the session read the disk. `removesTopics`: the disk's outline lacks topics we have. */
  | { type: "focus"; missing: boolean; diskText: string; knownText: string; removesTopics: boolean }
  | { type: "choice"; mine: boolean }
  | { type: "reloaded" };

export type FlowAction =
  | { type: "save" }
  | { type: "reload" } // the disk's version replaces the window's (nothing unsaved)
  | { type: "ask"; kind: QuestionKind }
  | { type: "keepMine"; reason?: "not-text" } // write our version over the file (the outside text goes to backups)
  | { type: "useTheirs" } // show the file's version (our unsaved edits go to backups)
  | { type: "notice"; text: string }
  | { type: "saveSoon" };

export const initialFlow: FlowState = { phase: "noMap", unsaved: false };

export type Result = { state: FlowState; actions: FlowAction[] };

const to = (state: FlowState, ...actions: FlowAction[]): Result => ({ state, actions });
const asking = (kind: QuestionKind, unsaved: boolean): Result =>
  to({ phase: "asking", unsaved, question: kind }, { type: "ask", kind });

export function step(s: FlowState, e: FlowEvent): Result {
  switch (e.type) {
    case "opened":
      return to({ phase: "clean", unsaved: false });
    case "closed":
      return to(initialFlow);
    case "reloaded":
      return to({ phase: "clean", unsaved: false });
    case "changed":
      if (s.phase === "noMap") return to(s);
      if (s.phase === "clean") return to({ phase: "dirty", unsaved: true });
      if (s.phase === "paused" && s.pause === "error") return to({ phase: "dirty", unsaved: true });
      return to({ ...s, unsaved: true });
    case "saveRequested":
      // Nothing is saved while a question is open, while paused for a missing file, or when clean.
      if (s.phase === "dirty") return to({ ...s, phase: "saving", unsaved: false }, { type: "save" });
      return to(s);
    case "nothingToSave":
      return to(s.phase === "saving" ? { phase: s.unsaved ? "dirty" : "clean", unsaved: s.unsaved } : s);
    case "saved":
      if (s.phase !== "saving") return to(s);
      return s.unsaved ? to({ phase: "dirty", unsaved: true }, { type: "saveSoon" }) : to({ phase: "clean", unsaved: false });
    case "refused":
      return asking("conflict", true);
    case "unreadable":
      if (s.phase === "noMap" || s.phase === "asking" || (s.phase === "paused" && s.pause === "unreadable")) return to(s);
      return asking("unreadable", true);
    case "fileMissing":
      return to(
        { phase: "paused", unsaved: true, pause: "missing" },
        { type: "notice", text: "The file is gone. Your changes are kept in the window. Choose Save as… to put it somewhere." },
      );
    case "saveFailed":
      return to(
        { phase: "paused", unsaved: true, pause: "error" },
        { type: "notice", text: "YourMind can't save here. Your changes are kept in the window. Use Save as… to keep them elsewhere." },
      );
    case "focus": {
      if (s.phase === "noMap" || s.phase === "asking" || s.phase === "saving") return to(s);
      if (e.missing) {
        if (s.phase === "paused" && s.pause === "missing") return to(s);
        return step({ ...s, phase: "dirty" }, { type: "fileMissing" });
      }
      if (e.diskText === e.knownText) {
        // The file is back (it was missing or unreadable) with the text we know: autosave resumes.
        if (s.phase === "paused" && (s.pause === "missing" || s.pause === "unreadable")) {
          const back = { type: "notice", text: "The map file is back." } as const;
          return s.unsaved ? to({ phase: "dirty", unsaved: true }, back, { type: "saveSoon" }) : to({ phase: "clean", unsaved: false }, back);
        }
        return to(s);
      }
      if (s.unsaved || s.phase === "dirty") return asking("conflict", true);
      if (e.removesTopics) return asking("removal", false);
      return to(s, { type: "reload" });
    }
    case "choice":
      if (s.phase !== "asking") return to(s);
      if (s.question === "unreadable") {
        return e.mine
          ? to({ phase: "saving", unsaved: false }, { type: "keepMine", reason: "not-text" })
          : to(
              { phase: "paused", unsaved: true, pause: "unreadable" },
              { type: "notice", text: "Saving is paused: the map file can't be read as text. Choose Save as… to keep your map somewhere else." },
            );
      }
      return e.mine
        ? to({ phase: "saving", unsaved: false }, { type: "keepMine" })
        : to({ phase: "saving", unsaved: false }, { type: "useTheirs" });
  }
}

/** Autosave delay: 300 ms after the last change, but no later than 2 s after the first unsaved one. */
export function saveDelay(now: number, firstUnsavedAt: number, lastChangeAt: number): number {
  return Math.max(0, Math.min(lastChangeAt + 300, firstUnsavedAt + 2000) - now);
}
