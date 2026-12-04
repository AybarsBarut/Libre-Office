import { useEffect, useState, type FormEvent } from "react";
import { Replace, Search, X } from "lucide-react";
import { t } from "../../i18n";
import { useWorkspaceStore } from "../../store/workspace";

export function FindReplaceBar() {
  const open = useWorkspaceStore((s) => s.findBarOpen);
  const setOpen = useWorkspaceStore((s) => s.setFindBarOpen);
  const wordFormatActions = useWorkspaceStore((s) => s.wordFormatActions);
  const editorActions = useWorkspaceStore((s) => s.editorActions);
  const language = useWorkspaceStore((s) => s.language);

  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const dispatchFind = (query: string, replaceWith?: string, replaceAll?: boolean) => {
    const handler = editorActions.findReplace as
      | ((q: string, r?: string, all?: boolean) => void)
      | undefined;
    if (handler) {
      handler(query, replaceWith, replaceAll);
      return;
    }
    wordFormatActions.findText?.(query, replaceWith, replaceAll);
  };

  const handleFind = (e: FormEvent) => {
    e.preventDefault();
    if (!findQuery) return;
    dispatchFind(findQuery);
  };

  const handleReplace = () => {
    if (!findQuery) return;
    dispatchFind(findQuery, replaceQuery, false);
  };

  const handleReplaceAll = () => {
    if (!findQuery) return;
    dispatchFind(findQuery, replaceQuery, true);
  };

  return (
    <div
      className="glass-chrome no-print fixed right-6 top-28 z-30 flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 shadow-[var(--shadow-popover)]"
      role="region"
      aria-label={t(language, "findReplace")}
    >
      <form onSubmit={handleFind} className="flex items-center gap-1.5">
        <div className="relative flex items-center">
          <Search
            size={13}
            strokeWidth={1.75}
            className="pointer-events-none absolute left-2 text-[var(--text-muted)]"
          />
          <input
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Find..."
            aria-label="Find text"
            autoFocus
            className="w-40 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] py-1 pl-7 pr-2 text-[12px] text-[var(--text-primary)]"
          />
        </div>

        <div className="relative flex items-center">
          <Replace
            size={13}
            strokeWidth={1.75}
            className="pointer-events-none absolute left-2 text-[var(--text-muted)]"
          />
          <input
            type="text"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            placeholder="Replace with..."
            aria-label="Replace text"
            className="w-40 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] py-1 pl-7 pr-2 text-[12px] text-[var(--text-primary)]"
          />
        </div>

        <button
          type="submit"
          disabled={!findQuery}
          className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
        >
          Find
        </button>

        <button
          type="button"
          disabled={!findQuery}
          onClick={handleReplace}
          className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
        >
          Replace
        </button>

        <button
          type="button"
          disabled={!findQuery}
          onClick={handleReplaceAll}
          className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-on-accent)] transition hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
        >
          Replace All
        </button>
      </form>

      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label="Close Find and Replace"
        className="rounded-[var(--radius-sm)] p-1 text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <X size={14} strokeWidth={1.75} />
      </button>
    </div>
  );
}
