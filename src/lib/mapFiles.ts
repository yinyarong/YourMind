// One typed function per Rust file command. Components never call `invoke` directly.
import { invoke } from "@tauri-apps/api/core";

export type FileStat = { exists: boolean; size: number; mtimeNs: string; inode: number };
export type MapRead = { text: string; stat: FileStat };
export type SaveOutcome =
  | { status: "saved"; stat: FileStat; lastSavedOk: boolean }
  | { status: "changed"; text: string; stat: FileStat }
  | { status: "missing" };

/** An error from a file command, with a sentence the user can read. */
export class MapFileError extends Error {
  constructor(
    public kind: string,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    const o = e as { kind?: string; message?: string } | string;
    if (typeof o === "object" && o && typeof o.kind === "string") throw new MapFileError(o.kind, o.message ?? o.kind);
    throw new MapFileError("Io", String(e));
  }
}

export const pickMapToOpen = () => call<string | null>("pick_map_to_open");
export const pickMapToSave = (suggestedName: string, folder?: string) =>
  call<string | null>("pick_map_to_save", { suggestedName, folder: folder ?? null });
/** Reads a map. `backupPreviousAs` first backs up what YourMind last knew of it; `remember` makes it the last map. */
export const readMapText = (path: string, backupPreviousAs: string | null, remember: boolean) =>
  call<MapRead>("read_map", { path, backupPreviousAs, remember });
export const saveMap = (path: string, text: string) => call<SaveOutcome>("save_map", { path, text });
export const replaceMap = (path: string, text: string, reason: string) => call<FileStat>("replace_map", { path, text, reason });
export const backupText = (path: string, reason: string, text: string) => call<void>("backup_text", { path, reason, text });
export const statMap = (path: string) => call<FileStat>("stat_map", { path });
export const lastSavedCopy = (path: string) => call<string | null>("last_saved_copy", { path });
export const lastMap = () => call<string | null>("last_map");
export const showBackups = (path: string) => call<void>("show_backups", { path });

export const sameStat = (a: FileStat, b: FileStat) =>
  a.exists === b.exists && a.size === b.size && a.mtimeNs === b.mtimeNs && a.inode === b.inode;
