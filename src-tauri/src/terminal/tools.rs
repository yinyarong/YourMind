// The four AI tools YourMind can start, and how. The page only ever sends a tool id; the command that
// is typed into the shell is fixed here (U2: each tool starts in its "ask before edits" mode where it has one).
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum AiTool {
    #[serde(rename = "claude")]
    ClaudeCode,
    #[serde(rename = "agy")]
    Antigravity,
    #[serde(rename = "codex")]
    Codex,
    #[serde(rename = "gemini")]
    GeminiCli,
}

impl AiTool {
    pub const ALL: [AiTool; 4] = [AiTool::ClaudeCode, AiTool::Antigravity, AiTool::Codex, AiTool::GeminiCli];

    pub fn id(self) -> &'static str {
        match self {
            AiTool::ClaudeCode => "claude",
            AiTool::Antigravity => "agy",
            AiTool::Codex => "codex",
            AiTool::GeminiCli => "gemini",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            AiTool::ClaudeCode => "Claude Code",
            AiTool::Antigravity => "Antigravity",
            AiTool::Codex => "Codex",
            AiTool::GeminiCli => "Gemini CLI",
        }
    }

    /// The program's file name, searched on the login shell's PATH.
    pub fn program(self) -> &'static str {
        self.id()
    }

    /// The exact line typed into the shell. Antigravity has no flag for its asking mode: it follows its own setting.
    pub fn command_line(self) -> &'static str {
        match self {
            AiTool::ClaudeCode => "claude --permission-mode manual",
            AiTool::Antigravity => "agy",
            AiTool::Codex => "codex --sandbox read-only --ask-for-approval on-request",
            AiTool::GeminiCli => "gemini --approval-mode default",
        }
    }
}

/// An executable file called `name` in one of `path_dirs`, else in one of `fallback_dirs`.
pub fn find_program(name: &str, path_dirs: &[PathBuf], fallback_dirs: &[PathBuf]) -> Option<PathBuf> {
    path_dirs.iter().chain(fallback_dirs.iter()).map(|d| d.join(name)).find(|p| is_executable(p))
}

fn is_executable(p: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    p.metadata().map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0).unwrap_or(false)
}

#[derive(Debug, PartialEq, Eq)]
pub enum FolderKind {
    Normal,
    /// A folder that holds much more than one map: a tool would see all of it.
    Broad,
}

/// Home, Desktop, Documents, Downloads, the top of iCloud Drive and `/` are broad (links are resolved first).
pub fn classify_folder(folder: &Path, home: &Path) -> FolderKind {
    let real = |p: &Path| p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
    let f = real(folder);
    let broad = [
        PathBuf::from("/"),
        home.to_path_buf(),
        home.join("Desktop"),
        home.join("Documents"),
        home.join("Downloads"),
        home.join("Library/Mobile Documents/com~apple~CloudDocs"),
    ];
    if broad.iter().any(|b| real(b) == f) {
        FolderKind::Broad
    } else {
        FolderKind::Normal
    }
}
