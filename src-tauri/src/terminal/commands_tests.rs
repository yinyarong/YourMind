use crate::files_tests::scratch;
use crate::maps::MapStore;
use crate::terminal::commands::*;
use crate::terminal::session::{spawn, TypeOutcome, Typer};
use crate::terminal::tools::AiTool;
use portable_pty::CommandBuilder;
use std::cell::{Cell, RefCell};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// A typer that records whether (and what) it typed, and what the backup folder held at that moment.
struct FakeTyper {
    busy: bool,
    typed: RefCell<Vec<String>>,
    ran: Cell<bool>,
    watch_dir: PathBuf,
    seen_at_typing: RefCell<Vec<String>>,
}

impl FakeTyper {
    fn new(busy: bool, watch_dir: PathBuf) -> Self {
        FakeTyper { busy, typed: RefCell::new(vec![]), ran: Cell::new(false), watch_dir, seen_at_typing: RefCell::new(vec![]) }
    }
}

impl Typer for FakeTyper {
    fn is_busy(&self) -> bool {
        self.busy
    }
    fn type_when_ready(&self, text: &str) -> TypeOutcome {
        self.ran.set(true);
        self.typed.borrow_mut().push(text.to_string());
        let mut names = vec![];
        if let Ok(rd) = fs::read_dir(&self.watch_dir) {
            for e in rd.flatten() {
                names.push(format!("{}={}", e.file_name().to_string_lossy(), fs::read_to_string(e.path()).unwrap_or_default()));
            }
        }
        *self.seen_at_typing.borrow_mut() = names;
        TypeOutcome::Typed
    }
}

/// An opened map in a fresh folder, plus an app-data folder and a home folder.
fn setup(tag: &str) -> (MapStore, PathBuf, PathBuf, PathBuf, PathBuf) {
    let (home, app) = (scratch(&format!("{tag}h")), scratch(&format!("{tag}a")));
    let folder = home.join("Projects/AI test");
    fs::create_dir_all(&folder).unwrap();
    let map = folder.join("AI test.md");
    fs::write(&map, "# Main\n- Apple\n").unwrap();
    let store = MapStore::default();
    store.allow(&map);
    (store, home, app, folder, map)
}

fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

fn run(store: &MapStore, app: &Path, home: &Path, map: &Path, tool: AiTool, confirmed: bool, typer: &dyn Typer) -> Result<RunOutcome, TermError> {
    run_tool(store, app, home, &s(map), tool, true, confirmed, typer)
}

