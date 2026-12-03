import { useEffect } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { t } from "../../i18n";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { useWorkspaceStore } from "../../store/workspace";

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateModal() {
  const open = useWorkspaceStore((s) => s.updateModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setUpdateModalOpen);
  const appVersion = useWorkspaceStore((s) => s.appVersion);
  const updateChecking = useWorkspaceStore((s) => s.updateChecking);
  const updateInstalling = useWorkspaceStore((s) => s.updateInstalling);
  const updateInfo = useWorkspaceStore((s) => s.updateInfo);
  const updateError = useWorkspaceStore((s) => s.updateError);
  const checkForUpdates = useWorkspaceStore((s) => s.checkForUpdates);
  const installUpdate = useWorkspaceStore((s) => s.installUpdate);
  const language = useWorkspaceStore((s) => s.language);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !updateInstalling) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, updateInstalling, setOpen]);

  if (!open) return null;

  const canAutoInstall = Boolean(
    updateInfo?.update_available && updateInfo.asset_url && isTauriRuntime(),
  );

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-modal-title"
    >
      <div className="w-full max-w-lg rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-modal)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-active)] text-[var(--accent-primary)]">
              <RefreshCw
                size={17}
                strokeWidth={1.75}
                className={updateChecking ? "animate-spin" : ""}
              />
            </div>
            <div>
              <h2
                id="update-modal-title"
                className="text-[15px] font-semibold text-[var(--text-primary)]"
              >
                {t(language, "updateModalTitle")}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                GitHub Releases · AybarsBarut/Libre-Office
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={updateInstalling}
            onClick={() => setOpen(false)}
            aria-label={t(language, "cancelBtn")}
            className="rounded-[var(--radius-sm)] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                {t(language, "currentVersionLabel")}
              </div>
              <div className="mt-1 tabular-nums text-[16px] font-semibold text-[var(--text-primary)]">
                v{updateInfo?.current_version ?? appVersion}
              </div>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                {t(language, "latestVersionLabel")}
              </div>
              <div className="mt-1 tabular-nums text-[16px] font-semibold text-[var(--text-primary)]">
                {updateChecking
                  ? "..."
                  : updateInfo
                    ? `v${updateInfo.latest_version}`
                    : "--"}
              </div>
            </div>
          </div>

          {updateChecking && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
              {t(language, "checkingUpdatesStatus")}
            </div>
          )}

          {updateError && (
            <div className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/30 bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-[12px] text-[var(--status-danger)]">
              {updateError}
            </div>
          )}

          {!updateChecking && updateInfo && (
            <div className="space-y-3">
              <div
                className="flex items-center justify-between rounded-[var(--radius-md)] border px-3.5 py-2.5 text-[12px] font-medium"
                style={{
                  borderColor: updateInfo.update_available
                    ? "var(--accent-primary)"
                    : "var(--status-safe)",
                  backgroundColor: updateInfo.update_available
                    ? "var(--bg-active)"
                    : "var(--status-safe-bg)",
                  color: updateInfo.update_available
                    ? "var(--accent-primary)"
                    : "var(--status-safe)",
                }}
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2 size={15} strokeWidth={1.75} />
                  {updateInfo.update_available
                    ? `${t(language, "updateAvailableStatus")}: v${updateInfo.latest_version}`
                    : t(language, "upToDateStatus")}
                </span>
                {updateInfo.published_at && (
                  <span className="tabular-nums text-[11px] opacity-80">
                    {updateInfo.published_at.slice(0, 10)}
                  </span>
                )}
              </div>

              {updateInfo.asset_name && (
                <div className="flex items-center justify-between rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    {updateInfo.asset_name}
                    {updateInfo.asset_size ? ` (${formatBytes(updateInfo.asset_size)})` : ""}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[var(--status-safe)]">
                    <ShieldCheck size={13} strokeWidth={1.75} />
                    {t(language, "sha256VerifiedNote")}
                  </span>
                </div>
              )}

              {updateInfo.release_notes.trim() && (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    {t(language, "releaseNotesTitle")}
                  </div>
                  <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    {updateInfo.release_notes}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={updateChecking || updateInstalling}
              onClick={() => void checkForUpdates(false)}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              <RefreshCw
                size={13}
                strokeWidth={1.75}
                className={updateChecking ? "animate-spin" : ""}
              />
              {t(language, "checkUpdatesBtn")}
            </button>
            {updateInfo?.html_url && (
              <button
                type="button"
                onClick={() => void ipc.openExternalUrl(updateInfo.html_url)}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ExternalLink size={13} strokeWidth={1.75} />
                {t(language, "openReleasePageBtn")}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {canAutoInstall && (
              <button
                type="button"
                disabled={updateInstalling || updateChecking}
                onClick={() => void installUpdate()}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
              >
                <Download size={14} strokeWidth={1.75} />
                {updateInstalling
                  ? t(language, "installingUpdateBtn")
                  : t(language, "installAndRestartBtn")}
              </button>
            )}
            <button
              type="button"
              disabled={updateInstalling}
              onClick={() => setOpen(false)}
              className="rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              {t(language, "cancelBtn")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
