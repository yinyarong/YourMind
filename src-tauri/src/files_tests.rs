use crate::files::*;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

/// A fresh folder under the system temp folder; the caller removes it with `fs::remove_dir_all`.
pub fn scratch(tag: &str) -> PathBuf {
    let nanos = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_nanos();
    let dir = std::env::temp_dir().join(format!("yourmind-test-{tag}-{}-{nanos}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn atomic_write_never_shows_half_file() {
    let dir = scratch("atomic");
    let file = dir.join("m.md");
    let a = "A".repeat(200_000);
    let b = "B".repeat(150_000);
    write_atomic(&file, &a).unwrap();
    let stop = Arc::new(AtomicBool::new(false));
    let (s2, f2, a2, b2) = (stop.clone(), file.clone(), a.clone(), b.clone());
    let reader = std::thread::spawn(move || {
        let mut reads = 0;
        while !s2.load(Ordering::Relaxed) {
            let t = read_text(&f2).expect("the file must always be readable");
            assert!(t == a2 || t == b2, "half file of {} bytes", t.len());
            reads += 1;
        }
        reads
    });
    for i in 0..1000 {
        write_atomic(&file, if i % 2 == 0 { &b } else { &a }).unwrap();
    }
    stop.store(true, Ordering::Relaxed);
    assert!(reader.join().unwrap() > 0);
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn failed_write_keeps_original() {
    let dir = scratch("failed");
    let file = dir.join("m.md");
    fs::write(&file, "original").unwrap();
    let r = write_atomic_with(&file, b"new text", &|| Err(std::io::Error::other("disk full")));
    assert!(r.is_err());
    assert_eq!(fs::read_to_string(&file).unwrap(), "original");
    let left: Vec<_> = fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name()).collect();
    assert_eq!(left.len(), 1, "temporary file must be removed: {left:?}");
    fs::remove_dir_all(&dir).unwrap();
}

#[cfg(unix)]
#[test]
fn write_keeps_permissions() {
    use std::os::unix::fs::PermissionsExt;
    let dir = scratch("perm");
    let file = dir.join("m.md");
    fs::write(&file, "x").unwrap();
    fs::set_permissions(&file, fs::Permissions::from_mode(0o640)).unwrap();
    write_atomic(&file, "y").unwrap();
    assert_eq!(fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o640);
    fs::remove_dir_all(&dir).unwrap();
}

#[cfg(unix)]
#[test]
fn write_through_symlink_updates_target() {
    let dir = scratch("link");
    let real = dir.join("real.md");
    let link = dir.join("link.md");
    fs::write(&real, "old").unwrap();
    std::os::unix::fs::symlink(&real, &link).unwrap();
    write_atomic(&link, "new").unwrap();
    assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
    assert_eq!(fs::read_to_string(&real).unwrap(), "new");
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn compare_and_write_refuses_outside_change() {
    let dir = scratch("cas1");
    let file = dir.join("m.md");
    fs::write(&file, "changed by another program").unwrap();
    match compare_and_write(&file, "what we read", "our text").unwrap() {
        Cas::ChangedOutside { text, stat } => {
            assert_eq!(text, "changed by another program");
            assert!(stat.exists);
        }
        other => panic!("expected ChangedOutside, got {other:?}"),
    }
    assert_eq!(fs::read_to_string(&file).unwrap(), "changed by another program");
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn compare_and_write_saves_when_unchanged() {
    let dir = scratch("cas2");
    let file = dir.join("m.md");
    fs::write(&file, "what we read").unwrap();
    assert_eq!(compare_and_write(&file, "what we read", "our text").unwrap(), Cas::Saved);
    assert_eq!(fs::read_to_string(&file).unwrap(), "our text");
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn missing_file_not_recreated() {
    let dir = scratch("missing");
    let file = dir.join("gone.md");
    assert_eq!(compare_and_write(&file, "x", "y").unwrap(), Cas::Missing);
    assert!(!file.exists());
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn invalid_utf8_is_not_text() {
    let dir = scratch("utf8");
    let file = dir.join("m.md");
    fs::write(&file, [0x66u8, 0xff, 0xfe, 0x6f]).unwrap();
    assert!(matches!(read_text(&file), Err(FileError::NotText)));
    assert!(matches!(compare_and_write(&file, "x", "y"), Err(FileError::NotText)));
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn too_large_is_refused() {
    let dir = scratch("large");
    let file = dir.join("m.md");
    fs::write(&file, vec![b'a'; (MAX_BYTES + 1) as usize]).unwrap();
    assert!(matches!(read_text(&file), Err(FileError::TooLarge)));
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn stat_sees_same_size_rewrite() {
    let dir = scratch("stat");
    let file = dir.join("m.md");
    fs::write(&file, "aaaa").unwrap();
    let before = stat(&file);
    std::thread::sleep(Duration::from_millis(20));
    fs::write(&file, "bbbb").unwrap();
    let after = stat(&file);
    assert_eq!(before.size, after.size);
    assert_ne!(before.mtime_ns, after.mtime_ns);
    assert!(!stat(&dir.join("nope.md")).exists);
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn stale_temp_files_cleaned() {
    let dir = scratch("stale");
    let old = dir.join(".m.md.yourmind-1-2.tmp");
    let fresh = dir.join(".m.md.yourmind-3-4.tmp");
    let other = dir.join(".other.md.yourmind-1-2.tmp");
    for f in [&old, &fresh, &other] {
        fs::write(f, "x").unwrap();
    }
    let f = fs::OpenOptions::new().write(true).open(&old).unwrap();
    f.set_modified(SystemTime::now() - Duration::from_secs(120)).unwrap();
    clean_stale_temps(&dir, "m.md");
    assert!(!old.exists());
    assert!(fresh.exists());
    assert!(other.exists());
    fs::remove_dir_all(&dir).unwrap();
}
