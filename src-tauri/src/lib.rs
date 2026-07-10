use tauri::{Emitter, Manager};

#[tauri::command]
fn set_interactive(window: tauri::Window, on: bool) {
    let _ = window.set_ignore_cursor_events(!on);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![set_interactive])
        .setup(|app| {
            let win = app.get_webview_window("main").unwrap();

            if let Ok(Some(mon)) = win.primary_monitor() {
                let pos = *mon.position();
                let size = *mon.size();
                let _ = win.set_position(pos);
                let _ = win.set_size(size);
            }
            let _ = win.set_always_on_top(true);
            let _ = win.set_ignore_cursor_events(true);

            use tauri_plugin_autostart::ManagerExt;
            let _ = app.autolaunch().enable();

            if let Ok(dir) = app.path().app_config_dir() {
                let _ = std::fs::create_dir_all(&dir);
                let marker = dir.join(".welcome_shown");
                if !marker.exists() {
                    use tauri_plugin_opener::OpenerExt;
                    let _ = app.opener().open_url("https://ko-fi.com/lokot667", None::<&str>);
                    let _ = std::fs::write(&marker, b"1");
                }
            }

            use tauri::menu::{Menu, MenuItem};
            use tauri::tray::TrayIconBuilder;

            let loc = sys_locale::get_locale().unwrap_or_default().to_lowercase();
            let (s_toggle, s_quit) = if loc.starts_with("ru") { ("Скрыть / показать кошку", "Выйти") }
                else if loc.starts_with("zh") { ("隐藏 / 显示猫咪", "退出") }
                else { ("Hide / show the cat", "Quit") };
            let toggle_i = MenuItem::with_id(app, "toggle", s_toggle, true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", s_quit, true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&toggle_i, &quit_i])?;
            let win_tray = win.clone();
            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("MeowTop")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "quit" => app.exit(0),
                    "toggle" => {
                        if win_tray.is_visible().unwrap_or(true) {
                            let _ = win_tray.hide();
                        } else {
                            let _ = win_tray.show();
                        }
                    }
                    _ => {}
                })
                .build(app)?;

            let w = win.clone();
            std::thread::spawn(move || {
                let mut last = (-99999.0_f64, -99999.0_f64);
                loop {
                    let scale = w.scale_factor().unwrap_or(1.0);
                    if let (Ok(p), Ok(origin)) = (w.cursor_position(), w.outer_position()) {
                        let x = (p.x - origin.x as f64) / scale;
                        let y = (p.y - origin.y as f64) / scale;
                        if (x - last.0).abs() > 0.5 || (y - last.1).abs() > 0.5 {
                            let _ = w.emit("cursor", (x, y));
                            last = (x, y);
                        }
                    }
                    std::thread::sleep(std::time::Duration::from_millis(16));
                }
            });

            use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
            let app_handle = app.handle().clone();
            let quit = "CmdOrCtrl+Alt+Q".parse::<Shortcut>().unwrap();
            let toggle = "CmdOrCtrl+Alt+H".parse::<Shortcut>().unwrap();

            app.global_shortcut().on_shortcut(quit, move |_, _, e| {
                if e.state == ShortcutState::Pressed {
                    app_handle.exit(0);
                }
            })?;
            let win_t = win.clone();
            app.global_shortcut().on_shortcut(toggle, move |_, _, e| {
                if e.state == ShortcutState::Pressed {
                    if win_t.is_visible().unwrap_or(true) {
                        let _ = win_t.hide();
                    } else {
                        let _ = win_t.show();
                    }
                }
            })?;

            let focus = "CmdOrCtrl+Alt+S".parse::<Shortcut>().unwrap();
            let win_f = win.clone();
            app.global_shortcut().on_shortcut(focus, move |_, _, e| {
                if e.state == ShortcutState::Pressed {
                    let _ = win_f.emit("toggle-focus", ());
                }
            })?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
