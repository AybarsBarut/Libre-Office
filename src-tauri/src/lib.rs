use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use core_model::{
    CanonicalDocument, DocumentKind, FormatId, FormatSupportInfo, QuarantineEntry, SecurityReport,
    VersionProfile,
};
use serde_json::{json, Value};
use tauri::{Emitter, Manager, State};

mod file_assoc;
mod updater;

struct StartupFiles(Mutex<Vec<String>>);

fn extract_file_args<I, S>(args: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: Into<String>,
{
    args.into_iter()
        .skip(1)
        .map(Into::into)
        .filter(|arg| {
            let trimmed = arg.trim();
            if trimmed.is_empty() || trimmed.starts_with('-') || trimmed.starts_with('/') {
                return false;
            }
            let p = Path::new(trimmed);
            p.is_file()
                && !p
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("exe"))
                    .unwrap_or(false)
        })
        .collect()
}

#[cfg(windows)]
mod win_job {
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_ACTIVE_PROCESS, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOB_OBJECT_LIMIT_PROCESS_MEMORY,
    };

    pub struct JobGuard(HANDLE);

    impl Drop for JobGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    CloseHandle(self.0);
                }
            }
        }
    }

    /// Constrains the sandbox-worker process to 1 active process, 512 MiB RAM, and kill-on-close.
    /// Fails closed if Job Object creation, configuration, or process assignment fails.
    pub fn assign_sandbox_job(child: &Child) -> Result<JobGuard, String> {
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() {
                return Err("Failed to create Windows Job Object for sandbox-worker".to_string());
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_ACTIVE_PROCESS
                | JOB_OBJECT_LIMIT_PROCESS_MEMORY
                | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            info.BasicLimitInformation.ActiveProcessLimit = 1;
            info.ProcessMemoryLimit = 512 * 1024 * 1024;

            let ok_set = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if ok_set == 0 {
                CloseHandle(job);
                return Err("Failed to configure Windows Job Object memory/process limits".to_string());
            }

            let proc_handle = child.as_raw_handle() as HANDLE;
            if AssignProcessToJobObject(job, proc_handle) == 0 {
                CloseHandle(job);
                return Err("Failed to assign sandbox-worker to Windows Job Object".to_string());
            }
            Ok(JobGuard(job))
        }
    }
}

fn resolve_worker_binary() -> Result<PathBuf, String> {
    let exe_name = if cfg!(windows) {
        "libre-office-worker.exe"
    } else {
        "libre-office-worker"
    };

    if let Ok(cur) = std::env::current_exe() {
        if let Some(dir) = cur.parent() {
            let sibling = dir.join(exe_name);
            if sibling.exists() {
                return Ok(sibling);
            }
            if let Some(parent) = dir.parent() {
                let target_dbg = parent.join("debug").join(exe_name);
                if target_dbg.exists() {
                    return Ok(target_dbg);
                }
                let target_rel = parent.join("release").join(exe_name);
                if target_rel.exists() {
                    return Ok(target_rel);
                }
            }
        }
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(ws_root) = manifest_dir.parent() {
        for profile in ["release", "debug"] {
            let candidate = ws_root.join("target").join(profile).join(exe_name);
            if candidate.exists() {
                return Ok(candidate);
            }
        }
    }

    Err(format!("Unable to locate isolated worker binary '{exe_name}'. Build `sandbox-worker` first."))
}

fn invoke_worker<T: serde::de::DeserializeOwned>(payload: Value) -> Result<T, String> {
    let worker_bin = resolve_worker_binary()?;
    let mut cmd = Command::new(&worker_bin);
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch sandbox-worker: {e}"))?;

    #[cfg(windows)]
    let _job_guard = match win_job::assign_sandbox_job(&child) {
        Ok(guard) => guard,
        Err(e) => {
            let _ = child.kill();
            return Err(e);
        }
    };

    if let Some(mut stdin) = child.stdin.take() {
        let req_bytes = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
        stdin
            .write_all(&req_bytes)
            .map_err(|e| format!("Failed writing request to worker: {e}"))?;
    }

    // Drain stdout/stderr concurrently. Without this the worker blocks on a full
    // pipe buffer (64 KiB) for large documents while we wait for it to exit.
    let mut stdout_pipe = child.stdout.take();
    let mut stderr_pipe = child.stderr.take();
    let stdout_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(p) = stdout_pipe.as_mut() {
            let _ = std::io::Read::read_to_end(p, &mut buf);
        }
        buf
    });
    let stderr_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(p) = stderr_pipe.as_mut() {
            let _ = std::io::Read::read_to_end(p, &mut buf);
        }
        buf
    });

    let deadline = Instant::now() + Duration::from_secs(60);
    loop {
        match child.try_wait() {
            Ok(Some(_status)) => break,
            Ok(None) => {
                if Instant::now() > deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("Sandbox worker execution timed out after 60s (document isolated).".to_string());
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(e) => return Err(format!("Worker wait error: {e}")),
        }
    }

    let stdout_bytes = stdout_reader.join().unwrap_or_default();
    let stderr_bytes = stderr_reader.join().unwrap_or_default();
    let val: Value = serde_json::from_slice(&stdout_bytes).map_err(|e| {
        let err_txt = String::from_utf8_lossy(&stderr_bytes);
        format!("Invalid JSON from sandbox worker: {e} ({err_txt})")
    })?;

    if val.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        let err_msg = val
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown worker error")
            .to_string();
        return Err(err_msg);
    }

    let data = val.get("data").cloned().unwrap_or(Value::Null);
    serde_json::from_value(data).map_err(|e| format!("Failed to decode worker response: {e}"))
}

