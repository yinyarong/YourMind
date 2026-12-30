use crate::files_tests::scratch;
use crate::terminal::macos::*;
use std::collections::HashMap;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::process::Command;
use std::time::{Duration, Instant};

fn script(dir: &std::path::Path, name: &str, body: &str) -> String {
    let p = dir.join(name);
    fs::write(&p, format!("#!/bin/sh\n{body}\n")).unwrap();
    fs::set_permissions(&p, fs::Permissions::from_mode(0o755)).unwrap();
    p.to_string_lossy().into_owned()
}

#[test]
fn env_keeps_only_allowed_vars() {
    let mut env: HashMap<&str, &str> = HashMap::new();
    for (k, v) in [
        ("HOME", "/Users/x"),
        ("USER", "x"),
        ("CLAUDECODE", "1"),
        ("CLAUDE_CODE_ENTRYPOINT", "cli"),
        ("AWS_SECRET_ACCESS_KEY", "secret"),
        ("PATH", "/evil"),
        ("TERM", "dumb"),
        ("LC_ALL", "en_US.UTF-8"),
    ] {
        env.insert(k, v);
    }
    let out = allowed_env(|k| env.get(k).map(|v| v.to_string()), "/bin/zsh");
    let get = |k: &str| out.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str());
    assert_eq!(get("HOME"), Some("/Users/x"));
    assert_eq!(get("USER"), Some("x"));
    assert_eq!(get("CLAUDECODE"), None);
    assert_eq!(get("CLAUDE_CODE_ENTRYPOINT"), None);
    assert_eq!(get("AWS_SECRET_ACCESS_KEY"), None);
    assert_eq!(get("PATH"), Some("/usr/bin:/bin:/usr/sbin:/sbin"));
    assert_eq!(get("TERM"), Some("xterm-256color"));
    assert_eq!(get("COLORTERM"), Some("truecolor"));
    assert_eq!(get("SHELL"), Some("/bin/zsh"));
    assert_eq!(get("LC_ALL"), Some("en_US.UTF-8"));
    assert_eq!(get("LANG"), None, "a set locale is kept, none is invented");
}

#[test]
fn lang_falls_back_to_utf8() {
    let out = allowed_env(|_| None, "/bin/zsh");
    assert!(out.contains(&("LANG".to_string(), "en_US.UTF-8".to_string())));
    let out = allowed_env(|k| (k == "LANG").then(|| "de_DE.UTF-8".to_string()), "/bin/zsh");
    let langs: Vec<_> = out.iter().filter(|(k, _)| k == "LANG").collect();
    assert_eq!(langs, vec![&("LANG".to_string(), "de_DE.UTF-8".to_string())]);
}

#[test]
fn shell_from_account_listed_in_etc_shells() {
    let list = "# comment\n/bin/bash\n/bin/zsh\n  /opt/homebrew/bin/fish  \n";
    assert_eq!(choose_shell(Some("/opt/homebrew/bin/fish".into()), list), "/opt/homebrew/bin/fish");
    assert_eq!(choose_shell(Some("/bin/bash".into()), list), "/bin/bash");
    assert_eq!(choose_shell(Some("/tmp/evil".into()), list), "/bin/zsh", "an unlisted shell is not used");
    assert_eq!(choose_shell(None, list), "/bin/zsh");
    assert_eq!(choose_shell(Some("/bin/bash".into()), ""), "/bin/zsh");
    assert!(["/bin/zsh", "/bin/bash", "/bin/sh"].iter().any(|s| *s == account_shell()) || account_shell().starts_with('/'));
}

#[test]
fn refuses_to_start_as_root() {
    assert!(check_not_root(0).is_err());
    assert!(check_not_root(501).is_ok());
    assert!(check_not_root(0).unwrap_err().contains("administrator"));
}

#[test]
fn parses_path_between_markers() {
    assert_eq!(parse_marked("noise\n__YM_START__/a:/b__YM_END__\nmore"), Some("/a:/b".to_string()));
    assert_eq!(parse_marked("__YM_START____YM_END__"), Some(String::new()));
    assert_eq!(parse_marked("no markers at all"), None);
    assert_eq!(parse_marked("__YM_START__/a but no end"), None);
    let dir = scratch("mac1");
    // a shell whose start-up prints a greeting before the answer
    let sh = script(&dir, "greeter", "echo 'Welcome back!'; printf '__YM_START__%s__YM_END__' '/x/bin:/y/bin'");
    assert_eq!(login_path(&sh, Duration::from_secs(5)), Some("/x/bin:/y/bin".to_string()));
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn login_path_times_out() {
    let dir = scratch("mac2");
    let sh = script(&dir, "slow", "sleep 4261");
    let t = Instant::now();
    assert_eq!(login_path(&sh, Duration::from_millis(400)), None);
    assert!(t.elapsed() < Duration::from_secs(3), "took {:?}", t.elapsed());
    let left = Command::new("pgrep").args(["-f", "sleep 4261"]).output().unwrap();
    assert!(left.stdout.is_empty(), "the probe's process group must be killed");
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn stop_leaves_no_processes() {
    use std::os::unix::process::CommandExt;
    let child = Command::new("/bin/sh").args(["-c", "sleep 4271 & sleep 4272; true"]).process_group(0).spawn().unwrap();
    let pid = child.id() as i32;
    std::thread::sleep(Duration::from_millis(300));
    let running = Command::new("pgrep").args(["-f", "sleep 427[12]"]).output().unwrap();
    assert!(!running.stdout.is_empty(), "the test needs its sleeps running");
    stop_tree(pid, Some(pid));
    std::thread::sleep(Duration::from_millis(300));
    let left = Command::new("pgrep").args(["-f", "sleep 427[12]"]).output().unwrap();
    assert!(left.stdout.is_empty(), "left over: {}", std::str::from_utf8(&left.stdout).unwrap_or_default());
    let mut child = child;
    let _ = child.wait();
}
