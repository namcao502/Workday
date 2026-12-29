#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod actions;
mod auto_update;
mod autostart;
mod bridge;
mod confirms;
mod foreground;
mod links;
mod messages;
mod notify;
mod paths;
mod presence;
mod repo_update;
mod server;
mod settings;
mod text;
mod tray;
mod tray_icon;
mod update;
mod window;

use tauri::Manager;

fn main() {
    let is_start_minimized = std::env::args().any(|argument| argument == "--minimized");
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(
            |app, _arguments, _cwd| {
                window::show_window(app);
            },
        ))
        .setup(move |app| {
            let env = |name: &str| std::env::var(name).ok();
            let data_dir = paths::data_dir(&env);
            let port = paths::port(&data_dir, &env);
            let theme = paths::theme(&data_dir);
            let resource_dir = app.path().resource_dir().ok();
            app.manage(actions::new_app_state(data_dir, port, resource_dir));

            let handle = app.handle().clone();
            window::create_main_window(&handle, theme, is_start_minimized)?;
            tray::create(&handle)?;
            // Only the installed (release) app owns the Run value; a debug build from target/ must not take it over.
            if !cfg!(debug_assertions) {
                if let Ok(exe) = std::env::current_exe() {
                    // Failing to rewrite a stale Run value is not worth stopping the shell.
                    let _ = autostart::repair_autostart(&exe);
                }
            }
            tauri::async_runtime::spawn(auto_update::start(handle.clone()));
            tauri::async_runtime::spawn(actions::start(handle));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Workmate shell");
}
