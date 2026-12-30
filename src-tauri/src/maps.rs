// The file commands of YourMind. Each command is a thin wrapper over a plain function of
// `MapStore`, so the rules (which paths are allowed, backups, compare-and-write) are testable.
// The page can only name `.md` files it was given by an Open or Save window, or the last map.
use crate::backups::{backup_dir, newest, read_last_saved, write_backup, write_last_saved};
use crate::files::{clean_stale_temps, compare_and_write, read_text, stat, write_atomic, Cas, FileError, Stat};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

#[derive(Debug, Serialize)]
pub struct MapError {
    pub kind: &'static str,
    pub message: String,
}

impl MapError {
    fn new(kind: &'static str, message: impl Into<String>) -> Self {
        MapError { kind, message: message.into() }
    }
}

impl From<FileError> for MapError {
    fn from(e: FileError) -> Self {
        match e {
            FileError::NotFound => MapError::new("NotFound", "The file is not there any more."),
            FileError::NotText => MapError::new("NotText", "This file is not plain text."),
            FileError::TooLarge => MapError::new("TooLarge", "This file is larger than 10 MB."),
            FileError::NoPermission => MapError::new("NoPermission", "macOS did not allow YourMind to use this file."),
            FileError::Io(m) => MapError::new("Io", m),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapRead {
    pub text: String,
    pub stat: Stat,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum SaveOutcome {
    #[serde(rename_all = "camelCase")]
    Saved { stat: Stat, last_saved_ok: bool },
    Changed { text: String, stat: Stat },
    Missing,
}

#[derive(Default)]
struct Inner {
    known: HashSet<PathBuf>,
    /// The bytes YourMind last read from or wrote to each map.
    last: HashMap<PathBuf, String>,
}

#[derive(Default)]
pub struct MapStore {
    inner: Mutex<Inner>,
}

fn state_file(app_data: &Path) -> PathBuf {
    app_data.join("state.json")
}

/// The map that was open last time. A damaged or missing state file is ignored.
pub fn load_last_map(app_data: &Path) -> Option<String> {
    let text = read_text(&state_file(app_data)).ok()?;
    let v: serde_json::Value = serde_json::from_str(&text).ok()?;
    v.get("lastMap")?.as_str().map(str::to_string)
}

fn save_last_map(app_data: &Path, path: &Path) {
    let json = serde_json::json!({ "lastMap": path.to_string_lossy() }).to_string();
    let _ = fs::create_dir_all(app_data);
    let _ = write_atomic(&state_file(app_data), &json);
}

fn is_md(p: &Path) -> bool {
    p.extension().is_some_and(|e| e.eq_ignore_ascii_case("md"))
}

impl MapStore {
    pub fn allow(&self, path: &Path) {
        self.inner.lock().unwrap().known.insert(path.to_path_buf());
    }

    pub(crate) fn check(&self, path: &str) -> Result<PathBuf, MapError> {
        let p = PathBuf::from(path);
        if !is_md(&p) {
            return Err(MapError::new("NotMd", "YourMind only opens .md files."));
        }
        if !self.inner.lock().unwrap().known.contains(&p) {
            return Err(MapError::new("NotAllowed", "Pick this file with Open first."));
        }
        Ok(p)
    }

    /// The remembered last map becomes allowed (it was picked in an earlier session).
    pub fn remember_from_state(&self, app_data: &Path) -> Option<String> {
        let last = load_last_map(app_data)?;
        if is_md(Path::new(&last)) {
            self.allow(Path::new(&last));
            Some(last)
        } else {
            None
        }
    }

    pub fn open(&self, app_data: &Path, path: &str, backup_as: Option<&str>, remember: bool) -> Result<MapRead, MapError> {
        let p = self.check(path)?;
        let text = read_text(&p)?;
        let dir = backup_dir(app_data, &p);
        let mut inner = self.inner.lock().unwrap();
        // No backup when the text did not change (a `touch` must not use up one of the 20 slots).
        if let (Some(reason), Some(prev)) = (backup_as, inner.last.get(&p).filter(|prev| **prev != text)) {
            write_backup(&dir, reason, prev.as_bytes(), SystemTime::now())?;
        }
        if let (Some(folder), Some(name)) = (p.parent(), p.file_name()) {
            clean_stale_temps(folder, &name.to_string_lossy());
        }
        inner.last.insert(p.clone(), text.clone());
        drop(inner);
        if remember {
            save_last_map(app_data, &p);
        }
        Ok(MapRead { text, stat: stat(&p) })
    }

    pub fn save(&self, app_data: &Path, path: &str, text: &str) -> Result<SaveOutcome, MapError> {
        let p = self.check(path)?;
        let mut inner = self.inner.lock().unwrap();
        let Some(expected) = inner.last.get(&p).cloned() else {
            return Err(MapError::new("NotAllowed", "This map was not opened yet."));
        };
        match compare_and_write(&p, &expected, text)? {
            Cas::Saved => {
                inner.last.insert(p.clone(), text.to_string());
                drop(inner);
                let last_saved_ok = write_last_saved(&backup_dir(app_data, &p), text).is_ok();
                Ok(SaveOutcome::Saved { stat: stat(&p), last_saved_ok })
            }
            Cas::ChangedOutside { text, stat } => Ok(SaveOutcome::Changed { text, stat }),
            Cas::Missing => Ok(SaveOutcome::Missing),
        }
    }

    /// Backs up what is on disk (when there is a file), then writes. A failed backup writes nothing.
    pub fn replace(&self, app_data: &Path, path: &str, text: &str, reason: &str) -> Result<Stat, MapError> {
        let p = self.check(path)?;
        let dir = backup_dir(app_data, &p);
        if p.exists() {
            let bytes = fs::read(&p).map_err(FileError::from)?;
            write_backup(&dir, reason, &bytes, SystemTime::now())?;
        }
        write_atomic(&p, text)?;
        self.inner.lock().unwrap().last.insert(p.clone(), text.to_string());
        let _ = write_last_saved(&dir, text);
        save_last_map(app_data, &p);
        Ok(stat(&p))
    }

    pub fn backup_text(&self, app_data: &Path, path: &str, reason: &str, text: &str) -> Result<(), MapError> {
        let p = self.check(path)?;
        write_backup(&backup_dir(app_data, &p), reason, text.as_bytes(), SystemTime::now())?;
        Ok(())
    }

    pub fn stat_map(&self, path: &str) -> Result<Stat, MapError> {
        let p = self.check(path)?;
        Ok(stat(&p))
    }

    pub fn last_saved(&self, app_data: &Path, path: &str) -> Result<Option<String>, MapError> {
        let p = self.check(path)?;
        Ok(read_last_saved(&backup_dir(app_data, &p)))
    }
}

fn app_data(app: &AppHandle) -> Result<PathBuf, MapError> {
    app.path().app_data_dir().map_err(|e| MapError::new("Io", e.to_string()))
}

fn picked(path: Option<tauri_plugin_dialog::FilePath>, store: &MapStore) -> Result<Option<String>, MapError> {
    let Some(fp) = path else { return Ok(None) };
    let mut p = fp.into_path().map_err(|e| MapError::new("Io", e.to_string()))?;
    if !is_md(&p) {
        let mut name = p.file_name().map(|n| n.to_os_string()).unwrap_or_default();
        name.push(".md");
        p.set_file_name(name);
    }
    store.allow(&p);
    Ok(Some(p.to_string_lossy().into_owned()))
}

#[tauri::command(async)]
pub fn pick_map_to_open(app: AppHandle, window: WebviewWindow, store: State<MapStore>) -> Result<Option<String>, MapError> {
    let chosen = app.dialog().file().set_parent(&window).add_filter("Markdown", &["md"]).blocking_pick_file();
    picked(chosen, &store)
}

#[tauri::command(async)]
pub fn pick_map_to_save(
    app: AppHandle,
    window: WebviewWindow,
    store: State<MapStore>,
    suggested_name: String,
    folder: Option<String>,
) -> Result<Option<String>, MapError> {
    let mut dlg = app.dialog().file().set_parent(&window).add_filter("Markdown", &["md"]).set_file_name(suggested_name);
    if let Some(f) = folder {
        dlg = dlg.set_directory(f);
    }
    picked(dlg.blocking_save_file(), &store)
}

#[tauri::command(async)]
pub fn read_map(app: AppHandle, store: State<MapStore>, path: String, backup_previous_as: Option<String>, remember: bool) -> Result<MapRead, MapError> {
    store.open(&app_data(&app)?, &path, backup_previous_as.as_deref(), remember)
}

#[tauri::command(async)]
pub fn save_map(app: AppHandle, store: State<MapStore>, path: String, text: String) -> Result<SaveOutcome, MapError> {
    store.save(&app_data(&app)?, &path, &text)
}

#[tauri::command(async)]
pub fn replace_map(app: AppHandle, store: State<MapStore>, path: String, text: String, reason: String) -> Result<Stat, MapError> {
    store.replace(&app_data(&app)?, &path, &text, &reason)
}

#[tauri::command(async)]
pub fn backup_text(app: AppHandle, store: State<MapStore>, path: String, reason: String, text: String) -> Result<(), MapError> {
    store.backup_text(&app_data(&app)?, &path, &reason, &text)
}

#[tauri::command(async)]
pub fn stat_map(store: State<MapStore>, path: String) -> Result<Stat, MapError> {
    store.stat_map(&path)
}

#[tauri::command(async)]
pub fn last_saved_copy(app: AppHandle, store: State<MapStore>, path: String) -> Result<Option<String>, MapError> {
    store.last_saved(&app_data(&app)?, &path)
}

#[tauri::command(async)]
pub fn last_map(app: AppHandle, store: State<MapStore>) -> Result<Option<String>, MapError> {
    Ok(store.remember_from_state(&app_data(&app)?))
}

#[tauri::command(async)]
pub fn show_backups(app: AppHandle, store: State<MapStore>, path: String) -> Result<(), MapError> {
    let p = store.check(&path)?;
    let dir = backup_dir(&app_data(&app)?, &p);
    let result = match newest(&dir) {
        Some(f) => app.opener().reveal_item_in_dir(f),
        None if dir.exists() => app.opener().open_path(dir.to_string_lossy(), None::<&str>),
        None => return Err(MapError::new("NotFound", "There are no backups of this map yet.")),
    };
    result.map_err(|e| MapError::new("Io", e.to_string()))
}
