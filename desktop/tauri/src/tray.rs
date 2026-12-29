use tauri::menu::{CheckMenuItem, MenuBuilder, MenuEvent, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::actions::{self, AppState};
use crate::autostart::{is_autostart_enabled, set_autostart};
use crate::server::source::ServerSource;
use crate::text::dialog_title;
use crate::window::show_window;

pub const TRAY_ID: &str = "main";

const ID_OPEN: &str = "open";
const ID_AUTOSTART: &str = "autostart";
const ID_BUILD: &str = "build";
const ID_AUTO_RESTART: &str = "auto-restart";
const ID_UPDATE: &str = "update";
const ID_QUIT: &str = "quit";

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let state = app.state::<AppState>();
    let text = &state.text;
    let autostart_item = CheckMenuItem::with_id(
        app,
        ID_AUTOSTART,
        &text.start_with_windows,
        true,
        is_autostart_enabled(),
        None::<&str>,
    )?;
    // Only a repo has anything to build; a bundled server just restarts.
    let build_item = if matches!(state.server_source, Some(ServerSource::Repo { .. })) {
        Some(MenuItem::with_id(
            app,
            ID_BUILD,
            &text.build_and_restart,
            true,
            None::<&str>,
        )?)
    } else {
        None
    };
    let auto_restart_item = CheckMenuItem::with_id(
        app,
        ID_AUTO_RESTART,
        &text.auto_restart_server,
        true,
        state.is_auto_restart_enabled(),
        None::<&str>,
    )?;
    let mut menu_builder = MenuBuilder::new(app)
        .text(ID_OPEN, &text.open_workmate)
        .item(&autostart_item);
    if let Some(item) = &build_item {
        menu_builder = menu_builder.item(item);
    }
    let menu = menu_builder
        .item(&auto_restart_item)
        .text(ID_UPDATE, &text.update_app)
        .item(&PredefinedMenuItem::separator(app)?)
        .text(ID_QUIT, &text.quit)
        .build()?;

    // The menu has no "opening" event; the ticks are refreshed after each toggle and when the pointer enters the icon.
    let refresh = {
        let (autostart_item, auto_restart_item) =
            (autostart_item.clone(), auto_restart_item.clone());
        let handle = app.clone();
        move || {
            let _ = autostart_item.set_checked(is_autostart_enabled());
            let is_enabled = handle.state::<AppState>().is_auto_restart_enabled();
            let _ = auto_restart_item.set_checked(is_enabled);
        }
    };
    let refresh_on_menu = refresh.clone();
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Workmate")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| {
            handle_menu_event(app, &event);
            refresh_on_menu();
            crate::tray_icon::refresh(app);
        })
        .on_tray_icon_event(move |tray, event| match event {
            TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => show_window(tray.app_handle()),
            TrayIconEvent::Enter { .. } => {
                refresh();
                crate::tray_icon::refresh(tray.app_handle());
            }
            _ => {}
        });
    builder = builder.icon(crate::tray_icon::current_tray_icon());
    builder.build(app)?;
    crate::tray_icon::watch_taskbar_theme(app.clone());

    // Disabled while a restart runs, so a second one cannot start on top of it.
    let _ = state.busy_listener.set(Box::new(move |is_busy| {
        if let Some(item) = &build_item {
            let _ = item.set_enabled(!is_busy);
        }
    }));
    Ok(())
}

fn handle_menu_event(app: &AppHandle, event: &MenuEvent) {
    match event.id().as_ref() {
        ID_OPEN => show_window(app),
        ID_AUTOSTART => {
            if let Ok(exe) = std::env::current_exe() {
                // A failed registry write leaves the tick as it was; there is nothing to tell the user.
                let _ = set_autostart(!is_autostart_enabled(), &exe);
            }
        }
        ID_AUTO_RESTART => actions::toggle_auto_restart(app),
        ID_BUILD => {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move { build_and_restart(&handle).await });
        }
        ID_UPDATE => {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move { actions::update_app(&handle).await });
        }
        ID_QUIT => actions::quit(app),
        _ => {}
    }
}

async fn build_and_restart(app: &AppHandle) {
    let state = app.state::<AppState>();
    let text = &state.text;
    if state
        .is_server_busy
        .load(std::sync::atomic::Ordering::SeqCst)
    {
        return;
    }
    let is_confirmed = crate::bridge::confirm(
        app,
        &dialog_title(&text.build_and_restart),
        &text.build_and_restart_confirm,
        &text.build_and_restart_action,
        Some(&text.cancel),
    )
    .await;
    if is_confirmed {
        actions::restart_server(app, true).await;
    }
}
