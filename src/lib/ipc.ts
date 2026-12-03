import type {
  CanonicalDocument,
  DocumentKind,
  FormatId,
  FormatSupportInfo,
  QuarantineEntry,
  SecurityReport,
  VersionProfile,
} from "../types/document";

const DEV_WORKER_URL = "http://127.0.0.1:47821";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function callTauriOrWorker<T>(
  tauriCmd: string,
  tauriArgs: Record<string, unknown>,
  workerPayload: Record<string, unknown>,
): Promise<T> {
  if (isTauriRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<T>(tauriCmd, tauriArgs);
  }
  const res = await fetch(DEV_WORKER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(workerPayload),
  });
  if (!res.ok) {
    throw new Error(`Worker HTTP error: ${res.status}`);
  }
  const json = (await res.json()) as { ok: boolean; data?: T; error?: string };
  if (!json.ok) {
    throw new Error(json.error || "Unknown worker error");
  }
  return json.data as T;
}

export async function pickOpenFilePath(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    multiple: false,
    filters: [
      {
        name: "All Office & PDF Documents",
        extensions: [
          "docx", "docm", "dotx", "doc", "odt", "rtf", "md", "html", "htm", "txt", "epub",
          "xlsx", "xlsm", "xls", "xlsb", "ods", "csv", "tsv",
          "pptx", "pptm", "ppt", "odp", "pdf",
        ],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickSaveFilePath(defaultName?: string, ext?: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const { save } = await import("@tauri-apps/plugin-dialog");
  const selected = await save({
    defaultPath: defaultName,
    filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined,
  });
  return typeof selected === "string" ? selected : null;
}

export const ipc = {
  openDocument: (path: string) =>
    callTauriOrWorker<CanonicalDocument>(
      "open_document",
      { path },
      { op: "open_document", path, allow_quarantined_preview: false },
    ),

  openSanitizedCopy: (path: string, destPath: string) =>
    callTauriOrWorker<CanonicalDocument>(
      "open_sanitized_copy",
      { path, destPath },
      { op: "open_sanitized_copy", path, dest_path: destPath },
    ),

  createNewDocument: (
    kind: DocumentKind,
    format: FormatId,
    versionProfile: VersionProfile,
    title: string,
    language?: string,
  ) =>
    callTauriOrWorker<CanonicalDocument>(
      "create_new_document",
      { kind, format, versionProfile, title, language },
      {
        op: "create_new_document",
        kind,
        format,
        version_profile: versionProfile,
        title,
        language: language ?? null,
      },
    ),

  saveDocument: (doc: CanonicalDocument, targetPath: string, surgicalPatch: boolean) =>
    callTauriOrWorker<CanonicalDocument>(
      "save_document",
      { doc, targetPath, surgicalPatch },
      { op: "save_document", doc, target_path: targetPath, surgical_patch: surgicalPatch },
    ),

  unlockProtection: (path: string, destPath: string | null, clearOsReadonly: boolean) =>
    callTauriOrWorker<CanonicalDocument>(
      "unlock_document_protection",
      { path, destPath, clearOsReadonly },
      {
        op: "unlock_protection",
        path,
        dest_path: destPath,
        clear_os_readonly: clearOsReadonly,
      },
    ),

  convertDocument: (
    sourcePath: string,
    targetFormat: FormatId,
    targetVersion: VersionProfile | null,
    destPath: string,
  ) =>
    callTauriOrWorker<CanonicalDocument>(
      "convert_document",
      { sourcePath, targetFormat, targetVersion, destPath },
      {
        op: "convert_document",
        source_path: sourcePath,
        target_format: targetFormat,
        target_version: targetVersion,
        dest_path: destPath,
      },
    ),

  convertInMemory: (
    doc: CanonicalDocument,
    targetFormat: FormatId,
    targetVersion: VersionProfile | null,
    destPath: string,
  ) =>
    callTauriOrWorker<CanonicalDocument>(
      "convert_in_memory",
      { doc, targetFormat, targetVersion, destPath },
      {
        op: "convert_in_memory",
        doc,
        target_format: targetFormat,
        target_version: targetVersion,
        dest_path: destPath,
      },
    ),

  listQuarantineVault: () =>
    callTauriOrWorker<QuarantineEntry[]>("list_quarantine_vault", {}, { op: "list_quarantine" }),

  deleteQuarantineEntry: (id: string) =>
    callTauriOrWorker<boolean>(
      "delete_quarantine_entry",
      { id },
      { op: "delete_quarantine", id },
    ),

  sanitizeQuarantineEntry: (id: string, destPath: string) =>
    callTauriOrWorker<CanonicalDocument>(
      "sanitize_quarantine_entry",
      { id, destPath },
      { op: "sanitize_quarantine_entry", id, dest_path: destPath },
    ),

  listSupportedFormats: () =>
    callTauriOrWorker<FormatSupportInfo[]>(
      "list_supported_formats",
      {},
      { op: "list_formats" },
    ),

  runSecuritySelfTest: () =>
    callTauriOrWorker<SecurityReport[]>(
      "run_security_self_test",
      {},
      { op: "run_security_self_test" },
    ),
};
