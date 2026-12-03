import { useRef, useState, type DragEvent, type FormEvent } from "react";
import {
  AppWindow,
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { t } from "../../i18n";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { useWorkspaceStore } from "../../store/workspace";
import type { DocumentKind, SecurityReport } from "../../types/document";
import { FALLBACK_FORMATS, formatVersionLabel } from "./NewDocumentModal";

type KindFilter = "all" | DocumentKind;

const KIND_FILTERS: { id: KindFilter; label: string }[] = [
  { id: "all", label: "All Formats" },
  { id: "word", label: "Word" },
  { id: "spreadsheet", label: "Spreadsheet" },
  { id: "presentation", label: "Presentation" },
  { id: "pdf", label: "PDF" },
  { id: "plain_text", label: "Plain Text" },
];

export function WelcomeHub() {
  const language = useWorkspaceStore((s) => s.language);
  const formats = useWorkspaceStore((s) => s.formats);
  const quarantineList = useWorkspaceStore((s) => s.quarantineList);
  const loading = useWorkspaceStore((s) => s.loading);
  const openFile = useWorkspaceStore((s) => s.openFile);
  const setNewDocModalOpen = useWorkspaceStore((s) => s.setNewDocModalOpen);
  const setQuarantineModalOpen = useWorkspaceStore((s) => s.setQuarantineModalOpen);
  const setUpdateModalOpen = useWorkspaceStore((s) => s.setUpdateModalOpen);
  const checkForUpdates = useWorkspaceStore((s) => s.checkForUpdates);
  const runSelfTest = useWorkspaceStore((s) => s.runSelfTest);
  const addToast = useWorkspaceStore((s) => s.addToast);

  const [pathInput, setPathInput] = useState("");
  const [dragging, setDragging] = useState(false);
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [selfTestReports, setSelfTestReports] = useState<SecurityReport[] | null>(null);
  const [runningSelfTest, setRunningSelfTest] = useState(false);
  const [registeringAssoc, setRegisteringAssoc] = useState(false);

  const pathInputRef = useRef<HTMLInputElement | null>(null);
  const catalog = formats.length > 0 ? formats : FALLBACK_FORMATS;
  const filteredFormats =
    kindFilter === "all" ? catalog : catalog.filter((f) => f.kind === kindFilter);

  const handleOpenPathSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = pathInput.trim();
    if (!trimmed) return;
    await openFile(trimmed);
  };

  const handleOpenAction = async () => {
    if (isTauriRuntime()) {
      await openFile();
    } else {
      pathInputRef.current?.focus();
    }
  };

  const handleSelfTest = async () => {
    setRunningSelfTest(true);
    try {
      const reports = await runSelfTest();
      setSelfTestReports(reports);
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setRunningSelfTest(false);
    }
  };

  const handleRegisterAssociations = async () => {
    setRegisteringAssoc(true);
    try {
      const count = await ipc.registerFileAssociations();
      addToast(
        "success",
        `Windows "Birlikte ac" ve Varsayilan Uygulamalar kaydi ${count} uzanti icin guncellendi.`,
      );
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setRegisteringAssoc(false);
    }
  };

  const handleOpenDefaultApps = async () => {
    try {
      await ipc.openDefaultAppsSettings();
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleCheckUpdates = () => {
    setUpdateModalOpen(true);
    void checkForUpdates(false);
  };

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = () => {
    setDragging(false);
  };

  const handleDrop = async (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);

    const droppedFile = e.dataTransfer.files?.[0] as (File & { path?: string }) | undefined;
    const filePath = droppedFile?.path || e.dataTransfer.getData("text/plain")?.trim();

    if (filePath && (filePath.includes("/") || filePath.includes("\\"))) {
      await openFile(filePath);
      return;
    }

    if (droppedFile) {
      addToast(
        "info",
        `Browser sandbox cannot read absolute path for "${droppedFile.name}". Paste its full local path above to open it.`,
      );
      pathInputRef.current?.focus();
    }
  };

  return (
    <div className="no-print flex-1 overflow-y-auto px-6 py-8">
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
            <ShieldCheck size={14} strokeWidth={1.75} style={{ color: "var(--status-safe)" }} />
            <span>Zero-Execution Sandbox & Surgical XML Engine</span>
          </div>
          <h1 className="text-[28px] font-semibold tracking-tight text-[var(--text-primary)]">
            {t(language, "emptyTabsTitle")}
          </h1>
          <p className="max-w-3xl text-[14px] leading-relaxed text-[var(--text-secondary)]">
            {t(language, "emptyTabsSubtitle")}
          </p>
        </header>

        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => setNewDocModalOpen(true)}
            className="group flex flex-col items-start gap-2.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left shadow-xs transition hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)]"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-active)] text-[var(--accent-primary)]">
              <FilePlus2 size={18} strokeWidth={1.75} />
            </div>
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                New Version-Targeted Document
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Word 2007-365, ODF 1.1-1.3, Excel, PPT, PDF
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleOpenAction()}
            className="group flex flex-col items-start gap-2.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left shadow-xs transition hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)]"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-muted)] text-[var(--text-primary)]">
              <FolderOpen size={18} strokeWidth={1.75} />
            </div>
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                Open Any Document
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Auto-detect version, unlock read-only, scan threats
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setQuarantineModalOpen(true)}
            className="group flex flex-col items-start gap-2.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left shadow-xs transition hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)]"
          >
            <div className="flex w-full items-center justify-between">
              <div
                className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)]"
                style={{
                  backgroundColor: "var(--status-danger-bg)",
                  color: "var(--status-danger)",
                }}
              >
                <ShieldAlert size={18} strokeWidth={1.75} />
              </div>
              <span className="tabular-nums rounded-[var(--radius-pill)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                {quarantineList.length}
              </span>
            </div>
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                {t(language, "quarantineVault")}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Inspect isolated payloads & sanitize safe copies
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={runningSelfTest}
            onClick={() => void handleSelfTest()}
            className="group flex flex-col items-start gap-2.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left shadow-xs transition hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
          >
            <div
              className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)]"
              style={{
                backgroundColor: "var(--status-safe-bg)",
                color: "var(--status-safe)",
              }}
            >
              <ShieldCheck size={18} strokeWidth={1.75} />
            </div>
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                {runningSelfTest ? "Running Security Probes..." : t(language, "securitySelfTest")}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Verify VBA, DDE, XXE, PDF JS & SVG defenses
              </div>
            </div>
          </button>
        </section>

        {selfTestReports && (
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                <CheckCircle2 size={16} strokeWidth={1.75} style={{ color: "var(--status-safe)" }} />
                <span>Security Self-Test Probes ({selfTestReports.length} verified)</span>
              </div>
              <button
                type="button"
                onClick={() => setSelfTestReports(null)}
                className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Dismiss
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {selfTestReports.map((rep, idx) => (
                <div
                  key={`${rep.sha256}-${idx}`}
                  className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-[11px]"
                >
                  <div className="flex items-center justify-between font-semibold text-[var(--text-primary)]">
                    <span className="truncate">{rep.detected_mime}</span>
                    <span
                      className="rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px]"
                      style={{
                        color: rep.quarantined ? "var(--status-danger)" : "var(--status-safe)",
                        backgroundColor: rep.quarantined
                          ? "var(--status-danger-bg)"
                          : "var(--status-safe-bg)",
                      }}
                    >
                      {rep.quarantined ? "BLOCKED" : rep.risk_level.toUpperCase()}
                    </span>
                  </div>
                  <div className="mt-1 text-[var(--text-secondary)]">
                    Findings: {rep.findings.length} · Exec Blocked:{" "}
                    {rep.code_execution_blocked ? "Yes" : "No"}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={(e) => void handleDrop(e)}
          className={`rounded-[var(--radius-lg)] border-2 border-dashed p-5 transition ${
            dragging
              ? "border-[var(--accent-primary)] bg-[var(--bg-active)]"
              : "border-[var(--border-strong)] bg-[var(--bg-surface)]"
          }`}
        >
          <form onSubmit={(e) => void handleOpenPathSubmit(e)} className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <input
                ref={pathInputRef}
                type="text"
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                placeholder={t(language, "openPathPlaceholder")}
                aria-label="Local document path"
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-[13px] text-[var(--text-primary)]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !pathInput.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2.5 text-[13px] font-medium text-[var(--text-on-accent)] transition hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              <FolderOpen size={15} strokeWidth={1.75} />
              {t(language, "openFile")}
            </button>
          </form>
          <div className="mt-3 flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
            <Upload size={14} strokeWidth={1.75} />
            <span>{t(language, "dropHint")}</span>
          </div>
        </section>

        <section className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
            <AppWindow size={15} strokeWidth={1.75} className="text-[var(--accent-primary)]" />
            <span>Windows Explorer & GitHub Releases</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={registeringAssoc}
              onClick={() => void handleRegisterAssociations()}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              <AppWindow size={13} strokeWidth={1.75} />
              {t(language, "winAssociateBtn")}
            </button>
            <button
              type="button"
              onClick={() => void handleOpenDefaultApps()}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ExternalLink size={13} strokeWidth={1.75} />
              {t(language, "winDefaultAppsBtn")}
            </button>
            <button
              type="button"
              onClick={handleCheckUpdates}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-active)] px-3 py-1.5 text-[12px] font-medium text-[var(--accent-primary)] transition hover:opacity-90"
            >
              <RefreshCw size={13} strokeWidth={1.75} />
              {t(language, "checkUpdatesBtn")}
            </button>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              {t(language, "supportedFormatsTitle")}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              {KIND_FILTERS.map((kf) => (
                <button
                  key={kf.id}
                  type="button"
                  onClick={() => setKindFilter(kf.id)}
                  className={`rounded-[var(--radius-pill)] px-3 py-1 text-[11px] font-medium transition ${
                    kindFilter === kf.id
                      ? "bg-[var(--accent-primary)] text-[var(--text-on-accent)]"
                      : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {kf.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredFormats.map((fmt) => (
              <div
                key={fmt.format}
                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-[var(--radius-sm)] bg-[var(--bg-active)] px-2 py-0.5 text-[11px] font-bold uppercase text-[var(--accent-primary)]">
                        .{fmt.extension}
                      </span>
                      <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                        {fmt.label}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1">
                    {fmt.can_edit_surgical && (
                      <span
                        className="rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          color: "var(--status-safe)",
                          backgroundColor: "var(--status-safe-bg)",
                        }}
                      >
                        Surgical XML
                      </span>
                    )}
                    {fmt.can_unlock_protection && (
                      <span
                        className="rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          color: "var(--status-info)",
                          backgroundColor: "var(--status-info-bg)",
                        }}
                      >
                        Unlock
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {fmt.available_versions.map((ver) => (
                    <span
                      key={ver}
                      className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                    >
                      {formatVersionLabel(ver)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
