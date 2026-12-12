pub use crate::network::{interfaces, Interface};
use crate::{
    gateway::{self, Running, Session},
    history::{self, Logs},
    model::{self, Config},
    protocol,
};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use tauri::{Emitter, Manager, State};
use tokio::sync::Mutex;

pub struct App {
    pub path: PathBuf,
    pub inner: Mutex<Inner>,
    pub logs: Logs,
    pub config_error: Option<String>,
    pub firewall: Option<Arc<crate::firewall::Firewall>>,
    pub shutting_down: AtomicBool,
    pub shutdown_complete: AtomicBool,
}
pub struct Inner {
    pub config: Config,
    pub running: HashMap<String, Running>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Runtime {
    id: String,
    status: String,
    sessions: Vec<Session>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    config: Config,
    runtime: Vec<Runtime>,
    interfaces: Vec<Interface>,
    network_error: Option<String>,
    config_path: String,
    config_error: Option<String>,
    automatic_firewall: bool,
}

impl App {
    pub async fn discover_devices(&self) -> Result<Vec<protocol::Device>, String> {
        let port = self.inner.lock().await.config.upstream_port;
        let list = protocol::query(port, "host:devices-l")
            .await
            .map_err(|e| format!("无法连接本机 ADB Server (127.0.0.1:{port})：{e}"))?;
        let devices = protocol::devices(&list);
        let inner = self.inner.lock().await;
        if inner.config.upstream_port != port {
            return Err("本机 ADB 设置已更改，请刷新重试".into());
        }
        self.logs.lock().unwrap().observe(&devices);
        Ok(devices)
    }

    pub async fn set_device_enabled(
        &self,
        id: &str,
        serial: &str,
        enabled: bool,
    ) -> Result<(), String> {
        let mut inner = self.inner.lock().await;
        self.ensure_open()?;
        if self.config_error.is_some() {
            return Err("请先修复配置读取错误".into());
        }
        let mut config = inner.config.clone();
        let group = config
            .groups
            .iter_mut()
            .find(|g| g.id == id)
            .ok_or("未找到分组")?;
        if !group.members.iter().any(|s| s == serial) {
            return Err("未找到设备".into());
        }
        group.disabled_members.retain(|s| s != serial);
        if !enabled {
            group.disabled_members.push(serial.into());
        }
        model::save(&self.path, &config)?;
        if let Some(r) = inner.running.get(id) {
            r.set_device_enabled(serial, enabled);
        }
        inner.config = config;
        self.logs.lock().unwrap().event(
            Some(id),
            Some(serial),
            None,
            if enabled {
                "device-enabled"
            } else {
                "device-disabled"
            },
            "",
        );
        Ok(())
    }

    pub async fn start_group(&self, id: &str) -> Result<(), String> {
        let mut inner = self.inner.lock().await;
        self.ensure_open()?;
        if inner.running.contains_key(id) {
            return Err("该组已运行，请先停止".into());
        }
        let group = inner
            .config
            .groups
            .iter()
            .find(|g| g.id == id)
            .ok_or("未找到分组")?
            .clone();
        if group.members.is_empty() {
            return Err("请先选择至少一台设备".into());
        }
        let prepared = crate::network::prepare(&group)?;
        if let Some(firewall) = self.firewall.clone().filter(|_| !group.is_loopback()) {
            let latest = group.clone();
            tokio::task::spawn_blocking(move || firewall.apply(&latest))
                .await
                .map_err(|e| e.to_string())??;
        }
        let running = gateway::start_prepared(
            group,
            inner.config.upstream_port,
            self.logs.clone(),
            prepared,
        )
        .await
        .map_err(|e| e.to_string())?;
        inner.running.insert(id.into(), running);
        Ok(())
    }
    pub async fn stop_group(&self, id: &str) -> Result<(), String> {
        let mut inner = self.inner.lock().await;
        if let Some(r) = inner.running.remove(id) {
            r.stop().await;
        }
        Ok(())
    }
    pub async fn update_firewall(&self, id: &str, remove: bool) -> Result<(), String> {
        let firewall = self
            .firewall
            .clone()
            .ok_or("此平台的防火墙请在程序外配置")?;
        let mut inner = self.inner.lock().await;
        self.ensure_open()?;
        let group = inner
            .config
            .groups
            .iter()
            .find(|g| g.id == id)
            .ok_or("未找到分组")?
            .clone();
        // Revocation happens even when elevation or rule removal subsequently fails.
        if remove {
            if let Some(r) = inner.running.remove(id) {
                r.stop().await;
            }
        } else if group.is_loopback() {
            return Err("仅本机模式不需要防火墙规则".into());
        }
        if !remove {
            crate::network::check_group(&group)?;
        }
        let result = tokio::task::spawn_blocking(move || {
            if remove {
                firewall.remove_group(&group.id)
            } else {
                firewall.apply(&group)
            }
        })
        .await
        .map_err(|e| e.to_string())?;
        self.logs.lock().unwrap().event(
            Some(id),
            None,
            None,
            if result.is_err() {
                "error"
            } else if remove {
                "rules-removed"
            } else {
                "rules-applied"
            },
            result.as_ref().err().cloned().unwrap_or_default(),
        );
        result
    }

