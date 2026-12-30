// One terminal session: the user's shell on a native pseudo-terminal. Output is read by one thread and
// sent to the page by another (merged, at most 128 KB every 8 ms, and never more than 1 MB that the page
// has not yet drawn); input goes through a queue and a writer thread, so no command ever waits on the shell.
use super::macos;
use tauri::ipc::{Channel, InvokeResponseBody};
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const READ_SIZE: usize = 65536;
const SEND_MAX: usize = 131072;
const SEND_EVERY: Duration = Duration::from_millis(8);
/// Output that the page has been sent but not yet drawn: Rust stops sending above this.
const UNACKED_MAX: usize = 1_048_576;
const QUIET: Duration = Duration::from_millis(300);
const READY_WAIT: Duration = Duration::from_secs(5);
/// How long a child may take to exit after its output has ended.
#[cfg(not(test))]
const EXIT_GRACE: Duration = Duration::from_secs(10);
#[cfg(test)]
const EXIT_GRACE: Duration = Duration::from_millis(500);

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum TypeOutcome {
    Typed,
    /// A program runs in front of the shell.
    Busy,
    /// The shell did not become quiet within 5 s.
    NotReady,
}

/// What the "start a tool" step needs from a session (a fake one stands in for it in tests).
pub trait Typer {
    fn is_busy(&self) -> bool;
    /// Types `text` and Return, when the shell itself is in front and has been quiet for 300 ms (waits up to 5 s).
    fn type_when_ready(&self, text: &str) -> TypeOutcome;
}

/// Sends output to the page as raw bytes (not a JSON list of numbers); xterm decodes the UTF-8 itself.
pub fn raw_sink(channel: Channel<InvokeResponseBody>) -> Box<dyn FnMut(Vec<u8>) -> bool + Send> {
    Box::new(move |bytes| channel.send(InvokeResponseBody::Raw(bytes)).is_ok())
}

pub struct TermSession {
    pub id: String,
    pub folder: std::path::PathBuf,
    master: Mutex<Box<dyn MasterPty + Send>>,
    child: Arc<Mutex<Box<dyn Child + Send + Sync>>>,
    input: Sender<Vec<u8>>,
    shell_pid: i32,
    last_output: Arc<Mutex<Instant>>,
    unacked: Arc<AtomicUsize>,
    stopped: AtomicBool,
}

