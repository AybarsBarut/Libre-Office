//! Isolated document parser/scanner worker (`libre-office-worker`).
//! Supports single-shot stdin/stdout JSON RPC (run inside a Windows Job Object by `src-tauri`)
//! as well as `--dev-http <port>` bound strictly to 127.0.0.1 for automated E2E UI verification.

use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};

use core_model::{
    CanonicalDocument, DocumentKind, FormatId, FormatSupportInfo, QuarantineEntry, SecurityReport,
    VersionProfile,
};
use doc_convert::{convert_document_to_file, convert_file};
use doc_formats::{
    clear_os_readonly, create_new_document, detect_format, list_supported_formats,
    parse_bytes_to_document, serialize_document, unlock_bytes,
};
use doc_security::{sanitize_bytes, sanitize_file_to, scan_bytes, scan_file_and_isolate, QuarantineVault};
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum WorkerRequest {
    OpenDocument {
        path: String,
        #[serde(default)]
        vault_dir: Option<String>,
        #[serde(default)]
        allow_quarantined_preview: bool,
    },
    OpenSanitizedCopy {
        path: String,
        dest_path: String,
    },
    CreateNewDocument {
        kind: DocumentKind,
        format: FormatId,
        version_profile: VersionProfile,
        title: String,
        language: Option<String>,
    },
    SaveDocument {
        doc: CanonicalDocument,
        target_path: String,
        surgical_patch: bool,
    },
    UnlockProtection {
        path: String,
        dest_path: Option<String>,
        clear_os_readonly: bool,
    },
    ConvertDocument {
        source_path: String,
        target_format: FormatId,
        target_version: Option<VersionProfile>,
        dest_path: String,
    },
    ConvertInMemory {
        doc: CanonicalDocument,
        target_format: FormatId,
        target_version: Option<VersionProfile>,
        dest_path: String,
    },
    ListQuarantine {
        vault_dir: Option<String>,
    },
    DeleteQuarantine {
        id: String,
        vault_dir: Option<String>,
    },
    SanitizeQuarantineEntry {
        id: String,
        dest_path: String,
        vault_dir: Option<String>,
    },
    ListFormats,
    RunSecuritySelfTest,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
enum WorkerPayload {
    Document(Box<CanonicalDocument>),
    QuarantineList(Vec<QuarantineEntry>),
    Formats(Vec<FormatSupportInfo>),
    Bool(bool),
    SelfTest(Vec<SecurityReport>),
}

#[derive(Debug, Serialize)]
struct WorkerResponse {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<WorkerPayload>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn ok_res(payload: WorkerPayload) -> WorkerResponse {
    WorkerResponse {
        ok: true,
        data: Some(payload),
        error: None,
    }
}

fn err_res(msg: String) -> WorkerResponse {
    WorkerResponse {
        ok: false,
        data: None,
        error: Some(msg),
    }
}

fn handle_request(req: WorkerRequest) -> WorkerResponse {
    match dispatch(req) {
        Ok(payload) => ok_res(payload),
        Err(e) => err_res(e),
    }
}

fn dispatch(req: WorkerRequest) -> Result<WorkerPayload, String> {
    match req {
        WorkerRequest::OpenDocument {
            path,
            vault_dir,
            allow_quarantined_preview,
        } => {
            let p = Path::new(&path);
            let raw_head = fs::read(p).map_err(|e| format!("Cannot read '{}': {e}", p.display()))?;
            let fmt = detect_format(Some(p), &raw_head);
            let vault_path = vault_dir
                .map(PathBuf::from)
                .unwrap_or_else(QuarantineVault::default_vault_dir);
            let vault = QuarantineVault::new(&vault_path)?;
            let (bytes, security) = scan_file_and_isolate(p, Some(fmt), Some(&vault))?;

            let title = p
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "Untitled".to_string());

            if security.quarantined && !allow_quarantined_preview {
                // Return safe empty shell carrying full SecurityReport so active payload never renders raw.
                let mut shell = create_new_document(
                    fmt.kind(),
                    fmt,
                    VersionProfile::default_for_format(fmt),
                    title,
                    None,
                );
                shell.source_path = Some(path);
                shell.security = security;
                return Ok(WorkerPayload::Document(Box::new(shell)));
            }

            let doc = parse_bytes_to_document(&bytes, fmt, title, Some(path), security)?;
            Ok(WorkerPayload::Document(Box::new(doc)))
        }
        WorkerRequest::OpenSanitizedCopy { path, dest_path } => {
            let src = Path::new(&path);
            let dest = Path::new(&dest_path);
            let bytes = fs::read(src).map_err(|e| format!("Cannot read source: {e}"))?;
            let fmt = detect_format(Some(src), &bytes);
            let (clean_bytes, security) = sanitize_file_to(&bytes, fmt, dest)?;
            let out_fmt = match fmt {
                FormatId::Docm => FormatId::Docx,
                FormatId::Xlsm => FormatId::Xlsx,
                FormatId::Pptm => FormatId::Pptx,
                other => other,
            };
            let title = dest
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "SafeCopy".to_string());
            let doc = parse_bytes_to_document(
                &clean_bytes,
                out_fmt,
                title,
                Some(dest_path),
                security,
            )?;
            Ok(WorkerPayload::Document(Box::new(doc)))
        }
        WorkerRequest::CreateNewDocument {
            kind,
            format,
            version_profile,
            title,
            language,
        } => {
            let doc = create_new_document(kind, format, version_profile, title, language);
            Ok(WorkerPayload::Document(Box::new(doc)))
        }
        WorkerRequest::SaveDocument {
            mut doc,
            target_path,
            surgical_patch,
        } => {
            let dest = Path::new(&target_path);
            let target_fmt = detect_format(Some(dest), &[]);
            let out_bytes = serialize_document(&doc, target_fmt, doc.detected_version, surgical_patch)?;
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            fs::write(dest, &out_bytes).map_err(|e| format!("Failed to save '{}': {e}", dest.display()))?;
            let security = scan_bytes(&out_bytes, Some(target_fmt));
            let title = dest
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or(doc.title.clone());
            doc = parse_bytes_to_document(&out_bytes, target_fmt, title, Some(target_path), security)?;
            Ok(WorkerPayload::Document(Box::new(doc)))
        }
        WorkerRequest::UnlockProtection {
            path,
            dest_path,
            clear_os_readonly: clear_os,
        } => {
            let src = Path::new(&path);
            let bytes = fs::read(src).map_err(|e| format!("Cannot read '{}': {e}", src.display()))?;
            let fmt = detect_format(Some(src), &bytes);
            if clear_os {
                let _ = clear_os_readonly(src);
            }
            let (unlocked_bytes, _actions) = unlock_bytes(&bytes, fmt)?;
            let out_path_str = dest_path.unwrap_or_else(|| path.clone());
            let out_path = Path::new(&out_path_str);
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            fs::write(out_path, &unlocked_bytes).map_err(|e| format!("Failed to write unlocked file: {e}"))?;
            if clear_os {
                let _ = clear_os_readonly(out_path);
            }
            let security = scan_bytes(&unlocked_bytes, Some(fmt));
            let title = out_path
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "Unlocked".to_string());
            let mut doc = parse_bytes_to_document(&unlocked_bytes, fmt, title, Some(out_path_str), security)?;
            doc.protection.unlocked_by_user = true;
            Ok(WorkerPayload::Document(Box::new(doc)))
        }
        WorkerRequest::ConvertDocument {
            source_path,
            target_format,
            target_version,
            dest_path,
        } => {
            let doc = convert_file(
                Path::new(&source_path),
                target_format,
                target_version,
                Path::new(&dest_path),
            )?;
            Ok(WorkerPayload::Document(Box::new(doc)))
        }
        WorkerRequest::ConvertInMemory {
            doc,
            target_format,
            target_version,
            dest_path,
        } => {
            let converted = convert_document_to_file(&doc, target_format, target_version, Path::new(&dest_path))?;
            Ok(WorkerPayload::Document(Box::new(converted)))
        }
        WorkerRequest::ListQuarantine { vault_dir } => {
            let vp = vault_dir
                .map(PathBuf::from)
                .unwrap_or_else(QuarantineVault::default_vault_dir);
            let vault = QuarantineVault::new(&vp)?;
            Ok(WorkerPayload::QuarantineList(vault.list()?))
        }
        WorkerRequest::DeleteQuarantine { id, vault_dir } => {
            let vp = vault_dir
                .map(PathBuf::from)
                .unwrap_or_else(QuarantineVault::default_vault_dir);
            let vault = QuarantineVault::new(&vp)?;
            Ok(WorkerPayload::Bool(vault.delete(&id)?))
        }
        WorkerRequest::SanitizeQuarantineEntry {
            id,
            dest_path,
            vault_dir,
        } => {
            let vp = vault_dir
                .map(PathBuf::from)
                .unwrap_or_else(QuarantineVault::default_vault_dir);
            let vault = QuarantineVault::new(&vp)?;
            let entry = vault
                .get(&id)?
                .ok_or_else(|| format!("Quarantine entry '{id}' not found"))?;
            let bytes = fs::read(&entry.quarantined_path).map_err(|e| e.to_string())?;
            let orig_p = Path::new(&entry.original_name);
            let fmt = detect_format(Some(orig_p), &bytes);
            let dest = Path::new(&dest_path);
            let (clean_bytes, security) = sanitize_file_to(&bytes, fmt, dest)?;
            let title = dest
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or(entry.original_name);
            let doc = parse_bytes_to_document(&clean_bytes, fmt, title, Some(dest_path), security)?;
            Ok(WorkerPayload::Document(Box::new(doc)))
        }
        WorkerRequest::ListFormats => Ok(WorkerPayload::Formats(list_supported_formats())),
        WorkerRequest::RunSecuritySelfTest => {
            let r_exec = scan_bytes(b"MZ\x90\x00FAKE_PE", Some(FormatId::Docx));
            let r_pdf = scan_bytes(b"%PDF-1.7\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> /Launch (cmd.exe) >> endobj", Some(FormatId::Pdf));
            let r_html = scan_bytes(b"<html><script>alert(1)</script></html>", Some(FormatId::Html));
            let r_clean = scan_bytes(b"Clean UTF-8 text document", Some(FormatId::Txt));
            let _ = sanitize_bytes(b"<html><script>alert(1)</script><p>OK</p></html>", FormatId::Html);
            Ok(WorkerPayload::SelfTest(vec![r_exec, r_pdf, r_html, r_clean]))
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() >= 3 && args[1] == "--dev-http" {
        let port: u16 = args[2].parse().unwrap_or(47821);
        run_dev_http(port);
        return;
    }

    let mut input = String::new();
    if let Err(e) = io::stdin().read_to_string(&mut input) {
        let resp = err_res(format!("Failed reading worker stdin: {e}"));
        println!("{}", serde_json::to_string(&resp).unwrap());
        return;
    }

    let resp = match serde_json::from_str::<WorkerRequest>(&input) {
        Ok(req) => handle_request(req),
        Err(e) => err_res(format!("Invalid worker request JSON: {e}")),
    };
    println!("{}", serde_json::to_string(&resp).unwrap());
}

fn run_dev_http(port: u16) {
    let addr = format!("127.0.0.1:{port}");
    let listener = TcpListener::bind(&addr).expect("bind localhost dev-http");
    eprintln!("libre-office-worker dev-http listening on http://{addr}");
    for stream in listener.incoming().flatten() {
        handle_http_conn(stream);
    }
}

fn handle_http_conn(mut stream: TcpStream) {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).is_err() {
        return;
    }
    let mut content_length = 0usize;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() || line == "\r\n" || line == "\n" || line.is_empty() {
            break;
        }
        let lower = line.to_ascii_lowercase();
        if let Some(v) = lower.strip_prefix("content-length:") {
            content_length = v.trim().parse().unwrap_or(0);
        }
    }

    if request_line.starts_with("OPTIONS ") {
        let headers = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nContent-Length: 0\r\n\r\n";
        let _ = stream.write_all(headers.as_bytes());
        return;
    }

    let mut body = vec![0u8; content_length];
    if content_length > 0 && reader.read_exact(&mut body).is_err() {
        return;
    }

    let resp = match serde_json::from_slice::<WorkerRequest>(&body) {
        Ok(req) => handle_request(req),
        Err(e) => err_res(format!("Invalid JSON payload: {e}")),
    };
    let json = serde_json::to_string(&resp).unwrap();
    let http_resp = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: {}\r\n\r\n{}",
        json.len(),
        json
    );
    let _ = stream.write_all(http_resp.as_bytes());
}