    pub fn ensure_open(&self) -> Result<(), String> {
        if self.shutting_down.load(Ordering::SeqCst) {
            return Err("正在退出，请稍候".into());
        }
        Ok(())
    }
    pub async fn delete_group(&self, id: &str) -> Result<(), String> {
        let mut inner = self.inner.lock().await;
        self.ensure_open()?;
        if self.config_error.is_some() {
            return Err("请先修复配置读取错误".into());
        }
        if !inner.config.groups.iter().any(|g| g.id == id) {
            return Err("未找到分组".into());
        }
        if let Some(r) = inner.running.remove(id) {
            r.stop().await;
        }
        if let Some(firewall) = self.firewall.clone() {
            let target = id.to_owned();
            tokio::task::spawn_blocking(move || firewall.remove_group(&target))
                .await
                .map_err(|e| e.to_string())?
                .map_err(|e| {
                    format!("共享已停止，但规则清理未完成；共享组已保留，可重试删除。{e}")
                })?;
        }
        let mut config = inner.config.clone();
        config.groups.retain(|g| g.id != id);
        model::save(&self.path, &config)?;
        self.logs.lock().unwrap().configure(&config.groups);
        inner.config = config;
        Ok(())
    }
    pub async fn cleanup(&self) -> Result<(), String> {
        let mut inner = self.inner.lock().await;
        for (_, r) in inner.running.drain() {
            r.stop().await;
        }
        if let Some(firewall) = self.firewall.clone() {
            let groups = inner.config.groups.clone();
            tokio::task::spawn_blocking(move || firewall.cleanup(&groups))
                .await
                .map_err(|e| e.to_string())??;
        }
        Ok(())
    }
}

pub fn begin_shutdown(handle: tauri::AppHandle) {
    let app = handle.state::<App>();
    if app.shutting_down.swap(true, Ordering::SeqCst) {
        return;
    }
    let _ = handle.emit("shutdown-state", serde_json::json!({"error":null}));
    tauri::async_runtime::spawn(async move {
        let app = handle.state::<App>();
        match app.cleanup().await {
            Ok(()) => {
                app.shutdown_complete.store(true, Ordering::SeqCst);
                handle.exit(0);
            }
            Err(error) => {
                history::log(&app.logs, format!("退出清理失败：{error}"));
                app.shutting_down.store(false, Ordering::SeqCst);
                let _ = handle.emit("shutdown-state", serde_json::json!({"error":error}));
            }
        }
    });
}
#[tauri::command]
pub fn request_exit(handle: tauri::AppHandle) {
    begin_shutdown(handle);
}
#[tauri::command]
pub async fn delete_group(id: String, app: State<'_, App>) -> Result<(), String> {
    app.delete_group(&id).await
}

pub fn config_path(handle: &tauri::AppHandle) -> Result<PathBuf, tauri::Error> {
    let directory = match std::env::var_os("ADB_SHARE_DATA_DIR") {
        Some(directory) => PathBuf::from(directory),
        None => handle.path().app_config_dir()?,
    };
    Ok(directory.join("config.json"))
}
#[tauri::command]
pub async fn snapshot(app: State<'_, App>) -> Result<Snapshot, String> {
    // Adapter enumeration and socket probes need no configuration lock.
    let (interfaces, network_error) = match interfaces() {
        Ok(list) => (list, None),
        Err(error) => (vec![], Some(error)),
    };
    let inner = app.inner.lock().await;
    let runtime = inner
        .running
        .iter()
        .map(|(id, r)| Runtime {
            id: id.clone(),
            status: if r.task.is_finished() {
                "failed"
            } else {
                "running"
            }
            .into(),
            sessions: r.sessions.lock().unwrap().values().cloned().collect(),
        })
        .collect();
    Ok(Snapshot {
        config: inner.config.clone(),
        runtime,
        interfaces,
        network_error,
        config_path: app.path.display().to_string(),
        config_error: app.config_error.clone(),
        automatic_firewall: app.firewall.is_some(),
    })
}
#[tauri::command]
pub async fn discover(app: State<'_, App>) -> Result<Vec<protocol::Device>, String> {
    app.discover_devices().await
}
// Keep forwarding existing validation diagnostics verbatim. Decisions owned by
// the settings commands have stable IPC codes, independent of the UI language.
#[derive(Debug, Serialize)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum SettingsError {
    DeleteGroupRequired,
    UpstreamInUse,
    GroupInUse,
    AdbTimeout,
    AdbStartFailed(String),
    #[serde(untagged)]
    Message(String),
}

impl From<String> for SettingsError {
    fn from(message: String) -> Self {
        Self::Message(message)
    }
}

