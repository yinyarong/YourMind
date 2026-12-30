// The terminal on a system other than macOS: not there yet. The same functions as macos.rs, all refusing.
use portable_pty::CommandBuilder;
use std::path::Path;
use std::time::Duration;

const NOT_YET: &str = "Only on Mac for now";

pub fn euid() -> u32 {
    1
}
pub fn check_not_root(_euid: u32) -> Result<(), String> {
    Err(NOT_YET.into())
}
pub fn account_shell() -> String {
    String::new()
}
pub fn shell_command(_shell: &str, _folder: &Path) -> CommandBuilder {
    CommandBuilder::new_default_prog()
}
pub fn login_path(_shell: &str, _timeout: Duration) -> Option<String> {
    None
}
pub fn stop_tree(_shell_pid: i32, _foreground: Option<i32>) {}
