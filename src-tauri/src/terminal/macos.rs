// Everything about the terminal that is specific to macOS: the account's shell, the environment, the
// login PATH probe and the stop sequence. (Windows later gets its own file with the same functions.)
use portable_pty::CommandBuilder;
use std::ffi::CStr;
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

pub fn euid() -> u32 {
    unsafe { libc::geteuid() }
}

/// The terminal never runs with the rights of the system administrator.
pub fn check_not_root(euid: u32) -> Result<(), String> {
    if euid == 0 {
        Err("The terminal does not run as the system administrator.".into())
    } else {
        Ok(())
    }
}

/// The shell of the account record, used only when `shells` (the text of /etc/shells) lists it; else /bin/zsh.
pub fn choose_shell(from_account: Option<String>, shells: &str) -> String {
    match from_account {
        Some(s) if shells.lines().any(|l| l.trim() == s) => s,
        _ => "/bin/zsh".to_string(),
    }
}

pub fn account_shell() -> String {
    let from_account = unsafe {
        let pw = libc::getpwuid(libc::getuid());
        if pw.is_null() || (*pw).pw_shell.is_null() {
            None
        } else {
            CStr::from_ptr((*pw).pw_shell).to_str().ok().map(String::from)
        }
    };
    choose_shell(from_account, &std::fs::read_to_string("/etc/shells").unwrap_or_default())
}

const KEPT: [&str; 9] = ["HOME", "USER", "LOGNAME", "TMPDIR", "SSH_AUTH_SOCK", "__CF_USER_TEXT_ENCODING", "LANG", "LC_ALL", "LC_CTYPE"];

/// The environment of the shell: an allow-list taken from `get`, plus fixed values. Nothing else is passed on
/// (a YourMind started from Claude Code would pass CLAUDECODE, and Claude Code refuses to start inside it).
pub fn allowed_env(get: impl Fn(&str) -> Option<String>, shell: &str) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for k in KEPT {
        if let Some(v) = get(k) {
            out.push((k.to_string(), v));
        }
    }
    if !out.iter().any(|(k, _)| k == "LANG" || k == "LC_ALL" || k == "LC_CTYPE") {
        out.push(("LANG".into(), "en_US.UTF-8".into())); // a Finder-started app has no locale
    }
    out.push(("SHELL".into(), shell.into()));
    out.push(("PATH".into(), "/usr/bin:/bin:/usr/sbin:/sbin".into()));
    out.push(("TERM".into(), "xterm-256color".into()));
    out.push(("COLORTERM".into(), "truecolor".into()));
    out
}

/// The account's shell as a login shell (argv[0] starts with "-"), in `folder`, with the allow-listed environment.
pub fn shell_command(shell: &str, folder: &Path) -> CommandBuilder {
    let mut cmd = CommandBuilder::new_default_prog();
    cmd.env_clear();
    for (k, v) in allowed_env(|k| std::env::var(k).ok(), shell) {
        cmd.env(k, v);
    }
    cmd.cwd(folder);
    cmd
}

const START: &str = "__YM_START__";
const END: &str = "__YM_END__";

/// The text between the markers (the shell's start-up files may print anything around it).
pub fn parse_marked(text: &str) -> Option<String> {
    let a = text.find(START)? + START.len();
    let b = a + text[a..].find(END)?;
    Some(text[a..b].to_string())
}

/// The PATH of the user's login shell. The shell runs with no input, its own process group, and is killed after `timeout`.
pub fn login_path(shell: &str, timeout: Duration) -> Option<String> {
    use std::os::unix::process::CommandExt;
    let mut cmd = Command::new(shell);
    cmd.args(["-ilc", &format!("printf '{START}%s{END}' \"$PATH\"")])
        .env_clear()
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .process_group(0);
    for (k, v) in allowed_env(|k| std::env::var(k).ok(), shell) {
        cmd.env(k, v);
    }
    let mut child = cmd.spawn().ok()?;
    let mut out = child.stdout.take()?;
    let reader = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = out.read_to_string(&mut s);
        s
    });
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() < timeout => std::thread::sleep(Duration::from_millis(10)),
            _ => {
                unsafe { libc::killpg(child.id() as i32, libc::SIGKILL) };
                let _ = child.wait();
                break;
            }
        }
    }
    parse_marked(&reader.join().ok()?)
}

fn alive(pid: i32) -> bool {
    unsafe { libc::kill(pid, 0) == 0 }
}

/// The stop sequence: SIGHUP to the foreground process group and the shell, up to 250 ms, then SIGKILL.
pub fn stop_tree(shell_pid: i32, foreground: Option<i32>) {
    let group = foreground.filter(|g| *g > 1);
    unsafe {
        if let Some(g) = group {
            libc::killpg(g, libc::SIGHUP);
        }
        libc::kill(shell_pid, libc::SIGHUP);
    }
    let start = Instant::now();
    while start.elapsed() < Duration::from_millis(250) && alive(shell_pid) {
        std::thread::sleep(Duration::from_millis(10));
    }
    unsafe {
        if let Some(g) = group {
            libc::killpg(g, libc::SIGKILL);
        }
        libc::kill(shell_pid, libc::SIGKILL);
    }
}
