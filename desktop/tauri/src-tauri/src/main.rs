#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod api;
mod vault;

use api::{Backend, LiveEvent, Snapshot};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::UpdaterExt;

#[derive(Default)]
struct LiveTask(std::sync::Mutex<Option<tauri::async_runtime::JoinHandle<()>>>);

impl LiveTask {
    fn stop(&self) -> Result<(), String> {
        if let Some(task) = self.0.lock().map_err(|_| "Canal ocupado.")?.take() { task.abort(); }
        Ok(())
    }
}

fn cache(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir().map(|p| p.join("snapshot.dpapi"))
        .map_err(|_| "Pasta de cache indisponível.".into())
}

/// Alfinete: mantem a janela por cima de qualquer outra (navegador, abas, etc).
#[tauri::command]
fn pin_window(window: tauri::WebviewWindow, on: bool) -> Result<bool, String> {
    window.set_always_on_top(on).map_err(|e| e.to_string())?;
    Ok(on)
}

#[tauri::command]
fn saved_account() -> Result<Option<String>, String> {
    Ok(vault::saved()?.map(|(email, _)| email))
}

#[tauri::command]
async fn sign_in(state: State<'_, Backend>, email: String, password: String, remember: bool) -> Result<String, String> {
    state.authenticate(email, password, false, remember).await
}

#[tauri::command]
async fn resume(state: State<'_, Backend>) -> Result<String, String> {
    let (email, refresh) = vault::saved()?.ok_or_else(|| "Nenhuma sessão lembrada.".to_string())?;
    state.authenticate(email, refresh, true, true).await
}

#[tauri::command]
async fn snapshot(state: State<'_, Backend>, app: AppHandle) -> Result<Snapshot, String> {
    state.snapshot(&cache(&app)?).await
}

/// Último dado salvo no PC (abre na hora, sem esperar a rede).
#[tauri::command]
fn cached_snapshot(app: AppHandle) -> Option<Snapshot> {
    let (email, _) = vault::saved().ok()??;
    vault::read_cache(&cache(&app).ok()?, &email)
}

#[tauri::command]
async fn match_room(state: State<'_, Backend>, id: String) -> Result<serde_json::Value, String> {
    let id = uuid::Uuid::parse_str(&id).map_err(|_| "Partida inválida.")?;
    state.room(id).await
}

#[tauri::command]
async fn watch_match(state: State<'_, Backend>, id: String) -> Result<(), String> {
    let id = uuid::Uuid::parse_str(&id).map_err(|_| "Partida inválida.")?;
    state.watch(id).await
}

#[tauri::command]
async fn room_streams(state: State<'_, Backend>, id: String, request: bool) -> Result<serde_json::Value, String> {
    let id = uuid::Uuid::parse_str(&id).map_err(|_| "Partida inválida.")?;
    state.streams(id, request).await
}

#[tauri::command]
async fn add_elite(state: State<'_, Backend>, address: String, note: String) -> Result<(), String> {
    state.add_elite(&address, &note).await
}

#[tauri::command]
async fn remove_elite(state: State<'_, Backend>, address: String) -> Result<(), String> {
    state.remove_elite(&address).await
}

#[tauri::command]
async fn sign_out(state: State<'_, Backend>, app: AppHandle) -> Result<(), String> {
    app.state::<LiveTask>().stop()?;
    state.sign_out(&cache(&app)?).await
}

#[tauri::command]
async fn live_board(state: State<'_, Backend>) -> Result<serde_json::Value, String> {
    state.live_board().await
}

#[tauri::command]
async fn integrity_detail(state: State<'_, Backend>, id: String) -> Result<serde_json::Value, String> {
    let id = uuid::Uuid::parse_str(&id).map_err(|_| "Partida inválida.")?;
    state.integrity(id).await
}

#[tauri::command]
async fn team_odd_profiles(state: State<'_, Backend>) -> Result<serde_json::Value, String> {
    state.team_odd_profiles().await
}

#[tauri::command]
async fn deepweb_board(state: State<'_, Backend>) -> Result<serde_json::Value, String> {
    state.deepweb_board().await
}

#[tauri::command]
fn start_events(app: AppHandle, channel: tauri::ipc::Channel<LiveEvent>) -> Result<(), String> {
    let state = app.state::<LiveTask>();
    let worker = app.clone();
    let mut slot = state.0.lock().map_err(|_| "Canal ocupado.")?;
    if let Some(task) = slot.take() { task.abort(); }
    *slot = Some(tauri::async_runtime::spawn(async move {
        loop {
            let state = worker.state::<Backend>();
            if state.events(&channel).await.is_err() && channel.send(LiveEvent::Offline).is_err() { break; }
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
        }
    }));
    Ok(())
}

#[tauri::command]
fn stop_events(state: State<'_, LiveTask>) -> Result<(), String> {
    state.stop()
}

