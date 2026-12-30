// Sessions run /bin/sh in temporary folders (never the user's own login shell).
use crate::files_tests::scratch;
use crate::terminal::session::*;
use portable_pty::CommandBuilder;
use std::fs;
use std::sync::mpsc::{channel, Receiver};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The text of some output bytes (an unfinished character at the end is left out).
fn text_of(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(s) => s.to_string(),
        Err(e) => std::str::from_utf8(&bytes[..e.valid_up_to()]).unwrap_or_default().to_string(),
    }
}

fn start(folder: &std::path::Path) -> (TermSession, Arc<Mutex<Vec<u8>>>, Receiver<i32>) {
    let mut cmd = CommandBuilder::new("/bin/sh");
    cmd.env_clear();
    cmd.env("LANG", "en_US.UTF-8");
    cmd.env("PS1", "$ ");
    cmd.env("PATH", "/usr/bin:/bin");
    cmd.cwd(folder);
    let out = Arc::new(Mutex::new(Vec::new()));
    let (o2, (tx, rx)) = (out.clone(), channel());
    let s = spawn(
        "test".into(),
        folder.to_path_buf(),
        cmd,
        (80, 24),
        Box::new(move |b| {
            o2.lock().unwrap().extend(b);
            true
        }),
        Box::new(move |code| {
            let _ = tx.send(code);
        }),
    )
    .unwrap();
    (s, out, rx)
}

fn wait_for(out: &Arc<Mutex<Vec<u8>>>, needle: &str) -> String {
    let start = Instant::now();
    loop {
        let text = text_of(&out.lock().unwrap());
        if text.contains(needle) {
            return text;
        }
        assert!(start.elapsed() < Duration::from_secs(8), "waited for {needle:?}, got {text:?}");
        std::thread::sleep(Duration::from_millis(25));
    }
}

fn wait_until(what: &str, mut f: impl FnMut() -> bool) {
    let start = Instant::now();
    while !f() {
        assert!(start.elapsed() < Duration::from_secs(8), "timed out: {what}");
        std::thread::sleep(Duration::from_millis(25));
    }
}

#[test]
fn pty_starts_in_folder_and_echoes_cjk() {
    let dir = scratch("s1").join("AI 测试 it's $x;y");
    fs::create_dir_all(&dir).unwrap();
    let (s, out, _rx) = start(&dir);
    s.write("pwd; echo 思维导图 ✅ ok\r".as_bytes().to_vec());
    let text = wait_for(&out, "ok\r\n");
    assert!(text.contains("AI 测试 it's $x;y"), "pwd output missing in {text:?}");
    assert!(text.contains("思维导图 ✅ ok"), "CJK output missing in {text:?}");
    s.stop();
    fs::remove_dir_all(dir.parent().unwrap()).unwrap();
}

#[test]
fn pty_resize_reaches_child() {
    let dir = scratch("s2");
    let (s, out, _rx) = start(&dir);
    s.write(b"stty size\r".to_vec());
    wait_for(&out, "24 80");
    s.resize(132, 40);
    s.write(b"stty size\r".to_vec());
    wait_for(&out, "40 132");
    s.stop();
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn busy_while_program_runs() {
    let dir = scratch("s3");
    let (s, out, rx) = start(&dir);
    wait_for(&out, "$ ");
    assert!(!s.is_busy(), "an idle shell is not busy");
    s.write(b"sleep 4291\r".to_vec());
    wait_until("busy", || s.is_busy());
    s.write(vec![3]); // Ctrl+C
    wait_until("idle again", || !s.is_busy());
    s.write(b"exit 7\r".to_vec());
    assert_eq!(rx.recv_timeout(Duration::from_secs(8)).unwrap(), 7, "the exit code arrives on its own channel");
    s.stop();
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn run_tool_refused_while_busy() {
    let dir = scratch("s4");
    let (s, out, _rx) = start(&dir);
    wait_for(&out, "$ ");
    s.write(b"sleep 4292\r".to_vec());
    wait_until("busy", || s.is_busy());
    assert_eq!(s.type_when_ready("echo should-not-run"), TypeOutcome::Busy);
    std::thread::sleep(Duration::from_millis(300));
    assert!(!text_of(&out.lock().unwrap()).contains("should-not-run"));
    s.write(vec![3]);
    wait_until("idle again", || !s.is_busy());
    assert_eq!(s.type_when_ready("echo typed-now"), TypeOutcome::Typed);
    wait_for(&out, "typed-now\r\n");
    s.stop();
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn flow_waits_for_acknowledgements() {
    let dir = scratch("s5");
    let (s, out, _rx) = start(&dir);
    wait_for(&out, "$ ");
    s.write(b"yes | head -c 3000000; echo END-OF-FLOOD\r".to_vec());
    std::thread::sleep(Duration::from_millis(1500));
    let got = out.lock().unwrap().len();
    assert!(got <= 1_048_576 + 131072, "sent {got} bytes without any acknowledgement");
    assert!(got > 0);
    // acknowledging lets the rest through
    wait_until("flood finished", || {
        s.ack(out.lock().unwrap().len());
        text_of(&out.lock().unwrap()).contains("END-OF-FLOOD\r\n")
    });
    s.stop();
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_long_running_shell_is_not_reported_as_ended() {
    let dir = scratch("s6");
    let (s, out, rx) = start(&dir);
    wait_for(&out, "$ ");
    // runs longer than the grace for a child whose output has ended (0.5 s in tests)
    s.write(b"sleep 1.5; exit 3\r".to_vec());
    assert_eq!(rx.recv_timeout(Duration::from_secs(8)).unwrap(), 3);
    s.stop();
    fs::remove_dir_all(&dir).unwrap();
}
