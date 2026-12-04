import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export interface RibbonButtonProps {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  tone?: "default" | "accent" | "danger" | "warning";
  iconOnly?: boolean;
  compact?: boolean;
}

export function RibbonButton({
  label,
  icon,
  onClick,
  disabled,
  active,
  tone = "default",
  iconOnly,
  compact,
}: RibbonButtonProps) {
  const toneClasses =
    tone === "accent"
      ? "bg-[var(--accent-primary)] text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] border-transparent"
      : tone === "danger"
        ? "border-[var(--status-danger)] text-[var(--status-danger)] bg-[var(--status-danger-bg)] hover:opacity-90"
        : tone === "warning"
          ? "border-[var(--status-warning)] text-[var(--status-warning)] bg-[var(--status-warning-bg)] hover:opacity-90"
          : active
            ? "border-[var(--accent-primary)] bg-[var(--bg-active)] text-[var(--accent-primary)]"
            : "border-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={iconOnly ? label : undefined}
      aria-pressed={active}
      className={`inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border ${
        compact ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-1 text-[12px]"
      } font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${toneClasses}`}
    >
      {icon}
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}

export function RibbonDivider() {
  return <div className="mx-1 h-5 w-px shrink-0 bg-[var(--border-subtle)]" />;
}

export function RibbonGroup({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-0.5">{children}</div>;
}

export function RibbonSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-col justify-between gap-0.5 border-r border-[var(--border-subtle)] pr-2 mr-1 last:border-r-0 last:pr-0 last:mr-0">
      <div className="flex flex-wrap items-center gap-0.5">{children}</div>
      <div className="text-center text-[9px] font-medium uppercase tracking-wider text-[var(--text-muted)] leading-none">
        {title}
      </div>
    </div>
  );
}

export function RibbonLabel({ children }: { children: ReactNode }) {
  return <span className="px-1 text-[11px] text-[var(--text-muted)]">{children}</span>;
}

export interface RibbonSelectProps {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  width?: string;
}

export function RibbonSelect({ label, value, options, onChange, disabled, width }: RibbonSelectProps) {
  return (
    <select
      aria-label={label}
      title={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      style={width ? { width } : undefined}
      className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)] disabled:opacity-40"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export interface RibbonColorProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  compact?: boolean;
}

export function RibbonColor({ label, value, onChange, disabled, compact }: RibbonColorProps) {
  return (
    <label
      title={label}
      className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-transparent px-1.5 py-0.5 text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
    >
      {!compact && <span>{label}</span>}
      <input
        type="color"
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
      />
    </label>
  );
}

export interface RibbonPopoverButtonProps {
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}

export function RibbonPopoverButton({
  label,
  icon,
  disabled,
  children,
}: RibbonPopoverButtonProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        title={label}
        className={`inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-1 text-[11px] font-medium transition disabled:opacity-40 ${
          open
            ? "border-[var(--accent-primary)] bg-[var(--bg-active)] text-[var(--accent-primary)]"
            : "border-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        }`}
      >
        {icon}
        <span>{label}</span>
        <ChevronDown size={11} />
      </button>
      {open && (
        <div className="glass-chrome absolute left-0 top-full z-50 mt-1.5 min-w-[240px] rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-popover)]">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
