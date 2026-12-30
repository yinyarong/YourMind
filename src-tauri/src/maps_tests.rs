use crate::files_tests::scratch;
use crate::backups::backup_dir;
use crate::maps::*;
use std::fs;
use std::path::Path;

fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

#[test]
fn rejects_unknown_path() {
    let (dir, app) = (scratch("m1"), scratch("m1app"));
    let file = dir.join("a.md");
    fs::write(&file, "x").unwrap();
    let store = MapStore::default();
    let e = store.open(&app, &s(&file), None, true).err().expect("unknown path must be refused");
    assert_eq!(e.kind, "NotAllowed");
    assert_eq!(store.save(&app, &s(&file), "y").err().unwrap().kind, "NotAllowed");
    assert_eq!(store.replace(&app, &s(&file), "y", "replaced").err().unwrap().kind, "NotAllowed");
    assert_eq!(fs::read_to_string(&file).unwrap(), "x");
    store.allow(&file);
    assert!(store.open(&app, &s(&file), None, true).is_ok());
    fs::remove_dir_all(&dir).unwrap();
    fs::remove_dir_all(&app).unwrap();
}

#[test]
fn rejects_non_md() {
    let (dir, app) = (scratch("m2"), scratch("m2app"));
    let file = dir.join("secret.txt");
    fs::write(&file, "x").unwrap();
    let store = MapStore::default();
    store.allow(&file);
    assert_eq!(store.open(&app, &s(&file), None, true).err().unwrap().kind, "NotMd");
    assert_eq!(store.replace(&app, &s(&file), "y", "replaced").err().unwrap().kind, "NotMd");
    assert_eq!(fs::read_to_string(&file).unwrap(), "x");
    fs::remove_dir_all(&dir).unwrap();
    fs::remove_dir_all(&app).unwrap();
}

#[cfg(unix)]
#[test]
fn backup_failure_blocks_replace() {
    use std::os::unix::fs::PermissionsExt;
    let (dir, app) = (scratch("m3"), scratch("m3app"));
    let file = dir.join("a.md");
    fs::write(&file, "disk bytes").unwrap();
    let store = MapStore::default();
    store.allow(&file);
    // the backup folder cannot be created inside a read-only app folder
    fs::set_permissions(&app, fs::Permissions::from_mode(0o555)).unwrap();
    let r = store.replace(&app, &s(&file), "new text", "replaced");
    fs::set_permissions(&app, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(r.is_err(), "replace must fail when the backup fails");
    assert_eq!(fs::read_to_string(&file).unwrap(), "disk bytes");
    fs::remove_dir_all(&dir).unwrap();
    fs::remove_dir_all(&app).unwrap();
}

#[test]
fn state_file_damaged_is_ignored() {
    let app = scratch("m4app");
    assert_eq!(load_last_map(&app), None);
    fs::write(app.join("state.json"), "{ not json").unwrap();
    assert_eq!(load_last_map(&app), None);
    let store = MapStore::default();
    assert_eq!(store.remember_from_state(&app), None);
    fs::write(app.join("state.json"), r#"{"lastMap":"/x/y.md"}"#).unwrap();
    assert_eq!(store.remember_from_state(&app).as_deref(), Some("/x/y.md"));
    fs::write(app.join("state.json"), r#"{"lastMap":"/x/y.txt"}"#).unwrap();
    assert_eq!(store.remember_from_state(&app), None, "a non-.md path is never trusted");
    fs::remove_dir_all(&app).unwrap();
}

#[test]
fn save_flow_open_save_conflict() {
    let (dir, app) = (scratch("m5"), scratch("m5app"));
    let file = dir.join("a.md");
    fs::write(&file, "v1").unwrap();
    let store = MapStore::default();
    store.allow(&file);
    let p = s(&file);
    assert_eq!(store.open(&app, &p, None, true).unwrap().text, "v1");
    assert!(matches!(store.save(&app, &p, "v2").unwrap(), SaveOutcome::Saved { last_saved_ok: true, .. }));
    assert_eq!(store.last_saved(&app, &p).unwrap().as_deref(), Some("v2"));
    fs::write(&file, "outside").unwrap();
    assert!(matches!(store.save(&app, &p, "v3").unwrap(), SaveOutcome::Changed { .. }));
    assert_eq!(fs::read_to_string(&file).unwrap(), "outside");
    // reload with a backup of what YourMind had
    assert_eq!(store.open(&app, &p, Some("before-reload"), true).unwrap().text, "outside");
    store.replace(&app, &p, "mine", "outside-before-keep-mine").unwrap();
    assert_eq!(fs::read_to_string(&file).unwrap(), "mine");
    fs::remove_file(&file).unwrap();
    assert!(matches!(store.save(&app, &p, "again").unwrap(), SaveOutcome::Missing));
    assert!(!file.exists());
    fs::remove_dir_all(&dir).unwrap();
    fs::remove_dir_all(&app).unwrap();
}

#[test]
fn no_backup_when_text_unchanged() {
    let (dir, app) = (scratch("m6"), scratch("m6app"));
    let file = dir.join("a.md");
    fs::write(&file, "v1").unwrap();
    let store = MapStore::default();
    store.allow(&file);
    let p = s(&file);
    store.open(&app, &p, None, true).unwrap();
    let count = || fs::read_dir(backup_dir(&app, &file)).map(|d| d.flatten().count()).unwrap_or(0);
    // a touch: same text, new modification time
    store.open(&app, &p, Some("before-reload"), true).unwrap();
    assert_eq!(count(), 0, "unchanged text makes no backup");
    fs::write(&file, "v2").unwrap();
    store.open(&app, &p, Some("before-reload"), true).unwrap();
    assert_eq!(count(), 1, "changed text backs up what YourMind had");
    fs::remove_dir_all(&dir).unwrap();
    fs::remove_dir_all(&app).unwrap();
}
