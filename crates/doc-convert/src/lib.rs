//! Universal cross-format conversion router via CanonicalDocument.

use std::fs;
use std::path::Path;

use core_model::{CanonicalDocument, FormatId, VersionProfile};
use doc_formats::{detect_format, parse_bytes_to_document, serialize_document};
use doc_security::scan_bytes;

/// Converts a document on disk into `target_format` and `target_version` at `dest_path`.
/// Performs security scanning first; if quarantined, refuses raw macro/script propagation unless sanitized.
pub fn convert_file(
    source_path: &Path,
    target_format: FormatId,
    target_version: Option<VersionProfile>,
    dest_path: &Path,
) -> Result<CanonicalDocument, String> {
    let bytes = fs::read(source_path).map_err(|e| format!("Failed to read source '{}': {e}", source_path.display()))?;
    let src_fmt = detect_format(Some(source_path), &bytes);
    let security = scan_bytes(&bytes, Some(src_fmt));

    let effective_bytes = if security.quarantined {
        let (clean, _) = doc_security::sanitize_bytes(&bytes, src_fmt)?;
        clean
    } else {
        bytes
    };

    let title = source_path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "Converted".to_string());

    let doc = parse_bytes_to_document(
        &effective_bytes,
        src_fmt,
        title,
        Some(source_path.to_string_lossy().to_string()),
        security,
    )?;

    convert_document_to_file(&doc, target_format, target_version, dest_path)
}

/// Converts an in-memory CanonicalDocument into `target_format` and saves to `dest_path`.
pub fn convert_document_to_file(
    doc: &CanonicalDocument,
    target_format: FormatId,
    target_version: Option<VersionProfile>,
    dest_path: &Path,
) -> Result<CanonicalDocument, String> {
    let ver = target_version.unwrap_or_else(|| VersionProfile::default_for_format(target_format));
    let out_bytes = serialize_document(doc, target_format, ver, false)?;
    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create output directory: {e}"))?;
    }
    fs::write(dest_path, &out_bytes).map_err(|e| format!("Failed to write converted file: {e}"))?;

    let new_security = scan_bytes(&out_bytes, Some(target_format));
    let title = dest_path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| doc.title.clone());

    parse_bytes_to_document(
        &out_bytes,
        target_format,
        title,
        Some(dest_path.to_string_lossy().to_string()),
        new_security,
    )
}