#[test]
fn stale_session_id_rejected() {
    let dir = scratch("c1");
    let state = TerminalState::default();
    let mut cmd = CommandBuilder::new("/bin/sh");
    cmd.cwd(&dir);
    let session = spawn("s7".into(), dir.clone(), cmd, (80, 24), Box::new(|_| true), Box::new(|_| {})).unwrap();
    state.insert("main", Arc::new(session));
    assert!(session_for(&state, "main", "s7").is_ok());
    assert_eq!(session_for(&state, "main", "s6").err().unwrap().kind, "StaleSession");
    assert_eq!(session_for(&state, "other-window", "s7").err().unwrap().kind, "StaleSession", "another window's session is not reachable");
    stop_all(&state);
    assert_eq!(session_for(&state, "main", "s7").err().unwrap().kind, "StaleSession");
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn rejects_map_not_opened_by_yourmind() {
    let (_known, home, app, folder, map) = setup("c2");
    let store = MapStore::default(); // knows no map
    assert_eq!(map_folder(&store, &s(&map)).err().unwrap().kind, "NotAllowed");
    let typer = FakeTyper::new(false, app.clone());
    assert_eq!(run(&store, &app, &home, &map, AiTool::Codex, false, &typer).err().unwrap().kind, "NotAllowed");
    assert!(!typer.ran.get());
    // not a .md file, even when it is in a known folder
    let txt = folder.join("secret.txt");
    fs::write(&txt, "x").unwrap();
    assert_eq!(map_folder(&store, &s(&txt)).err().unwrap().kind, "NotMd");
    fs::remove_dir_all(&home).unwrap();
    fs::remove_dir_all(&app).unwrap();
}

#[test]
fn rejects_missing_folder() {
    let (store, home, app, folder, map) = setup("c3");
    assert_eq!(map_folder(&store, &s(&map)).unwrap(), folder);
    fs::remove_dir_all(&folder).unwrap();
    let e = map_folder(&store, &s(&map)).err().unwrap();
    assert_eq!(e.kind, "NoFolder");
    assert!(e.message.contains("no longer exists"));
    let typer = FakeTyper::new(false, app.clone());
    assert_eq!(run(&store, &app, &home, &map, AiTool::Codex, false, &typer).err().unwrap().kind, "NoFolder");
    assert!(!typer.ran.get());
    fs::remove_dir_all(&home).unwrap();
    fs::remove_dir_all(&app).unwrap();
}

#[test]
fn before_ai_backup_before_typing() {
    let (store, home, app, _folder, map) = setup("c4");
    let dir = crate::backups::backup_dir(&app, &map);
    let typer = FakeTyper::new(false, dir.clone());
    assert_eq!(run(&store, &app, &home, &map, AiTool::ClaudeCode, false, &typer).unwrap(), RunOutcome::Started);
    assert_eq!(*typer.typed.borrow(), vec!["claude --permission-mode manual".to_string()]);
    let seen = typer.seen_at_typing.borrow();
    assert_eq!(seen.len(), 1, "the backup existed when the command was typed: {seen:?}");
    assert!(seen[0].contains(" UTC before-ai"), "{seen:?}");
    assert!(seen[0].ends_with("=# Main\n- Apple\n"), "it holds the bytes on disk: {seen:?}");
    fs::remove_dir_all(&home).unwrap();
    fs::remove_dir_all(&app).unwrap();
}

#[cfg(unix)]
#[test]
fn failed_backup_blocks_tool_start() {
    use std::os::unix::fs::PermissionsExt;
    let (store, home, app, _folder, map) = setup("c5");
    fs::set_permissions(&app, fs::Permissions::from_mode(0o555)).unwrap(); // no backup folder can be made
    let typer = FakeTyper::new(false, app.clone());
    let r = run(&store, &app, &home, &map, AiTool::Codex, false, &typer);
    fs::set_permissions(&app, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(matches!(r.unwrap(), RunOutcome::BackupFailed { .. }));
    assert!(!typer.ran.get(), "nothing is typed when the backup failed");
    fs::remove_dir_all(&home).unwrap();
    fs::remove_dir_all(&app).unwrap();
}

#[test]
fn broad_folder_busy_and_missing_tool_type_nothing() {
    let (store, home, app, _folder, _map) = setup("c6");
    // a map straight in Documents needs a confirmation first, and makes no backup before it
    let docs = home.join("Documents");
    fs::create_dir_all(&docs).unwrap();
    let wide = docs.join("Fruit plan.md");
    fs::write(&wide, "# Fruit\n").unwrap();
    store.allow(&wide);
    let typer = FakeTyper::new(false, app.clone());
    let r = run(&store, &app, &home, &wide, AiTool::Antigravity, false, &typer).unwrap();
    assert!(matches!(r, RunOutcome::NeedsConfirmation { ref folder } if folder.ends_with("/Documents")));
    assert!(!typer.ran.get() && !app.join("backups").exists());
    assert_eq!(run(&store, &app, &home, &wide, AiTool::Antigravity, true, &typer).unwrap(), RunOutcome::Started);
    assert_eq!(*typer.typed.borrow(), vec!["agy".to_string()]);
    // something runs in front of the shell
    let busy = FakeTyper::new(true, app.clone());
    assert_eq!(run(&store, &app, &home, &wide, AiTool::Codex, true, &busy).unwrap(), RunOutcome::Busy);
    assert!(!busy.ran.get());
    // a tool that is not installed
    let none = FakeTyper::new(false, app.clone());
    assert_eq!(run_tool(&store, &app, &home, &s(&wide), AiTool::GeminiCli, false, true, &none).unwrap(), RunOutcome::NotFound);
    assert!(!none.ran.get());
    fs::remove_dir_all(&home).unwrap();
    fs::remove_dir_all(&app).unwrap();
}