/// Starts `cmd` on a new pseudo-terminal. `sink` gets the output bytes (return false to stop); `on_exit` the exit code.
pub fn spawn(
    id: String,
    folder: std::path::PathBuf,
    cmd: CommandBuilder,
    size: (u16, u16),
    mut sink: Box<dyn FnMut(Vec<u8>) -> bool + Send>,
    on_exit: Box<dyn FnOnce(i32) + Send>,
) -> Result<TermSession, String> {
    let pair = native_pty_system()
        .openpty(PtySize { cols: size.0, rows: size.1, pixel_width: 0, pixel_height: 0 })
        .map_err(|e| e.to_string())?;
    let child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    drop(pair.slave);
    let shell_pid = child.process_id().unwrap_or(0) as i32;
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let mut writer = pair.master.take_writer().map_err(|e| e.to_string())?;

    let (input, queue) = channel::<Vec<u8>>();
    std::thread::spawn(move || {
        while let Ok(bytes) = queue.recv() {
            if writer.write_all(&bytes).is_err() || writer.flush().is_err() {
                break;
            }
        }
    });

    let child = Arc::new(Mutex::new(child));
    let pending = Arc::new(Mutex::new(Vec::<u8>::new()));
    let done = Arc::new(AtomicBool::new(false));
    let last_output = Arc::new(Mutex::new(Instant::now()));
    let unacked = Arc::new(AtomicUsize::new(0));
    {
        let (pending, done, last_output) = (pending.clone(), done.clone(), last_output.clone());
        std::thread::spawn(move || {
            let mut buf = vec![0u8; READ_SIZE];
            loop {
                while pending.lock().unwrap().len() > UNACKED_MAX {
                    std::thread::sleep(Duration::from_millis(2));
                }
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        *last_output.lock().unwrap() = Instant::now();
                        pending.lock().unwrap().extend_from_slice(&buf[..n]);
                    }
                }
            }
            done.store(true, Ordering::Relaxed);
        });
    }
    {
        let (child, unacked) = (child.clone(), unacked.clone());
        let (pending_end, done_end) = (pending.clone(), done.clone());
        std::thread::spawn(move || loop {
            std::thread::sleep(SEND_EVERY);
            if unacked.load(Ordering::Relaxed) > UNACKED_MAX {
                continue;
            }
            let chunk: Vec<u8> = {
                let mut p = pending.lock().unwrap();
                let n = p.len().min(SEND_MAX);
                p.drain(..n).collect()
            };
            if chunk.is_empty() {
                if done.load(Ordering::Relaxed) {
                    break;
                }
                continue;
            }
            unacked.fetch_add(chunk.len(), Ordering::Relaxed);
            if !sink(chunk) {
                return;
            }
        });
        // The exit code goes on its own channel once the output has ended.
        std::thread::spawn(move || {
            // The wait for the exit code starts when the output has ended, not when the shell started:
            // a shell that runs for an hour is not "ended".
            let mut output_ended: Option<Instant> = None;
            let code = loop {
                if let Ok(Some(status)) = child.lock().unwrap().try_wait() {
                    break status.exit_code() as i32;
                }
                if done_end.load(Ordering::Relaxed) && output_ended.get_or_insert_with(Instant::now).elapsed() > EXIT_GRACE {
                    break -1;
                }
                std::thread::sleep(Duration::from_millis(20));
            };
            // Tell the page only after the last output has been sent (or the sender gave up).
            let waited = Instant::now();
            while !(done_end.load(Ordering::Relaxed) && pending_end.lock().unwrap().is_empty()) && waited.elapsed() < Duration::from_secs(3) {
                std::thread::sleep(Duration::from_millis(10));
            }
            on_exit(code);
        });
    }
    Ok(TermSession {
        id,
        folder,
        master: Mutex::new(pair.master),
        child,
        input,
        shell_pid,
        last_output,
        unacked,
        stopped: AtomicBool::new(false),
    })
}

impl TermSession {
    pub fn write(&self, bytes: Vec<u8>) {
        let _ = self.input.send(bytes);
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        let _ = self.master.lock().unwrap().resize(PtySize { cols, rows, pixel_width: 0, pixel_height: 0 });
    }

    /// The page reports `n` bytes drawn.
    pub fn ack(&self, n: usize) {
        let _ = self.unacked.try_update(Ordering::Relaxed, Ordering::Relaxed, |v| Some(v.saturating_sub(n)));
    }

    /// Stops the shell and everything in front of it (SIGHUP, then SIGKILL after 250 ms). Safe to call twice.
    pub fn stop(&self) {
        if self.stopped.swap(true, Ordering::SeqCst) {
            return;
        }
        let foreground = self.master.lock().unwrap().process_group_leader();
        macos::stop_tree(self.shell_pid, foreground);
        let _ = self.child.lock().unwrap().wait();
    }
}

impl Typer for TermSession {
    /// Busy = the foreground process group is not the shell's own.
    fn is_busy(&self) -> bool {
        self.master.lock().unwrap().process_group_leader().map(|g| g != self.shell_pid).unwrap_or(false)
    }

    fn type_when_ready(&self, text: &str) -> TypeOutcome {
        let start = Instant::now();
        loop {
            if self.is_busy() {
                return TypeOutcome::Busy;
            }
            if self.last_output.lock().unwrap().elapsed() >= QUIET {
                let mut line = text.as_bytes().to_vec();
                line.push(b'\r');
                self.write(line);
                return TypeOutcome::Typed;
            }
            if start.elapsed() > READY_WAIT {
                return TypeOutcome::NotReady;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

impl Drop for TermSession {
    fn drop(&mut self) {
        self.stop();
    }
}