#[tauri::command(async)]
fn open_document(path: String) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "open_document",
        "path": path,
        "allow_quarantined_preview": false,
    }))
}

#[tauri::command(async)]
fn open_sanitized_copy(path: String, dest_path: String) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "open_sanitized_copy",
        "path": path,
        "dest_path": dest_path,
    }))
}

#[tauri::command(async)]
fn create_new_document(
    kind: DocumentKind,
    format: FormatId,
    version_profile: VersionProfile,
    title: String,
    language: Option<String>,
) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "create_new_document",
        "kind": kind,
        "format": format,
        "version_profile": version_profile,
        "title": title,
        "language": language,
    }))
}

#[tauri::command(async)]
fn save_document(
    doc: CanonicalDocument,
    target_path: String,
    surgical_patch: bool,
) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "save_document",
        "doc": doc,
        "target_path": target_path,
        "surgical_patch": surgical_patch,
    }))
}

#[tauri::command(async)]
fn unlock_document_protection(
    path: String,
    dest_path: Option<String>,
    clear_os_readonly: bool,
) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "unlock_protection",
        "path": path,
        "dest_path": dest_path,
        "clear_os_readonly": clear_os_readonly,
    }))
}

#[tauri::command(async)]
fn convert_document(
    source_path: String,
    target_format: FormatId,
    target_version: Option<VersionProfile>,
    dest_path: String,
) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "convert_document",
        "source_path": source_path,
        "target_format": target_format,
        "target_version": target_version,
        "dest_path": dest_path,
    }))
}

#[tauri::command(async)]
fn convert_in_memory(
    doc: CanonicalDocument,
    target_format: FormatId,
    target_version: Option<VersionProfile>,
    dest_path: String,
) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "convert_in_memory",
        "doc": doc,
        "target_format": target_format,
        "target_version": target_version,
        "dest_path": dest_path,
    }))
}

#[tauri::command(async)]
fn list_quarantine_vault() -> Result<Vec<QuarantineEntry>, String> {
    invoke_worker(json!({ "op": "list_quarantine" }))
}

#[tauri::command(async)]
fn delete_quarantine_entry(id: String) -> Result<bool, String> {
    invoke_worker(json!({ "op": "delete_quarantine", "id": id }))
}

#[tauri::command(async)]
fn sanitize_quarantine_entry(id: String, dest_path: String) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "sanitize_quarantine_entry",
        "id": id,
        "dest_path": dest_path,
    }))
}

#[tauri::command(async)]
fn list_supported_formats() -> Result<Vec<FormatSupportInfo>, String> {
    invoke_worker(json!({ "op": "list_formats" }))
}

#[tauri::command(async)]
fn run_security_self_test() -> Result<Vec<SecurityReport>, String> {
    invoke_worker(json!({ "op": "run_security_self_test" }))
}

#[tauri::command(async)]
fn take_startup_files(state: State<'_, StartupFiles>) -> Vec<String> {
    match state.0.lock() {
        Ok(mut guard) => std::mem::take(&mut *guard),
        Err(_) => Vec::new(),
    }
}

#[tauri::command(async)]
fn register_file_associations() -> Result<usize, String> {
    let exe = std::env::current_exe().map_err(|e| format!("Cannot locate executable path: {e}"))?;
    file_assoc::register_per_user_associations(&exe)
}

#[tauri::command(async)]
fn unregister_file_associations() -> Result<(), String> {
    file_assoc::unregister_per_user_associations()
}

#[tauri::command(async)]
fn open_default_apps_settings() -> Result<(), String> {
    file_assoc::open_default_apps_settings()
}

#[tauri::command(async)]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
async fn check_for_updates() -> Result<updater::UpdateCheckResult, String> {
    tauri::async_runtime::spawn_blocking(updater::check_latest_release)
        .await
        .map_err(|e| format!("Update check worker panicked: {e}"))?
}

#[tauri::command]
async fn install_github_update(
    app: tauri::AppHandle,
    info: updater::UpdateCheckResult,
) -> Result<updater::UpdateInstallResult, String> {
    let result = tauri::async_runtime::spawn_blocking(move || {
        updater::stage_and_launch_windows_update(&info)
    })
    .await
    .map_err(|e| format!("Update installer worker panicked: {e}"))??;

    if result.restarting {
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(350));
            app.exit(0);
        });
    }

    Ok(result)
}

#[tauri::command(async)]
fn open_external_url(url: String) -> Result<(), String> {
    updater::open_release_url(&url)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_files = extract_file_args(std::env::args());

    tauri::Builder::default()
        .manage(StartupFiles(Mutex::new(initial_files)))
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let files = extract_file_args(args);
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
            if !files.is_empty() {
                if let Some(state) = app.try_state::<StartupFiles>() {
                    if let Ok(mut guard) = state.0.lock() {
                        for f in &files {
                            if !guard.contains(f) {
                                guard.push(f.clone());
                            }
                        }
                    }
                }
                let _ = app.emit("open-file-requested", files);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|_app| {
            #[cfg(windows)]
            if let Ok(exe) = std::env::current_exe() {
                if exe
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.eq_ignore_ascii_case("libre-office.exe"))
                    .unwrap_or(false)
                {
                    let _ = file_assoc::register_per_user_associations(&exe);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_document,
            open_sanitized_copy,
            create_new_document,
            save_document,
            unlock_document_protection,
            convert_document,
            convert_in_memory,
            list_quarantine_vault,
            delete_quarantine_entry,
            sanitize_quarantine_entry,
            list_supported_formats,
            run_security_self_test,
            take_startup_files,
            register_file_associations,
            unregister_file_associations,
            open_default_apps_settings,
            get_app_version,
            check_for_updates,
            install_github_update,
            open_external_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Libre-Office Tauri host");
}
