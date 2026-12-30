// The words the session shows: questions, notices, file names. Plain code.
export type Choice = { label: string; value: string; primary?: boolean };
export type Question = { id: number; title: string; body: string; choices: Choice[]; backups: boolean };
export type Notice = { id: number; text: string; backups: boolean };

export const TITLE = "YourMind";

/** "/a/b/Fruit plan.md" -> "Fruit plan" */
export function stemOf(path: string): string {
  const name = nameOf(path);
  return name.replace(/\.md$/i, "");
}
export const nameOf = (path: string) => path.split("/").pop() ?? path;
export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

export const NO_COPY_AND_DAMAGED =
  "The hidden data in this file was damaged and YourMind had no copy of it. The map was rebuilt from the text; drawings may be missing.";
export const REPAIRED = "Some hidden data was missing. YourMind restored it from its own copy.";
export const UPDATED = "Updated from the file";
export const BIG_FILE = "This map is over 1 MB. VMark will show the hidden data as text at the bottom.";

const topicWord = (n: number) => (n === 1 ? "1 of your topics" : `${n} of your topics`);

export function conflictQuestion(name: string): Omit<Question, "id"> {
  return {
    title: "The file was changed by another program",
    body: `"${name}" was changed by another program while you were editing. Which version do you want to keep? The other one is saved in the backups.`,
    choices: [
      { label: "Keep my version", value: "mine", primary: true },
      { label: "Use the file's version", value: "theirs" },
    ],
    backups: true,
  };
}

export function removalQuestion(name: string, removed: string[]): Omit<Question, "id"> {
  const shown = removed.slice(0, 3).map((t) => `"${t || "(empty)"}"`).join(", ");
  return {
    title: "Topics are missing from the file",
    body: `"${name}" no longer has ${topicWord(removed.length)} (${shown}${removed.length > 3 ? ", ..." : ""}). Show the file's version, or keep yours? The other one is saved in the backups.`,
    choices: [
      { label: "Use the file's version", value: "theirs", primary: true },
      { label: "Keep my version", value: "mine" },
    ],
    backups: true,
  };
}

export function unreadableQuestion(name: string): Omit<Question, "id"> {
  return {
    title: "The file can't be read as text any more",
    body: `"${name}" is no longer a text file (or it is larger than 10 MB), so YourMind can't show it. Write your version over it? The file as it is now is saved in the backups.`,
    choices: [
      { label: "Keep my version", value: "mine", primary: true },
      { label: "Not now", value: "later" },
    ],
    backups: true,
  };
}

export function foreignQuestion(name: string): Omit<Question, "id"> {
  return {
    title: "This file was not made by YourMind",
    body: `"${name}" has no YourMind data. YourMind can turn its text into a mind map. The file is not changed until you edit the map, and a copy of the original is kept in the backups.`,
    choices: [
      { label: "Open as mind map", value: "open", primary: true },
      { label: "Cancel", value: "cancel" },
    ],
    backups: false,
  };
}

export function leaveQuestion(): Omit<Question, "id"> {
  return {
    title: "Your last change is not saved",
    body: "YourMind could not save your last change. Leave without saving it?",
    choices: [
      { label: "Stay", value: "stay", primary: true },
      { label: "Leave without saving", value: "leave" },
    ],
    backups: false,
  };
}

export function problemOpening(name: string, kind: string, message: string): string {
  if (kind === "NoPermission") {
    return `macOS did not allow YourMind to open "${name}". Allow it in System Settings, Privacy & Security, Files and Folders.`;
  }
  if (kind === "NotFound") return `"${name}" is not there any more.`;
  return `YourMind could not open "${name}": ${message}`;
}
