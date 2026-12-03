import { Lock, ShieldAlert, ShieldCheck, Unlock, ZoomIn, ZoomOut } from "lucide-react";
import { t } from "../../i18n";
import { useWorkspaceStore } from "../../store/workspace";
import type { CanonicalDocument } from "../../types/document";
import { formatVersionLabel, getFormatExtension } from "../welcome/NewDocumentModal";

interface WordStats {
  words: number;
  characters: number;
  pages: number;
}

function computeWordStats(doc: CanonicalDocument): WordStats {
  if (doc.body.type !== "word") return { words: 0, characters: 0, pages: 1 };
  let chars = 0;
  let words = 0;
  let pageBreaks = 0;

  for (const block of doc.body.blocks) {
    if (block.kind === "page_break") {
      pageBreaks += 1;
      continue;
    }
    if (block.kind === "paragraph") {
      const text = block.runs.map((r) => r.text).join("");
      chars += text.length;
      const trimmed = text.trim();
      if (trimmed) {
        words += trimmed.split(/\s+/).length;
      }
    } else if (block.kind === "table") {
      for (const row of block.rows) {
        for (const cell of row.cells) {
          for (const p of cell.paragraphs) {
            const text = p.runs.map((r) => r.text).join("");
            chars += text.length;
            const trimmed = text.trim();
            if (trimmed) {
              words += trimmed.split(/\s+/).length;
            }
          }
        }
      }
    }
  }

  const estimatedPages = Math.max(pageBreaks + 1, Math.ceil(Math.max(1, words) / 450));
  return { words, characters: chars, pages: estimatedPages };
}

export function StatusBar() {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const zoom = useWorkspaceStore((s) => s.zoom);
  const setZoom = useWorkspaceStore((s) => s.setZoom);
  const setSecurityDrawerOpen = useWorkspaceStore((s) => s.setSecurityDrawerOpen);
  const unlockActive = useWorkspaceStore((s) => s.unlockActive);
  const language = useWorkspaceStore((s) => s.language);

  const activeDoc = tabs.find((tab) => tab.id === activeTabId)?.doc ?? null;
  if (!activeDoc) return null;

  const { body, security, protection } = activeDoc;
  const wordStats = body.type === "word" ? computeWordStats(activeDoc) : null;

  const shieldStatus = security.quarantined
    ? {
        label: t(language, "shieldQuarantined"),
        color: "var(--status-danger)",
        bg: "var(--status-danger-bg)",
      }
    : security.findings.length > 0
      ? {
          label: t(language, "shieldWarning"),
          color: "var(--status-warning)",
          bg: "var(--status-warning-bg)",
        }
      : {
          label: t(language, "shieldSafe"),
          color: "var(--status-safe)",
          bg: "var(--status-safe-bg)",
        };

  return (
    <footer className="glass-chrome no-print flex h-7 shrink-0 items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-3 text-[11px] text-[var(--text-secondary)] select-none">
      <div className="flex min-w-0 items-center gap-3 overflow-x-auto">
        <span className="shrink-0 font-semibold text-[var(--text-primary)]">
          {getFormatExtension(activeDoc.format).toUpperCase()} ·{" "}
          {formatVersionLabel(activeDoc.detected_version)}
        </span>

        <span className="shrink-0 text-[var(--text-muted)]">{activeDoc.encoding}</span>

        {wordStats && (
          <span className="tabular-nums shrink-0">
            {wordStats.words} {t(language, "words")} · {wordStats.characters}{" "}
            {t(language, "characters")} · {wordStats.pages} {t(language, "pages")}
          </span>
        )}

        {body.type === "spreadsheet" && (
          <span className="tabular-nums shrink-0">
            {body.sheets.length} sheet(s) ·{" "}
            {body.sheets[body.active_sheet_index]?.cells.length ?? 0} cells
          </span>
        )}

        {body.type === "presentation" && (
          <span className="tabular-nums shrink-0">{body.slides.length} slide(s)</span>
        )}

        {body.type === "pdf" && (
          <span className="tabular-nums shrink-0">
            {body.page_count} {t(language, "pages")} · {body.annotations.length} annotations
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setSecurityDrawerOpen(true)}
          className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-semibold transition hover:opacity-85"
          style={{ color: shieldStatus.color, backgroundColor: shieldStatus.bg }}
        >
          {security.quarantined ? (
            <ShieldAlert size={11} strokeWidth={1.75} />
          ) : (
            <ShieldCheck size={11} strokeWidth={1.75} />
          )}
          <span>{shieldStatus.label}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (protection.is_read_only && activeDoc.source_path) {
              void unlockActive();
            }
          }}
          disabled={!protection.is_read_only || !activeDoc.source_path}
          title={protection.is_read_only ? t(language, "unlockAction") : undefined}
          className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-semibold disabled:cursor-default"
          style={{
            color: protection.is_read_only ? "var(--status-warning)" : "var(--status-safe)",
            backgroundColor: protection.is_read_only
              ? "var(--status-warning-bg)"
              : "var(--status-safe-bg)",
          }}
        >
          {protection.is_read_only ? (
            <Lock size={10} strokeWidth={1.75} />
          ) : (
            <Unlock size={10} strokeWidth={1.75} />
          )}
          <span>
            {protection.is_read_only
              ? t(language, "readOnlyLocked")
              : t(language, "readOnlyUnlocked")}
          </span>
        </button>

        <div className="hidden items-center gap-1.5 pl-1 sm:flex">
          <button
            type="button"
            onClick={() => setZoom(zoom - 10)}
            aria-label="Zoom out"
            className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <ZoomOut size={12} strokeWidth={1.75} />
          </button>
          <input
            type="range"
            min={50}
            max={200}
            step={5}
            value={zoom}
            aria-label={t(language, "zoom")}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="h-1 w-20 cursor-pointer accent-[var(--accent-primary)]"
          />
          <button
            type="button"
            onClick={() => setZoom(zoom + 10)}
            aria-label="Zoom in"
            className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <ZoomIn size={12} strokeWidth={1.75} />
          </button>
          <span className="tabular-nums w-9 text-right font-medium text-[var(--text-primary)]">
            {zoom}%
          </span>
        </div>
      </div>
    </footer>
  );
}
