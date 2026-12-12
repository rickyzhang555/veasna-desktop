//! Quick Drop (PROTOCOL §6.5): files and folders to own devices and contacts on this network.

use crate::settings::Settings;
use crate::{App, Res};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, State};
use veasna_core::quickdrop::{DropInfo, Nearby, QdEvent, QuickDrop};

/// Where taken drops go: the folder the person chose, else "Veasna Quick Drop" in Downloads.
pub fn folder(s: &Settings, data: &Path) -> PathBuf {
    if !s.drop_folder.trim().is_empty() {
        return PathBuf::from(s.drop_folder.trim());
    }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"));
    match home {
        Some(h) => PathBuf::from(h).join("Downloads").join("Veasna Quick Drop"),
        None => data.join("Quick Drop"),
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct NearbyView {
    device_hex: String,
    root_hex: String,
    device_name: String,
    own: bool,
}

impl From<Nearby> for NearbyView {
    fn from(n: Nearby) -> Self {
        Self { device_hex: n.device_hex, root_hex: n.root_hex, device_name: n.device_name, own: n.own }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct DropView {
    id: String,
    incoming: bool,
    own: bool,
    root_hex: String,
    device_name: String,
    names: Vec<String>,
    files: u32,
    total: u64,
    state: String,
    reason: String,
    saved_to: Vec<String>,
    at_ms: i64,
}

impl From<DropInfo> for DropView {
    fn from(d: DropInfo) -> Self {
        Self {
            id: d.id,
            incoming: d.incoming,
            own: d.own,
            root_hex: d.root_hex,
            device_name: d.device_name,
            names: d.names,
            files: d.files,
            total: d.total,
            state: d.state,
            reason: d.reason,
            saved_to: d.saved_to,
            at_ms: d.at_ms,
        }
    }
}

/// One Quick Drop change for the window (`drop` events).
#[derive(Clone, Debug, Serialize)]
struct DropEvent {
    /// `devices`, `offer`, `progress` or `finished`.
    kind: &'static str,
    id: String,
    done: u64,
    total: u64,
    drop: Option<DropView>,
}

/// Passes Quick Drop events to the window, and tells the person about a contact's drop while
/// the window is in the background.
pub fn forward(app: &AppHandle, q: &QuickDrop) {
    let mut rx = q.subscribe();
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let ev = match rx.recv().await {
                Ok(ev) => ev,
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(_) => break,
            };
            let out = match ev {
                QdEvent::Devices => {
                    DropEvent { kind: "devices", id: String::new(), done: 0, total: 0, drop: None }
                }
                QdEvent::Offer(d) => {
                    crate::drop_alert(&handle, &d.device_name);
                    DropEvent {
                        kind: "offer",
                        id: d.id.clone(),
                        done: 0,
                        total: d.total,
                        drop: Some(d.into()),
                    }
                }
                QdEvent::Progress { id, done, total } => {
                    DropEvent { kind: "progress", id, done, total, drop: None }
                }
                QdEvent::Finished(d) => DropEvent {
                    kind: "finished",
                    id: d.id.clone(),
                    done: d.total,
                    total: d.total,
                    drop: Some(d.into()),
                },
            };
            let _ = handle.emit("drop", out);
        }
    });
}

async fn qd(state: &App) -> Res<std::sync::Arc<QuickDrop>> {
    state
        .node()
        .await?
        .quick_drop()
        .ok_or_else(|| "Quick Drop is off. Turn on \"Find devices on this network\" in Settings.".to_string())
}

/// Own devices and contacts on this network that take drops from this computer.
#[tauri::command]
pub async fn drop_nearby(state: State<'_, App>) -> Res<Vec<NearbyView>> {
    Ok(qd(&state).await?.nearby().into_iter().map(Into::into).collect())
}

/// Sends files and folders the person picked. Returns the drop's id.
#[tauri::command]
pub async fn drop_send(state: State<'_, App>, device_hex: String, paths: Vec<String>) -> Res<String> {
    qd(&state).await?.send(&device_hex, paths.into_iter().map(PathBuf::from).collect())
}

/// The person's answer to a contact's drop.
#[tauri::command]
pub async fn drop_answer(state: State<'_, App>, id: String, accept: bool) -> Res<bool> {
    Ok(qd(&state).await?.answer(&id, accept))
}

/// Drops sent and taken since the app started, newest first.
#[tauri::command]
pub async fn drops(state: State<'_, App>) -> Res<Vec<DropView>> {
    Ok(qd(&state).await?.history().into_iter().map(Into::into).collect())
}

/// Where taken drops are saved.
#[tauri::command]
pub async fn drop_folder(state: State<'_, App>) -> Res<String> {
    Ok(folder(&Settings::load(&state.data), &state.data).display().to_string())
}

/// Saves another folder for taken drops ("" puts it back in Downloads).
#[tauri::command]
pub async fn set_drop_folder(state: State<'_, App>, path: String) -> Res<String> {
    let mut s = Settings::load(&state.data);
    s.drop_folder = path;
    s.save(&state.data)?;
    let dir = folder(&s, &state.data);
    if let Ok(q) = qd(&state).await {
        q.set_save_dir(dir.clone());
    }
    Ok(dir.display().to_string())
}
