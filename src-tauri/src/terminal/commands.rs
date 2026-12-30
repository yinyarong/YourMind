// The commands the page may call. The page never names a program: it can start the user's shell in the folder
// of a map that YourMind itself opened, send keystrokes and sizes to it, and ask for one of four fixed tools.
use super::session::{self, TermSession, TypeOutcome, Typer};
use super::tools::{classify_folder, find_program, AiTool, FolderKind};
use super::macos;
use crate::backups::{backup_dir, write_backup};
use crate::maps::{MapError, MapStore};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Manager, State, WebviewWindow};

#[derive(Debug, Serialize)]
pub struct TermError {
    pub kind: &'static str,
    pub message: String,
}

impl TermError {
    fn new(kind: &'static str, message: impl Into<String>) -> Self {
        TermError { kind, message: message.into() }
    }
}

impl From<MapError> for TermError {
    fn from(e: MapError) -> Self {
        TermError { kind: e.kind, message: e.message }
    }
}

#[derive(Default)]
pub struct TerminalState {
    sessions: Mutex<HashMap<String, Arc<TermSession>>>,
    tools: Mutex<Option<(Instant, Vec<ToolInfo>)>>,
    counter: AtomicU64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartInfo {
    pub session_id: String,
    pub folder: String,
    pub shell: String,
}

#[derive(Serialize)]
pub struct Status {
    pub busy: bool,
    /// The folder the terminal really runs in (the header shows it).
    pub folder: String,
}

#[derive(Clone, Serialize)]
pub struct ToolInfo {
    pub id: &'static str,
    pub label: &'static str,
    pub installed: bool,
    /// The line that is typed for this tool.
    pub start: &'static str,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum RunOutcome {
    Started,
    NeedsConfirmation { folder: String },
    Busy,
    NotReady,
    NotFound,
    BackupFailed { message: String },
}

/// The folder of a map that YourMind itself opened (Open, Save or the remembered last map). It must exist
/// and be readable: portable-pty would otherwise start the shell in the home folder.
pub fn map_folder(store: &MapStore, map_path: &str) -> Result<PathBuf, TermError> {
    let map = store.check(map_path)?;
    let folder = map.parent().map(Path::to_path_buf).ok_or_else(|| TermError::new("NoFolder", "The map's folder no longer exists."))?;
    if !folder.is_dir() {
        return Err(TermError::new("NoFolder", "The map's folder no longer exists."));
    }
    if let Err(e) = std::fs::read_dir(&folder) {
        if e.kind() == std::io::ErrorKind::PermissionDenied {
            return Err(TermError::new("NoPermission", "macOS did not allow YourMind to use this folder."));
        }
    }
    Ok(folder)
}

pub fn session_for(state: &TerminalState, label: &str, id: &str) -> Result<Arc<TermSession>, TermError> {
    match state.sessions.lock().unwrap().get(label) {
        Some(s) if s.id == id => Ok(s.clone()),
        _ => Err(TermError::new("StaleSession", "This terminal is not the current one.")),
    }
}

#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn terminal_start(
    window: WebviewWindow,
    store: State<MapStore>,
    state: State<TerminalState>,
    map_path: String,
    cols: u16,
    rows: u16,
    on_output: Channel<InvokeResponseBody>,
    on_exit: Channel<i32>,
) -> Result<StartInfo, TermError> {
    macos::check_not_root(macos::euid()).map_err(|m| TermError::new("Root", m))?;
    let folder = map_folder(&store, &map_path)?;
    let old = state.sessions.lock().unwrap().remove(window.label());
    if let Some(old) = old {
        old.stop();
    }
    let shell = macos::account_shell();
    let id = format!("s{}", state.counter.fetch_add(1, Ordering::Relaxed) + 1);
    let exit = Box::new(move |code: i32| {
        let _ = on_exit.send(code);
    });
    let s = session::spawn(id.clone(), folder.clone(), macos::shell_command(&shell, &folder), (cols.max(2), rows.max(2)), session::raw_sink(on_output), exit)
        .map_err(|m| TermError::new("Spawn", m))?;
    state.sessions.lock().unwrap().insert(window.label().to_string(), Arc::new(s));
    Ok(StartInfo { session_id: id, folder: folder.to_string_lossy().into_owned(), shell })
}

#[tauri::command]
pub fn terminal_write(window: WebviewWindow, state: State<TerminalState>, session_id: String, data: String) -> Result<(), TermError> {
    session_for(&state, window.label(), &session_id)?.write(data.into_bytes());
    Ok(())
}

#[tauri::command]
pub fn terminal_resize(window: WebviewWindow, state: State<TerminalState>, session_id: String, cols: u16, rows: u16) -> Result<(), TermError> {
    session_for(&state, window.label(), &session_id)?.resize(cols.max(2), rows.max(2));
    Ok(())
}

#[tauri::command]
pub fn terminal_ack(window: WebviewWindow, state: State<TerminalState>, session_id: String, bytes: usize) -> Result<(), TermError> {
    session_for(&state, window.label(), &session_id)?.ack(bytes);
    Ok(())
}

