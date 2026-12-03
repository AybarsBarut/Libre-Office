import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  FileText,
  FolderOpen,
  Globe,
  Moon,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sun,
  X,
} from "lucide-react";
import { t, UI_LANGUAGES, type UiLanguage } from "../../i18n";
import { isTauriRuntime } from "../../lib/ipc";
import { useWorkspaceStore } from "../../store/workspace";
import { getFormatExtension } from "../welcome/NewDocumentModal";

export function TitleBar() {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const setNewDocModalOpen = useWorkspaceStore((s) => s.setNewDocModalOpen);
  const setQuarantineModalOpen = useWorkspaceStore((s) => s.setQuarantineModalOpen);
  const openFile = useWorkspaceStore((s) => s.openFile);
  const quarantineList = useWorkspaceStore((s) => s.quarantineList);
  const language = useWorkspaceStore((s) => s.language);
  const setLanguage = useWorkspaceStore((s) => s.setLanguage);
  const theme = useWorkspaceStore((s) => s.theme);
  const toggleTheme = useWorkspaceStore((s) => s.toggleTheme);
  const loading = useWorkspaceStore((s) => s.loading);
  const appVersion = useWorkspaceStore((s) => s.appVersion);
  const updateInfo = useWorkspaceStore((s) => s.updateInfo);
  const updateChecking = useWorkspaceStore((s) => s.updateChecking);
  const setUpdateModalOpen = useWorkspaceStore((s) => s.setUpdateModalOpen);
  const checkForUpdates = useWorkspaceStore((s) => s.checkForUpdates);

  const handleOpenUpdateModal = () => {
    setUpdateModalOpen(true);
    if (!updateInfo && !updateChecking) {
      void checkForUpdates(false);
    }
  };

  const [pathPopoverOpen, setPathPopoverOpen] = useState(false);
  const [quickPath, setQuickPath] = useState("");
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pathPopoverOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPathPopoverOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setPathPopoverOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClickOutside);
    };
  }, [pathPopoverOpen]);

  const handleOpenButtonClick = async () => {
    if (isTauriRuntime()) {
      await openFile();
    } else {
      setPathPopoverOpen((prev) => !prev);
    }
  };

  const handleQuickOpenSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = quickPath.trim();
    if (!trimmed) return;
    setPathPopoverOpen(false);
    setQuickPath("");
    await openFile(trimmed);
  };

  return (
    <header className="glass-chrome no-print relative z-30 flex h-11 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 select-none">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div className="flex shrink-0 items-center gap-2 pr-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] shadow-xs">
            <FileText size={15} strokeWidth={1.75} />
          </div>
          <span className="hidden text-[13px] font-semibold tracking-tight text-[var(--text-primary)] sm:inline">
            {t(language, "appName")}
          </span>
        </div>

        <nav
          aria-label="Open documents"
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1"
        >
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const extLabel = getFormatExtension(tab.doc.format).toUpperCase();
            return (
              <div
                key={tab.id}
                role="tab"
                tabIndex={0}
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setActiveTab(tab.id);
                  }
                }}
                className={`group flex max-w-[220px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 py-1 text-[12px] transition ${
                  isActive
                    ? "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs"
                    : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="shrink-0 rounded-[4px] bg-[var(--bg-active)] px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-[var(--accent-primary)]">
                  {extLabel}
                </span>
                <span className="truncate font-medium">{tab.doc.title}</span>
                {tab.dirty && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]"
                    title="Unsaved changes"
                    aria-label="Unsaved changes"
                  />
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  aria-label={`Close ${tab.doc.title}`}
                  className="ml-0.5 rounded p-0.5 text-[var(--text-muted)] opacity-75 transition hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)] group-hover:opacity-100"
                >
                  <X size={12} strokeWidth={1.75} />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setNewDocModalOpen(true)}
            aria-label={t(language, "newDocument")}
            title={t(language, "newDocument")}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Plus size={15} strokeWidth={1.75} />
          </button>
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleOpenButtonClick()}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            <FolderOpen size={14} strokeWidth={1.75} />
            <span className="hidden md:inline">{t(language, "openFile")}</span>
          </button>

          {pathPopoverOpen && (
            <div className="glass-chrome absolute right-0 top-full z-50 mt-2 w-80 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-popover)]">
              <form onSubmit={(e) => void handleQuickOpenSubmit(e)} className="space-y-2">
                <label
                  htmlFor="titlebar-quick-open-path"
                  className="block text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Open Local File Path
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="titlebar-quick-open-path"
                    type="text"
                    value={quickPath}
                    onChange={(e) => setQuickPath(e.target.value)}
                    placeholder={t(language, "openPathPlaceholder")}
                    autoFocus
                    className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)]"
                  />
                  <button
                    type="submit"
                    disabled={!quickPath.trim() || loading}
                    className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                  >
                    Open
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setQuarantineModalOpen(true)}
          aria-label={t(language, "quarantineVault")}
          title={t(language, "quarantineVault")}
          className="relative inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
        >
          <ShieldAlert
            size={14}
            strokeWidth={1.75}
            style={{
              color:
                quarantineList.length > 0 ? "var(--status-danger)" : "var(--text-secondary)",
            }}
          />
          <span className="hidden lg:inline">{t(language, "quarantineVault")}</span>
          {quarantineList.length > 0 && (
            <span
              className="tabular-nums rounded-[var(--radius-pill)] px-1.5 py-0.5 text-[10px] font-bold leading-none"
              style={{
                backgroundColor: "var(--status-danger)",
                color: "var(--text-on-accent)",
              }}
            >
              {quarantineList.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={handleOpenUpdateModal}
          aria-label={t(language, "checkUpdatesBtn")}
          title={t(language, "checkUpdatesBtn")}
          className={`inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 py-1 text-[11px] font-medium transition ${
            updateInfo?.update_available
              ? "border-[var(--accent-primary)] bg-[var(--bg-active)] text-[var(--accent-primary)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          }`}
        >
          <RefreshCw
            size={12}
            strokeWidth={1.75}
            className={updateChecking ? "animate-spin" : ""}
          />
          <span className="tabular-nums">v{appVersion}</span>
          {updateInfo?.update_available && (
            <span className="hidden rounded-[var(--radius-pill)] bg-[var(--accent-primary)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--text-on-accent)] xl:inline">
              {t(language, "updateAvailableBadge")}
            </span>
          )}
        </button>

        <div className="flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1">
          <Globe size={13} strokeWidth={1.75} className="text-[var(--text-muted)]" />
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as UiLanguage)}
            aria-label="UI Language"
            className="bg-transparent text-[11px] font-medium text-[var(--text-primary)] focus:outline-none"
          >
            {UI_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code} className="bg-[var(--bg-surface)]">
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={t(language, "themeToggle")}
          title={t(language, "themeToggle")}
          className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
        >
          {theme === "dark" ? (
            <Sun size={14} strokeWidth={1.75} />
          ) : (
            <Moon size={14} strokeWidth={1.75} />
          )}
        </button>
      </div>
    </header>
  );
}