#[tauri::command]
pub async fn save_config(config: Config, app: State<'_, App>) -> Result<(), SettingsError> {
    if let Some(error) = &app.config_error {
        return Err(format!(
            "原配置无法读取，为避免覆盖，请修复或移走 {} 后重启：{error}",
            app.path.display()
        )
        .into());
    }
    let mut inner = app.inner.lock().await;
    app.ensure_open()?;
    if inner
        .config
        .groups
        .iter()
        .any(|old| !config.groups.iter().any(|new| new.id == old.id))
    {
        return Err(SettingsError::DeleteGroupRequired);
    }
    if !inner.running.is_empty() && config.upstream_port != inner.config.upstream_port {
        return Err(SettingsError::UpstreamInUse);
    }
    for id in inner.running.keys() {
        let before = inner.config.groups.iter().find(|g| &g.id == id);
        let after = config.groups.iter().find(|g| &g.id == id);
        if before != after {
            return Err(SettingsError::GroupInUse);
        }
    }
    // All persistence paths validate in model::save before writing.
    model::save(&app.path, &config)?;
    {
        let mut history = app.logs.lock().unwrap();
        history.configure(&config.groups);
        for group in &config.groups {
            let before = inner.config.groups.iter().find(|g| g.id == group.id);
            for serial in &group.members {
                if before.is_none_or(|g| !g.members.contains(serial)) {
                    history.event(Some(&group.id), Some(serial), None, "device-added", "");
                }
            }
        }
    }
    inner.config = config;
    Ok(())
}
#[tauri::command]
pub async fn start_group(id: String, app: State<'_, App>) -> Result<(), String> {
    app.start_group(&id).await
}
#[tauri::command]
pub async fn stop_group(id: String, app: State<'_, App>) -> Result<(), String> {
    app.stop_group(&id).await
}
#[tauri::command]
pub async fn start_adb(app: State<'_, App>) -> Result<(), SettingsError> {
    let inner = app.inner.lock().await;
    app.ensure_open()?;
    let path = inner.config.adb_path.clone();
    let port = inner.config.upstream_port;
    drop(inner);
    let result = tokio::time::timeout(std::time::Duration::from_secs(10), async {
        let mut cmd = tokio::process::Command::new(path);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        cmd.args(["-P", &port.to_string(), "start-server"])
            .kill_on_drop(true)
            .output()
            .await
    })
    .await
    .map_err(|_| SettingsError::AdbTimeout)?
    .map_err(|e| SettingsError::AdbStartFailed(e.to_string()))?;
    if result.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&result.stderr);
        let detail = if stderr.trim().is_empty() {
            result.status.to_string()
        } else {
            stderr.trim().to_owned()
        };
        Err(SettingsError::AdbStartFailed(detail))
    }
}

#[tauri::command]
pub async fn firewall(id: String, remove: bool, app: State<'_, App>) -> Result<(), String> {
    app.update_firewall(&id, remove).await
}

#[tauri::command]
pub async fn history_view(
    group_id: Option<String>,
    serial: Option<String>,
    app: State<'_, App>,
) -> Result<crate::history::View, String> {
    if serial.is_some() && group_id.is_none() {
        return Err("Device history requires a group".into());
    }
    Ok(app
        .logs
        .lock()
        .unwrap()
        .view(group_id.as_deref(), serial.as_deref()))
}
#[tauri::command]
pub async fn reset_history(
    group_id: Option<String>,
    serial: Option<String>,
    app: State<'_, App>,
) -> Result<(), String> {
    if serial.is_some() && group_id.is_none() {
        return Err("Device history requires a group".into());
    }
    app.logs
        .lock()
        .unwrap()
        .reset(group_id.as_deref(), serial.as_deref());
    Ok(())
}
#[tauri::command]
pub async fn set_device_enabled(
    id: String,
    serial: String,
    enabled: bool,
    app: State<'_, App>,
) -> Result<(), String> {
    app.set_device_enabled(&id, &serial, enabled).await
}
#[tauri::command]
pub async fn export_history(handle: tauri::AppHandle, content: String) -> Result<bool, String> {
    if content.len() > 64 * 1024 * 1024 {
        return Err("Export is too large".into());
    }
    tokio::task::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        let mut dialog = handle
            .dialog()
            .file()
            .set_file_name("ADBShare-history.txt")
            .add_filter("Text", &["txt"]);
        if let Some(window) = handle.get_webview_window("main") {
            dialog = dialog.set_parent(&window);
        }
        let Some(file) = dialog.blocking_save_file() else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|e| e.to_string())?;
        std::fs::write(path, content).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::SettingsError;
    use serde_json::{json, to_value};

    #[test]
    fn settings_errors_use_stable_codes_and_keep_existing_validation_messages() {
        assert_eq!(
            to_value(SettingsError::UpstreamInUse).unwrap(),
            json!({"code": "upstreamInUse"})
        );
        assert_eq!(
            to_value(SettingsError::AdbStartFailed("test".into())).unwrap(),
            json!({"code": "adbStartFailed","detail":"test"})
        );
        assert_eq!(
            to_value(SettingsError::from(String::from("validation"))).unwrap(),
            json!("validation")
        );
    }
}