#[tauri::command(async)]
pub fn terminal_status(window: WebviewWindow, state: State<TerminalState>, session_id: String) -> Result<Status, TermError> {
    let s = session_for(&state, window.label(), &session_id)?;
    Ok(Status { busy: s.is_busy(), folder: s.folder.to_string_lossy().into_owned() })
}

#[tauri::command(async)]
pub fn terminal_stop(window: WebviewWindow, state: State<TerminalState>, session_id: String) -> Result<(), TermError> {
    let s = session_for(&state, window.label(), &session_id)?;
    state.sessions.lock().unwrap().remove(window.label());
    s.stop();
    Ok(())
}

#[cfg(test)]
impl TerminalState {
    pub fn insert(&self, label: &str, s: Arc<TermSession>) {
        self.sessions.lock().unwrap().insert(label.to_string(), s);
    }
}

/// Stops one window's session (the window was destroyed).
pub fn stop_window(state: &TerminalState, label: &str) {
    let s = state.sessions.lock().unwrap().remove(label);
    if let Some(s) = s {
        s.stop();
    }
}

/// Stops every session (the app exits): no shell and no tool stays behind.
pub fn stop_all(state: &TerminalState) {
    let all: Vec<Arc<TermSession>> = state.sessions.lock().unwrap().drain().map(|(_, s)| s).collect();
    for s in all {
        s.stop();
    }
}

fn detect_tools() -> Vec<ToolInfo> {
    let shell = macos::account_shell();
    let path = macos::login_path(&shell, Duration::from_secs(5)).unwrap_or_default();
    let dirs: Vec<PathBuf> = path.split(':').filter(|d| !d.is_empty()).map(PathBuf::from).collect();
    let home = std::env::var("HOME").map(PathBuf::from).unwrap_or_default();
    let fallback = [PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin"), home.join(".local/bin")];
    AiTool::ALL
        .iter()
        .map(|t| ToolInfo { id: t.id(), label: t.label(), installed: find_program(t.program(), &dirs, &fallback).is_some(), start: t.command_line() })
        .collect()
}

fn tools_cached(state: &TerminalState) -> Vec<ToolInfo> {
    if let Some((at, list)) = state.tools.lock().unwrap().as_ref() {
        if at.elapsed() < Duration::from_secs(60) {
            return list.clone();
        }
    }
    let list = detect_tools();
    *state.tools.lock().unwrap() = Some((Instant::now(), list.clone()));
    list
}

#[tauri::command]
pub async fn list_ai_tools(app: AppHandle) -> Result<Vec<ToolInfo>, TermError> {
    tauri::async_runtime::spawn_blocking(move || tools_cached(&app.state::<TerminalState>()))
        .await
        .map_err(|e| TermError::new("Io", e.to_string()))
}

/// Starting a tool: map and folder checks, broad-folder warning, idle check, the `before-ai` backup of the
/// bytes on disk, and only then the typing. A failed backup types nothing.
#[allow(clippy::too_many_arguments)]
pub fn run_tool(
    store: &MapStore,
    app_data: &Path,
    home: &Path,
    map_path: &str,
    tool: AiTool,
    installed: bool,
    confirmed: bool,
    typer: &dyn Typer,
) -> Result<RunOutcome, TermError> {
    let folder = map_folder(store, map_path)?;
    if !installed {
        return Ok(RunOutcome::NotFound);
    }
    if !confirmed && classify_folder(&folder, home) == FolderKind::Broad {
        return Ok(RunOutcome::NeedsConfirmation { folder: folder.to_string_lossy().into_owned() });
    }
    if typer.is_busy() {
        return Ok(RunOutcome::Busy);
    }
    let map = store.check(map_path)?;
    let backed_up = std::fs::read(&map)
        .map_err(|e| e.to_string())
        .and_then(|bytes| write_backup(&backup_dir(app_data, &map), "before-ai", &bytes, SystemTime::now()).map_err(|e| format!("{e:?}")));
    if let Err(message) = backed_up {
        return Ok(RunOutcome::BackupFailed { message });
    }
    Ok(match typer.type_when_ready(tool.command_line()) {
        TypeOutcome::Typed => RunOutcome::Started,
        TypeOutcome::Busy => RunOutcome::Busy,
        TypeOutcome::NotReady => RunOutcome::NotReady,
    })
}

#[tauri::command]
pub async fn terminal_run_tool(
    window: WebviewWindow,
    app: AppHandle,
    session_id: String,
    map_path: String,
    tool: AiTool,
    confirmed: bool,
) -> Result<RunOutcome, TermError> {
    let label = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let terminal = app.state::<TerminalState>();
        let session = session_for(&terminal, &label, &session_id)?;
        let installed = tools_cached(&terminal).iter().any(|t| t.id == tool.id() && t.installed);
        let app_data = app.path().app_data_dir().map_err(|e| TermError::new("Io", e.to_string()))?;
        let home = std::env::var("HOME").map(PathBuf::from).unwrap_or_default();
        run_tool(&app.state::<MapStore>(), &app_data, &home, &map_path, tool, installed, confirmed, session.as_ref())
    })
    .await
    .map_err(|e| TermError::new("Io", e.to_string()))?
}
