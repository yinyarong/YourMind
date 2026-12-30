// Plain file functions for map files: no Tauri types, so `cargo test` can try them alone.
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Map files larger than this are refused.
pub const MAX_BYTES: u64 = 10 * 1024 * 1024;

#[derive(Debug)]
pub enum FileError {
    NotFound,
    NotText,
    TooLarge,
    NoPermission,
    Io(String),
}

impl From<io::Error> for FileError {
    fn from(e: io::Error) -> Self {
        match e.kind() {
            io::ErrorKind::NotFound => FileError::NotFound,
            io::ErrorKind::PermissionDenied => FileError::NoPermission,
            _ => FileError::Io(e.to_string()),
        }
    }
}

/// What the disk says about a file. Time in nanoseconds since 1970; inode is 0 where there is none.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stat {
    pub exists: bool,
    pub size: u64,
    /// A string in JSON: the page cannot hold 19-digit numbers exactly.
    #[serde(serialize_with = "as_string")]
    pub mtime_ns: u128,
    pub inode: u64,
}

fn as_string<S: serde::Serializer>(v: &u128, s: S) -> Result<S::Ok, S::Error> {
    s.serialize_str(&v.to_string())
}

pub fn stat(path: &Path) -> Stat {
    match fs::metadata(path) {
        Ok(m) => {
            let mtime_ns = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            #[cfg(unix)]
            let inode = std::os::unix::fs::MetadataExt::ino(&m);
            #[cfg(not(unix))]
            let inode = 0;
            Stat { exists: true, size: m.len(), mtime_ns, inode }
        }
        Err(_) => Stat { exists: false, size: 0, mtime_ns: 0, inode: 0 },
    }
}

/// Reads a whole file as UTF-8 text. Never a lossy read: other bytes are `NotText`.
pub fn read_text(path: &Path) -> Result<String, FileError> {
    let len = fs::metadata(path)?.len();
    if len > MAX_BYTES {
        return Err(FileError::TooLarge);
    }
    let bytes = fs::read(path)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(FileError::TooLarge);
    }
    String::from_utf8(bytes).map_err(|_| FileError::NotText)
}

fn temp_name(target: &Path) -> PathBuf {
    let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let nanos = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    target.with_file_name(format!(".{name}.yourmind-{}-{nanos}.tmp", std::process::id()))
}

/// Writes `bytes` to a hidden temporary file next to the target, syncs it, copies the permissions
/// of the old file, then renames it over the target. `before_rename` lets a test make it fail.
pub fn write_atomic_with(
    path: &Path,
    bytes: &[u8],
    before_rename: &dyn Fn() -> io::Result<()>,
) -> Result<(), FileError> {
    // A symlinked map is written through: the link stays a link.
    let target = if path.exists() { fs::canonicalize(path)? } else { path.to_path_buf() };
    let tmp = temp_name(&target);
    let result = (|| -> io::Result<()> {
        let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        if let Ok(meta) = fs::metadata(&target) {
            fs::set_permissions(&tmp, meta.permissions())?;
        }
        before_rename()?;
        fs::rename(&tmp, &target)
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(())
}

pub fn write_atomic_bytes(path: &Path, bytes: &[u8]) -> Result<(), FileError> {
    write_atomic_with(path, bytes, &|| Ok(()))
}

pub fn write_atomic(path: &Path, text: &str) -> Result<(), FileError> {
    write_atomic_bytes(path, text.as_bytes())
}

#[derive(Debug, PartialEq)]
pub enum Cas {
    Saved,
    /// The disk no longer holds the text YourMind last read or wrote.
    ChangedOutside { text: String, stat: Stat },
    Missing,
}

/// Writes `new` only while the file still holds exactly `expected`.
pub fn compare_and_write(path: &Path, expected: &str, new: &str) -> Result<Cas, FileError> {
    let current = match read_text(path) {
        Ok(t) => t,
        Err(FileError::NotFound) => return Ok(Cas::Missing),
        Err(e) => return Err(e),
    };
    if current != expected {
        return Ok(Cas::ChangedOutside { text: current, stat: stat(path) });
    }
    write_atomic(path, new)?;
    Ok(Cas::Saved)
}

/// Removes hidden temporary files of `name` in `folder` that are older than a minute.
pub fn clean_stale_temps(folder: &Path, name: &str) {
    let prefix = format!(".{name}.yourmind-");
    let Ok(entries) = fs::read_dir(folder) else { return };
    for e in entries.flatten() {
        let file = e.file_name().to_string_lossy().into_owned();
        if !(file.starts_with(&prefix) && file.ends_with(".tmp")) {
            continue;
        }
        let old = e
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > Duration::from_secs(60));
        if old {
            let _ = fs::remove_file(e.path());
        }
    }
}
