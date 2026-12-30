// The terminal panel's Rust side: the user's shell on a pseudo-terminal, the four fixed AI tool commands,
// and the commands the page may call. Everything macOS-specific lives in `macos` (Windows would add a file).
pub mod commands;
#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(not(target_os = "macos"))]
#[path = "other.rs"]
pub mod macos;
pub mod session;
pub mod tools;

#[cfg(test)]
mod commands_tests;
#[cfg(all(test, target_os = "macos"))]
mod macos_tests;
#[cfg(test)]
mod session_tests;
#[cfg(test)]
mod tools_tests;