#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    if !app.config().plugins.0.contains_key("updater") { return Ok(None); }
    let updater = app.updater().map_err(|_| "Atualizador indisponível.")?;
    updater.check().await.map(|update| update.map(|u| u.version))
        .map_err(|_| "Não foi possível consultar a atualização.".into())
}

#[tauri::command]
async fn apply_update(app: AppHandle) -> Result<(), String> {
    if !app.config().plugins.0.contains_key("updater") {
        return Err("Esta build não tem um canal de atualização.".into());
    }
    let updater = app.updater().map_err(|_| "Atualizador indisponível.")?;
    let update = updater.check().await.map_err(|_| "Não foi possível consultar a atualização.")?
        .ok_or_else(|| "O app está atualizado.".to_string())?;
    update.download_and_install(|_, _| {}, || {}).await
        .map_err(|_| "Não foi possível validar ou instalar a atualização.")?;
    app.restart();
}


fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") { let _ = w.unminimize(); let _ = w.show(); let _ = w.set_focus(); }
}

/// Inicia com o Windows (escondido, só o ícone na bandeja) e fica rodando em segundo plano.
fn tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{CheckMenuItem, Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri_plugin_autostart::ManagerExt;
    let off = app.path().app_local_data_dir().map(|p| p.join("no-autostart")).ok();
    let wanted = off.as_ref().map_or(true, |f| !f.exists());
    let auto = app.autolaunch();
    if wanted && !auto.is_enabled().unwrap_or(false) { let _ = auto.enable(); }
    let open = MenuItem::with_id(app, "open", "Abrir 7x", true, None::<&str>)?;
    let update = MenuItem::with_id(app, "update", "Buscar atualização", true, None::<&str>)?;
    let start = CheckMenuItem::with_id(app, "autostart", "Iniciar com o Windows", true, wanted, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &update, &start, &quit])?;
    let update2 = update.clone();
    let start2 = start.clone();
    TrayIconBuilder::with_id("7x")
        .icon(app.default_window_icon().cloned().expect("ícone"))
        .tooltip("7x Intelligence")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, e| match e.id.as_ref() {
            "open" => show_main(app),
            "update" => {
                let handle = app.clone();
                let item = update2.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = item.set_text("Verificando atualização…");
                    let _ = item.set_enabled(false);
                    let res: Result<(), ()> = async {
                        if !handle.config().plugins.0.contains_key("updater") { return Ok(()); }
                        let updater = handle.updater().map_err(|_| ())?;
                        if let Some(u) = updater.check().await.map_err(|_| ())? {
                            let _ = item.set_text(format!("Atualizando para {}…", u.version));
                            u.download_and_install(|_, _| {}, || {}).await.map_err(|_| ())?;
                            handle.restart();
                        }
                        Ok(())
                    }.await;
                    let _ = item.set_text(if res.is_ok() { "Já está na última versão" } else { "Erro ao verificar" });
                    let _ = item.set_enabled(true);
                    tokio::time::sleep(std::time::Duration::from_secs(4)).await;
                    let _ = item.set_text("Buscar atualização");
                });
            }
            "quit" => app.exit(0),
            "autostart" => {
                let on = start2.is_checked().unwrap_or(true);
                let auto = app.autolaunch();
                let _ = if on { auto.enable() } else { auto.disable() };
                if let Ok(dir) = app.path().app_local_data_dir() {
                    let f = dir.join("no-autostart");
                    if on { let _ = std::fs::remove_file(f); } else { let _ = std::fs::create_dir_all(&dir); let _ = std::fs::write(f, b""); }
                }
            }
            _ => {}
        })
        .on_tray_icon_event(|t, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { show_main(t.app_handle()); }
        })
        .build(app)?;
    Ok(())
}

fn main() {
    let context = tauri::generate_context!();
    let signed_channel = context.config().plugins.0.contains_key("updater");
    let app = tauri::Builder::default()
        .manage(Backend::new())
        .manage(LiveTask::default())
        .invoke_handler(tauri::generate_handler![pin_window, saved_account, sign_in, resume, snapshot, cached_snapshot, match_room, watch_match, room_streams, add_elite, remove_elite, sign_out, live_board, integrity_detail, team_odd_profiles, deepweb_board, start_events, stop_events, check_update, apply_update]);
    let app = if signed_channel { app.plugin(tauri_plugin_updater::Builder::new().build()) } else { app };
    let app = app.plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .on_window_event(|w, e| if let tauri::WindowEvent::CloseRequested { api, .. } = e { api.prevent_close(); let _ = w.hide(); })
        .setup(move |app| {
        tray(app)?;
        if !std::env::args().any(|a| a == "--hidden") { show_main(app.handle()); }
        Ok(())
    });
    app.run(context)
        .expect("Não foi possível abrir o 7x Intelligence");
}
