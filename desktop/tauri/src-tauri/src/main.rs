#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod api;
mod vault;

use api::{Backend, Snapshot};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::UpdaterExt;

fn cache(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir().map(|p| p.join("snapshot.dpapi"))
        .map_err(|_| "Pasta de cache indisponível.".into())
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
async fn sign_out(state: State<'_, Backend>, app: AppHandle) -> Result<(), String> {
    state.sign_out(&cache(&app)?).await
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
    let updater = app.updater().map_err(|_| "Atualizador indisponível.")?;
    let update = updater.check().await.map_err(|_| "Não foi possível consultar a atualização.")?
        .ok_or_else(|| "O app está atualizado.".to_string())?;
    update.download_and_install(|_, _| {}, || {}).await
        .map_err(|_| "Não foi possível validar ou instalar a atualização.")?;
    app.restart();
}

fn main() {
    tauri::Builder::default()
        .manage(Backend::new())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![saved_account, sign_in, resume, snapshot, match_room, watch_match, room_streams, add_elite, sign_out, check_update, apply_update])
        .run(tauri::generate_context!())
        .expect("Não foi possível abrir o 7x Intelligence");
}
