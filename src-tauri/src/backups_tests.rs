use crate::backups::*;
use crate::files_tests::scratch;
use std::fs;
use std::path::Path;
use std::time::{Duration, UNIX_EPOCH};

#[test]
fn backup_keeps_newest_20_per_map() {
    let app = scratch("bk");
    let a = backup_dir(&app, Path::new("/maps/Fruit.md"));
    let b = backup_dir(&app, Path::new("/other/Fruit.md"));
    assert_ne!(a, b, "same name in another folder gets its own backup folder");
    write_backup(&b, "before-reload", b"other map", UNIX_EPOCH + Duration::from_secs(1_700_000_000)).unwrap();
    for i in 0..30u64 {
        // the 3 backups of the same second get -2, -3
        let t = UNIX_EPOCH + Duration::from_secs(1_700_000_000 + i / 3);
        write_backup(&a, "before-reload", format!("v{i}").as_bytes(), t).unwrap();
    }
    write_last_saved(&a, "last").unwrap();
    let mut names: Vec<String> = fs::read_dir(&a).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    names.retain(|n| n != LAST_SAVED);
    assert_eq!(names.len(), 20);
    // the newest are kept: v10..v29
    let texts: Vec<String> = names.iter().map(|n| fs::read_to_string(a.join(n)).unwrap()).collect();
    for i in 10..30 {
        assert!(texts.contains(&format!("v{i}")), "v{i} must be kept");
    }
    assert!(!texts.contains(&"v9".to_string()));
    assert_eq!(fs::read_to_string(newest(&a).unwrap()).unwrap(), "v29");
    assert_eq!(fs::read_dir(&b).unwrap().count(), 1, "another map's backups are untouched");
    assert_eq!(read_last_saved(&a).as_deref(), Some("last"));
    fs::remove_dir_all(&app).unwrap();
}

#[test]
fn last_saved_copy_written() {
    let app = scratch("ls");
    let d = backup_dir(&app, Path::new("/maps/x.md"));
    assert_eq!(read_last_saved(&d), None);
    write_last_saved(&d, "one").unwrap();
    write_last_saved(&d, "two").unwrap();
    assert_eq!(read_last_saved(&d).as_deref(), Some("two"));
    fs::remove_dir_all(&app).unwrap();
}

#[test]
fn stamp_and_hash_stable() {
    assert_eq!(fnv1a(""), 0x811c9dc5);
    assert_eq!(fnv1a("a"), 0xe40c292c);
    assert_eq!(utc_stamp(UNIX_EPOCH), "1970-01-01 00-00-00");
    assert_eq!(utc_stamp(UNIX_EPOCH + Duration::from_secs(1_700_000_000)), "2023-11-14 22-13-20");
    assert_eq!(utc_stamp(UNIX_EPOCH + Duration::from_secs(1_709_164_799)), "2024-02-28 23-59-59");
    assert_eq!(utc_stamp(UNIX_EPOCH + Duration::from_secs(1_709_164_800)), "2024-02-29 00-00-00");
    let d = backup_dir(Path::new("/app"), Path::new("/maps/Fruit plan.md"));
    assert_eq!(d, backup_dir(Path::new("/app"), Path::new("/maps/Fruit plan.md")));
    assert!(d.to_string_lossy().contains("/backups/Fruit plan-"));
}

#[test]
fn prune_keeps_newest_before_ai() {
    let app = scratch("pai");
    let d = backup_dir(&app, Path::new("/maps/ai.md"));
    let at = |i: u64| UNIX_EPOCH + Duration::from_secs(1_700_000_000 + i);
    write_backup(&d, "before-ai", b"restore point", at(0)).unwrap();
    for i in 1..=30u64 {
        write_backup(&d, "before-reload", format!("r{i}").as_bytes(), at(i)).unwrap();
    }
    let names: Vec<String> = fs::read_dir(&d).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    let ai: Vec<&String> = names.iter().filter(|n| n.contains("before-ai")).collect();
    assert_eq!(ai.len(), 1, "the newest before-ai survives 30 later backups");
    assert_eq!(fs::read_to_string(d.join(ai[0])).unwrap(), "restore point");
    assert_eq!(names.len(), 21, "20 others plus the protected one");
    // a second before-ai becomes the protected one; the first may now go
    write_backup(&d, "before-ai", b"second", at(40)).unwrap();
    for i in 41..=70u64 {
        write_backup(&d, "before-reload", b"x", at(i)).unwrap();
    }
    let texts: Vec<String> = fs::read_dir(&d).unwrap().flatten().map(|e| fs::read_to_string(e.path()).unwrap()).collect();
    assert!(texts.contains(&"second".to_string()));
    assert!(!texts.contains(&"restore point".to_string()));
    fs::remove_dir_all(&app).unwrap();
}
