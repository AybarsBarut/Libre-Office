use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use core_model::{
    CanonicalDocument, DocumentKind, FormatId, FormatSupportInfo, QuarantineEntry, SecurityReport,
    VersionProfile,
};
use serde_json::{json, Value};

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

    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        match child.try_wait() {
            Ok(Some(_status)) => break,
            Ok(None) => {
                if Instant::now() > deadline {
                    let _ = child.kill();
                    return Err("Sandbox worker execution timed out after 30s (document isolated).".to_string());
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(e) => return Err(format!("Worker wait error: {e}")),
        }
    }

    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    let val: Value = serde_json::from_slice(&output.stdout).map_err(|e| {
        let err_txt = String::from_utf8_lossy(&output.stderr);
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

#[tauri::command]
fn open_document(path: String) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "open_document",
        "path": path,
        "allow_quarantined_preview": false,
    }))
}

#[tauri::command]
fn open_sanitized_copy(path: String, dest_path: String) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "open_sanitized_copy",
        "path": path,
        "dest_path": dest_path,
    }))
}

#[tauri::command]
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

#[tauri::command]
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

#[tauri::command]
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

#[tauri::command]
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

#[tauri::command]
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

#[tauri::command]
fn list_quarantine_vault() -> Result<Vec<QuarantineEntry>, String> {
    invoke_worker(json!({ "op": "list_quarantine" }))
}

#[tauri::command]
fn delete_quarantine_entry(id: String) -> Result<bool, String> {
    invoke_worker(json!({ "op": "delete_quarantine", "id": id }))
}

#[tauri::command]
fn sanitize_quarantine_entry(id: String, dest_path: String) -> Result<CanonicalDocument, String> {
    invoke_worker(json!({
        "op": "sanitize_quarantine_entry",
        "id": id,
        "dest_path": dest_path,
    }))
}

#[tauri::command]
fn list_supported_formats() -> Result<Vec<FormatSupportInfo>, String> {
    invoke_worker(json!({ "op": "list_formats" }))
}

#[tauri::command]
fn run_security_self_test() -> Result<Vec<SecurityReport>, String> {
    invoke_worker(json!({ "op": "run_security_self_test" }))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running Libre-Office Tauri host");
}
