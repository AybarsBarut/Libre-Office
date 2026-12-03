import { useEffect } from "react";
import { RefreshCw, ShieldAlert, ShieldCheck, Sparkles, Trash2, X } from "lucide-react";
import { t } from "../../i18n";
import { isTauriRuntime, pickSaveFilePath } from "../../lib/ipc";
import { useWorkspaceStore } from "../../store/workspace";
import type { QuarantineEntry } from "../../types/document";
import { getRiskMeta } from "../overlays/SecurityDrawer";

function buildSafeCopyPath(entry: QuarantineEntry): string {
  const base = entry.original_path || entry.quarantined_path || entry.original_name;
  const match = /\.([^.\\/]+)$/.exec(base);
  const rawExt = match ? match[1].toLowerCase() : "docx";
  const safeExt =
    rawExt === "docm"
      ? "docx"
      : rawExt === "xlsm"
        ? "xlsx"
        : rawExt === "pptm"
          ? "pptx"
          : rawExt;
  if (match) {
    return base.replace(/\.([^.\\/]+)$/, `.safe.${safeExt}`);
  }
  return `${base}.safe.${safeExt}`;
}

export function QuarantineVaultModal() {
  const open = useWorkspaceStore((s) => s.quarantineModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setQuarantineModalOpen);
  const quarantineList = useWorkspaceStore((s) => s.quarantineList);
  const refreshQuarantine = useWorkspaceStore((s) => s.refreshQuarantine);
  const sanitizeFromQuarantine = useWorkspaceStore((s) => s.sanitizeFromQuarantine);
  const deleteQuarantine = useWorkspaceStore((s) => s.deleteQuarantine);
  const loading = useWorkspaceStore((s) => s.loading);
  const language = useWorkspaceStore((s) => s.language);

  useEffect(() => {
    if (open) {
      void refreshQuarantine();
    }
  }, [open, refreshQuarantine]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const handleSanitize = async (entry: QuarantineEntry) => {
    let destPath: string | null = null;
    if (isTauriRuntime()) {
      const ext = entry.original_name.split(".").pop()?.toLowerCase() ?? "docx";
      const safeExt =
        ext === "docm" ? "docx" : ext === "xlsm" ? "xlsx" : ext === "pptm" ? "pptx" : ext;
      destPath = await pickSaveFilePath(`safe_${entry.original_name}`, safeExt);
      if (!destPath) return;
    } else {
      destPath = buildSafeCopyPath(entry);
    }
    await sanitizeFromQuarantine(entry.id, destPath);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quarantine-modal-title"
      onClick={() => setOpen(false)}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-2xl flex-col rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-popover)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)]"
              style={{
                backgroundColor: "var(--status-danger-bg)",
                color: "var(--status-danger)",
              }}
            >
              <ShieldAlert size={17} strokeWidth={1.75} />
            </div>
            <div>
              <h2 id="quarantine-modal-title" className="text-[14px] font-semibold text-[var(--text-primary)]">
                {t(language, "quarantineVault")}
              </h2>
              <p className="tabular-nums text-[11px] text-[var(--text-muted)]">
                {quarantineList.length} isolated artifact(s)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void refreshQuarantine()}
              aria-label="Refresh Quarantine Vault"
              className="rounded-[var(--radius-sm)] p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw size={15} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close Quarantine Vault"
              className="rounded-[var(--radius-sm)] p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {quarantineList.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-6 py-12 text-center">
              <ShieldCheck size={28} strokeWidth={1.75} style={{ color: "var(--status-safe)" }} />
              <div className="mt-3 text-[13px] font-semibold text-[var(--text-primary)]">
                Quarantine Vault is Clean
              </div>
              <p className="mt-1 max-w-sm text-[12px] text-[var(--text-muted)]">
                Documents containing macros, DDE payloads, PDF JavaScript, or external exploit triggers
                are automatically isolated here before rendering.
              </p>
            </div>
          ) : (
            quarantineList.map((entry) => {
              const risk = getRiskMeta(entry.risk_level);
              return (
                <div
                  key={entry.id}
                  className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                          {entry.original_name}
                        </span>
                        <span
                          className="rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-semibold"
                          style={{ color: risk.color, backgroundColor: risk.bg }}
                        >
                          {risk.label}
                        </span>
                        <span className="tabular-nums rounded-[var(--radius-pill)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                          {entry.findings_count} findings
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{entry.summary}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
                        <span title={entry.sha256}>
                          SHA-256:{" "}
                          <code
                            className="text-[var(--text-primary)]"
                            style={{ fontFamily: "var(--font-mono)" }}
                          >
                            {entry.sha256.slice(0, 16)}...
                          </code>
                        </span>
                        <span className="tabular-nums">{entry.quarantined_at}</span>
                      </div>
                      {entry.original_path && (
                        <div className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                          Source: {entry.original_path}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void handleSanitize(entry)}
                        className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-on-accent)] transition hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                      >
                        <Sparkles size={13} strokeWidth={1.75} />
                        {t(language, "sanitizeOpenAction")}
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void deleteQuarantine(entry.id)}
                        aria-label={`Delete ${entry.original_name}`}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--status-danger)] transition hover:bg-[var(--status-danger-bg)] disabled:opacity-50"
                      >
                        <Trash2 size={13} strokeWidth={1.75} />
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
