mod backups;
#[cfg(test)]
mod backups_tests;
mod files;
mod maps;
mod terminal;
#[cfg(test)]
mod maps_tests;
#[cfg(test)]
mod files_tests;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(maps::MapStore::default())
        .manage(terminal::commands::TerminalState::default())
        .invoke_handler(tauri::generate_handler![
            maps::pick_map_to_open,
            maps::pick_map_to_save,
            maps::read_map,
            maps::save_map,
            maps::replace_map,
            maps::backup_text,
            maps::stat_map,
            maps::last_saved_copy,
            maps::last_map,
            maps::show_backups,
            terminal::commands::terminal_start,
            terminal::commands::terminal_write,
            terminal::commands::terminal_resize,
            terminal::commands::terminal_ack,
            terminal::commands::terminal_status,
            terminal::commands::terminal_stop,
            terminal::commands::terminal_run_tool,
            terminal::commands::list_ai_tools
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            use tauri::Manager;
            let state = app.state::<terminal::commands::TerminalState>();
            match event {
                // No shell and no tool stays behind when the app quits or a window goes.
                tauri::RunEvent::Exit => terminal::commands::stop_all(&state),
                tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } => {
                    terminal::commands::stop_window(&state, &label)
                }
                _ => {}
            }
        });
}
