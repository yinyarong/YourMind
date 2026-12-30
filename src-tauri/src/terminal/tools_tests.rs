use crate::files_tests::scratch;
use crate::terminal::tools::*;
use std::fs;
use std::os::unix::fs::PermissionsExt;

#[test]
fn rejects_unknown_tool_id() {
    assert_eq!(serde_json::from_str::<AiTool>("\"claude\"").unwrap(), AiTool::ClaudeCode);
    assert_eq!(serde_json::from_str::<AiTool>("\"gemini\"").unwrap(), AiTool::GeminiCli);
    for bad in ["\"rm\"", "\"claude --x\"", "\"\"", "\"Claude\"", "\"bash\"", "1"] {
        assert!(serde_json::from_str::<AiTool>(bad).is_err(), "{bad} must be refused");
    }
    for t in AiTool::ALL {
        assert_eq!(serde_json::to_string(&t).unwrap(), format!("\"{}\"", t.id()));
    }
}

#[test]
fn tool_commands_are_fixed() {
    assert_eq!(AiTool::ClaudeCode.command_line(), "claude --permission-mode manual");
    assert_eq!(AiTool::Antigravity.command_line(), "agy");
    assert_eq!(AiTool::Codex.command_line(), "codex --sandbox read-only --ask-for-approval on-request");
    assert_eq!(AiTool::GeminiCli.command_line(), "gemini --approval-mode default");
    assert_eq!(AiTool::ClaudeCode.label(), "Claude Code");
}

fn make_exe(dir: &std::path::Path, name: &str, mode: u32) {
    let p = dir.join(name);
    fs::write(&p, "#!/bin/sh\n").unwrap();
    fs::set_permissions(&p, fs::Permissions::from_mode(mode)).unwrap();
}

#[test]
fn finds_tools_on_path_and_fallback() {
    let (a, b) = (scratch("t1a"), scratch("t1b"));
    make_exe(&a, "claude", 0o755);
    make_exe(&a, "codex", 0o644); // not executable
    make_exe(&b, "codex", 0o755);
    fs::create_dir(b.join("gemini")).unwrap(); // a folder is not a program
    let (path, fallback) = (vec![a.clone()], vec![b.clone()]);
    assert_eq!(find_program("claude", &path, &fallback), Some(a.join("claude")));
    assert_eq!(find_program("codex", &path, &fallback), Some(b.join("codex")), "falls back when the PATH one is not executable");
    assert_eq!(find_program("gemini", &path, &fallback), None);
    assert_eq!(find_program("agy", &path, &fallback), None);
    fs::remove_dir_all(&a).unwrap();
    fs::remove_dir_all(&b).unwrap();
}

#[test]
fn classifies_broad_folders() {
    let home = scratch("t2home");
    for d in ["Desktop", "Documents", "Downloads", "Library/Mobile Documents/com~apple~CloudDocs", "Documents/AI test", "Projects"] {
        fs::create_dir_all(home.join(d)).unwrap();
    }
    assert_eq!(classify_folder(&home, &home), FolderKind::Broad);
    for d in ["Desktop", "Documents", "Downloads", "Library/Mobile Documents/com~apple~CloudDocs"] {
        assert_eq!(classify_folder(&home.join(d), &home), FolderKind::Broad, "{d}");
    }
    assert_eq!(classify_folder(std::path::Path::new("/"), &home), FolderKind::Broad);
    assert_eq!(classify_folder(&home.join("Documents/AI test"), &home), FolderKind::Normal);
    assert_eq!(classify_folder(&home.join("Projects"), &home), FolderKind::Normal);
    // a link to Documents is as broad as Documents itself
    std::os::unix::fs::symlink(home.join("Documents"), home.join("Projects/docs")).unwrap();
    assert_eq!(classify_folder(&home.join("Projects/docs"), &home), FolderKind::Broad);
    fs::remove_dir_all(&home).unwrap();
}
