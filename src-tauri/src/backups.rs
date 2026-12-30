// Backups of map files, kept outside the map's folder (so AI tools do not see them).
// Layout: <app data>/backups/<name>-<8 hex of FNV-1a over the full path>/<UTC stamp> UTC <reason>.md
use crate::files::{read_text, write_atomic, write_atomic_bytes, FileError};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const KEEP: usize = 20;
pub const LAST_SAVED: &str = "last-saved.md";

/// FNV-1a, 32 bits (own code, no crate).
pub fn fnv1a(s: &str) -> u32 {
    let mut h: u32 = 0x811c9dc5;
    for b in s.bytes() {
        h ^= b as u32;
        h = h.wrapping_mul(0x01000193);
    }
    h
}

/// "yyyy-mm-dd HH-MM-SS" in UTC.
pub fn utc_stamp(t: SystemTime) -> String {
    let secs = t.duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) as i64;
    let (days, rem) = (secs.div_euclid(86400), secs.rem_euclid(86400));
    // Civil date from days since 1970 (Howard Hinnant's algorithm).
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02} {:02}-{:02}-{:02}", rem / 3600, rem % 3600 / 60, rem % 60)
}

pub fn backup_dir(app_data: &Path, map_path: &Path) -> PathBuf {
    let stem = map_path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "map".into());
    let hash = fnv1a(&map_path.to_string_lossy());
    app_data.join("backups").join(format!("{stem}-{hash:08x}"))
}

/// Writes one backup (never overwriting an earlier one) and keeps the newest `KEEP`.
pub fn write_backup(dir: &Path, reason: &str, bytes: &[u8], now: SystemTime) -> Result<PathBuf, FileError> {
    fs::create_dir_all(dir)?;
    let stamp = format!("{} UTC {reason}", utc_stamp(now));
    let mut path = dir.join(format!("{stamp}.md"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{stamp}-{n}.md"));
        n += 1;
    }
    write_atomic_bytes(&path, bytes)?;
    prune(dir, KEEP);
    Ok(path)
}

/// Sort key of a backup file name: its time stamp, then the repeat number.
fn order_key(name: &str) -> (String, u32) {
    let stamp = name.chars().take(19).collect::<String>();
    let seq = name
        .strip_suffix(".md")
        .and_then(|s| s.rsplit_once('-'))
        .and_then(|(_, n)| n.parse::<u32>().ok())
        .filter(|_| name.chars().filter(|c| *c == '-').count() > 4)
        .unwrap_or(1);
    (stamp, seq)
}

/// Deletes the oldest backups so at most `keep` remain (`last-saved.md` is not counted).
/// The newest `before-ai` backup (the restore point of an AI session) is never deleted and does not count.
pub fn prune(dir: &Path, keep: usize) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    let mut names: Vec<String> = entries
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.ends_with(".md") && n != LAST_SAVED)
        .collect();
    names.sort_by_key(|n| order_key(n));
    if let Some(i) = names.iter().rposition(|n| n.contains(" UTC before-ai")) {
        names.remove(i);
    }
    let extra = names.len().saturating_sub(keep);
    for n in names.into_iter().take(extra) {
        let _ = fs::remove_file(dir.join(n));
    }
}

pub fn write_last_saved(dir: &Path, text: &str) -> Result<(), FileError> {
    fs::create_dir_all(dir)?;
    write_atomic(&dir.join(LAST_SAVED), text)
}

pub fn read_last_saved(dir: &Path) -> Option<String> {
    read_text(&dir.join(LAST_SAVED)).ok()
}

/// The newest backup file, if any.
pub fn newest(dir: &Path) -> Option<PathBuf> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.ends_with(".md") && n != LAST_SAVED)
        .collect();
    names.sort_by_key(|n| order_key(n));
    names.pop().map(|n| dir.join(n))
}
