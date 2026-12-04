import type {
  CanonicalDocument,
  DocumentKind,
  FormatId,
  FormatSupportInfo,
  QuarantineEntry,
  SecurityReport,
  UpdateCheckResult,
  UpdateInstallResult,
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
          "pptx", "pptm", "ppt", "odp", "odg", "svg", "pdf",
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

  takeStartupFiles: async (): Promise<string[]> => {
    if (!isTauriRuntime()) return [];
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string[]>("take_startup_files");
  },

  registerFileAssociations: async (): Promise<number> => {
    if (!isTauriRuntime()) {
      throw new Error("Run the standalone Windows app or register script to bind Explorer associations.");
    }
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<number>("register_file_associations");
  },

  openDefaultAppsSettings: async (): Promise<void> => {
    if (!isTauriRuntime()) {
      throw new Error("Windows Settings integration requires the desktop executable.");
    }
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<void>("open_default_apps_settings");
  },

  getAppVersion: async (): Promise<string> => {
    if (!isTauriRuntime()) return "0.3.0";
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string>("get_app_version");
  },

  checkForUpdates: async (): Promise<UpdateCheckResult> => {
    if (isTauriRuntime()) {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<UpdateCheckResult>("check_for_updates");
    }

    const currentVersion = "0.3.0";
    const res = await fetch(
      "https://api.github.com/repos/AybarsBarut/Libre-Office/releases/latest",
      {
        headers: { Accept: "application/vnd.github+json" },
      },
    );
    if (!res.ok) {
      throw new Error(`GitHub API returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      tag_name: string;
      name?: string;
      body?: string;
      published_at?: string;
      html_url: string;
      assets?: { name: string; browser_download_url: string; size: number }[];
    };
    const latestNorm = data.tag_name.replace(/^v/i, "").trim();
    const assets = data.assets ?? [];
    const zipAsset = assets.find(
      (a) => a.name.toLowerCase().endsWith(".zip") && a.name.toLowerCase().includes("windows"),
    );
    const exeAsset = assets.find((a) => a.name.toLowerCase() === "libre-office.exe");
    const chosen = zipAsset ?? exeAsset ?? null;
    const sums = assets.find((a) => a.name.toUpperCase() === "SHA256SUMS.TXT") ?? null;

    const toTuple = (v: string) =>
      v
        .split("-")[0]
        .split(".")
        .map((n) => Number.parseInt(n, 10) || 0);
    const curT = toTuple(currentVersion);
    const latT = toTuple(latestNorm);
    const updateAvailable =
      latT[0] > curT[0] ||
      (latT[0] === curT[0] && latT[1] > curT[1]) ||
      (latT[0] === curT[0] && latT[1] === curT[1] && latT[2] > curT[2]);

    return {
      current_version: currentVersion,
      latest_version: latestNorm,
      tag_name: data.tag_name,
      update_available: updateAvailable,
      release_name: data.name || data.tag_name,
      release_notes: data.body || "",
      published_at: data.published_at || "",
      html_url: data.html_url,
      asset_name: chosen?.name ?? null,
      asset_url: chosen?.browser_download_url ?? null,
      asset_size: chosen?.size ?? null,
      checksums_url: sums?.browser_download_url ?? null,
      repo: "AybarsBarut/Libre-Office",
    };
  },

  installGithubUpdate: async (info: UpdateCheckResult): Promise<UpdateInstallResult> => {
    if (!isTauriRuntime()) {
      throw new Error(
        "Automatic executable replacement requires running the standalone Windows desktop app.",
      );
    }
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<UpdateInstallResult>("install_github_update", { info });
  },

  openExternalUrl: async (url: string): Promise<void> => {
    if (isTauriRuntime()) {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<void>("open_external_url", { url });
    }
    window.open(url, "_blank", "noopener,noreferrer");
  },
};
