import { useEffect } from "react";
import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X, XCircle } from "lucide-react";
import { TitleBar } from "./components/chrome/TitleBar";
import { RibbonToolbar } from "./components/chrome/RibbonToolbar";
import { ContextualInspector } from "./components/chrome/ContextualInspector";
import { StatusBar } from "./components/chrome/StatusBar";
import { WelcomeHub } from "./components/welcome/WelcomeHub";
import { NewDocumentModal } from "./components/welcome/NewDocumentModal";
import { QuarantineVaultModal } from "./components/welcome/QuarantineVaultModal";
import { WordEditor } from "./components/editors/WordEditor";
import { PdfEditor } from "./components/editors/PdfEditor";
import { SpreadsheetEditor } from "./components/editors/SpreadsheetEditor";
import { PresentationEditor } from "./components/editors/PresentationEditor";
import { SecurityDrawer } from "./components/overlays/SecurityDrawer";
import { ConvertModal } from "./components/overlays/ConvertModal";
import { PrintPreviewModal } from "./components/overlays/PrintPreviewModal";
import { FindReplaceBar } from "./components/overlays/FindReplaceBar";
import { UpdateModal } from "./components/overlays/UpdateModal";
import { ipc, isTauriRuntime } from "./lib/ipc";
import { useWorkspaceStore } from "./store/workspace";
import { t } from "./i18n";

function normalizeLocalPath(p?: string | null): string {
  return (p ?? "").replace(/\//g, "\\").trim().toLowerCase();
}

export function App() {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const language = useWorkspaceStore((s) => s.language);
  const loading = useWorkspaceStore((s) => s.loading);
  const toasts = useWorkspaceStore((s) => s.toasts);
  const dismissToast = useWorkspaceStore((s) => s.dismissToast);
  const bootstrap = useWorkspaceStore((s) => s.bootstrap);
  const saveActive = useWorkspaceStore((s) => s.saveActive);
  const setFindBarOpen = useWorkspaceStore((s) => s.setFindBarOpen);
  const setPrintPreviewOpen = useWorkspaceStore((s) => s.setPrintPreviewOpen);
  const setSecurityDrawerOpen = useWorkspaceStore((s) => s.setSecurityDrawerOpen);
  const openFile = useWorkspaceStore((s) => s.openFile);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openSanitizedCopy = useWorkspaceStore((s) => s.openSanitizedCopy);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    const handleIncomingFiles = async (paths: string[]) => {
      for (const filePath of paths) {
        const targetNorm = normalizeLocalPath(filePath);
        if (!targetNorm) continue;
        const existing = useWorkspaceStore
          .getState()
          .tabs.find((tab) => normalizeLocalPath(tab.doc.source_path) === targetNorm);
        if (existing) {
          setActiveTab(existing.id);
        } else {
          await openFile(filePath);
        }
      }
    };

    let unlisten: (() => void) | undefined;
    let disposed = false;

    void ipc.takeStartupFiles().then((files) => {
      if (!disposed && files.length > 0) {
        void handleIncomingFiles(files);
      }
    });

    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const disposeFn = await listen<string[]>("open-file-requested", (event) => {
        if (Array.isArray(event.payload)) {
          void handleIncomingFiles(event.payload);
        }
      });
      if (disposed) {
        disposeFn();
      } else {
        unlisten = disposeFn;
      }
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [openFile, setActiveTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveActive();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFindBarOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setPrintPreviewOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saveActive, setFindBarOpen, setPrintPreviewOpen]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div className="no-print">
        <TitleBar />
        {activeTab && <RibbonToolbar />}
      </div>

      {activeTab && activeTab.doc.security.quarantined && (
        <div
          role="alert"
          className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-[var(--status-danger)]/25 bg-[var(--status-danger-bg)] px-4 py-2.5 text-xs"
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--status-danger)]" strokeWidth={1.75} />
            <div>
              <span className="font-semibold text-[var(--status-danger)]">
                {t(language, "quarantineBannerTitle")}:
              </span>{" "}
              <span className="text-[var(--text-primary)]">
                {t(language, "quarantineBannerDesc")} ({activeTab.doc.security.findings.length} findings)
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSecurityDrawerOpen(true)}
              className="rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Inspect Threats
            </button>
            {activeTab.doc.source_path && (
              <button
                type="button"
                onClick={() => void openSanitizedCopy(activeTab.doc.source_path!)}
                className="rounded-[var(--radius-sm)] bg-[var(--status-danger)] px-2.5 py-1 font-medium text-white hover:opacity-90"
              >
                {t(language, "sanitizeOpenAction")}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="no-print">
            <FindReplaceBar />
          </div>

          {!activeTab ? (
            <WelcomeHub />
          ) : activeTab.doc.body.type === "word" ? (
            <WordEditor doc={activeTab.doc} />
          ) : activeTab.doc.body.type === "spreadsheet" ? (
            <SpreadsheetEditor doc={activeTab.doc} />
          ) : activeTab.doc.body.type === "presentation" ? (
            <PresentationEditor doc={activeTab.doc} />
          ) : (
            <PdfEditor doc={activeTab.doc} />
          )}
        </main>

        {activeTab && inspectorOpen && (
          <div className="no-print flex">
            <ContextualInspector />
          </div>
        )}
      </div>

      <div className="no-print">
        <StatusBar />
      </div>

      {/* Modals & Drawers */}
      <NewDocumentModal />
      <QuarantineVaultModal />
      <SecurityDrawer />
      <ConvertModal />
      <PrintPreviewModal />
      <UpdateModal />

      {/* Loading Indicator */}
      {loading && (
        <div
          aria-live="polite"
          className="no-print fixed bottom-10 right-4 z-50 flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs shadow-[var(--shadow-popover)]"
        >
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-[var(--accent-primary)] border-t-transparent" />
          <span>Processing in isolated worker...</span>
        </div>
      )}

      {/* Toasts */}
      {toasts.length > 0 && (
        <div className="no-print fixed bottom-10 left-4 z-50 flex max-w-md flex-col gap-2">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs shadow-[var(--shadow-popover)]"
            >
              {toast.kind === "success" && (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-safe)]" strokeWidth={1.75} />
              )}
              {toast.kind === "warning" && (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" strokeWidth={1.75} />
              )}
              {toast.kind === "error" && (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]" strokeWidth={1.75} />
              )}
              {toast.kind === "info" && (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-info)]" strokeWidth={1.75} />
              )}
              <span className="flex-1 text-[var(--text-primary)]">{toast.message}</span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(toast.id)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
