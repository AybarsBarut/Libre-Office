import { useEffect } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileWarning,
  GlobeLock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  X,
} from "lucide-react";
import { t } from "../../i18n";
import { useWorkspaceStore } from "../../store/workspace";
import type { RiskLevel, ThreatSeverity } from "../../types/document";

export interface RiskMeta {
  label: string;
  color: string;
  bg: string;
}

export function getRiskMeta(level: RiskLevel | ThreatSeverity): RiskMeta {
  switch (level) {
    case "critical":
    case "high":
      return {
        label: level.toUpperCase(),
        color: "var(--status-danger)",
        bg: "var(--status-danger-bg)",
      };
    case "medium":
    case "low":
      return {
        label: level.toUpperCase(),
        color: "var(--status-warning)",
        bg: "var(--status-warning-bg)",
      };
    case "info":
      return {
        label: "INFO",
        color: "var(--status-info)",
        bg: "var(--status-info-bg)",
      };
    default:
      return {
        label: "SAFE",
        color: "var(--status-safe)",
        bg: "var(--status-safe-bg)",
      };
  }
}

export function SecurityDrawer() {
  const open = useWorkspaceStore((s) => s.securityDrawerOpen);
  const setOpen = useWorkspaceStore((s) => s.setSecurityDrawerOpen);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const openSanitizedCopy = useWorkspaceStore((s) => s.openSanitizedCopy);
  const loading = useWorkspaceStore((s) => s.loading);
  const language = useWorkspaceStore((s) => s.language);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open || !activeTab) return null;

  const { doc } = activeTab;
  const { security } = doc;
  const riskMeta = getRiskMeta(security.risk_level);

  return (
    <div
      className="no-print fixed inset-0 z-40 flex justify-end bg-black/25 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-drawer-title"
      onClick={() => setOpen(false)}
    >
      <aside
        className="glass-chrome flex h-full w-full max-w-[430px] flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-popover)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            {security.quarantined ? (
              <ShieldAlert size={18} strokeWidth={1.75} style={{ color: "var(--status-danger)" }} />
            ) : (
              <ShieldCheck size={18} strokeWidth={1.75} style={{ color: "var(--status-safe)" }} />
            )}
            <div>
              <h2 id="security-drawer-title" className="text-[14px] font-semibold text-[var(--text-primary)]">
                Security Shield Report
              </h2>
              <p className="max-w-[260px] truncate text-[11px] text-[var(--text-muted)]">
                {doc.title}.{doc.format}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Security Drawer"
            className="rounded-[var(--radius-sm)] p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex items-center justify-between rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Sandbox Risk Assessment
              </div>
              <div className="mt-1 flex items-center gap-2">
                <span
                  className="inline-flex items-center rounded-[var(--radius-pill)] px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{ color: riskMeta.color, backgroundColor: riskMeta.bg }}
                >
                  {riskMeta.label}
                </span>
                {security.quarantined && (
                  <span
                    className="inline-flex items-center rounded-[var(--radius-pill)] px-2.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      color: "var(--status-danger)",
                      backgroundColor: "var(--status-danger-bg)",
                    }}
                  >
                    {t(language, "shieldQuarantined")}
                  </span>
                )}
              </div>
            </div>
            <div className="tabular-nums text-right">
              <div className="text-[11px] text-[var(--text-muted)]">Findings</div>
              <div className="text-[18px] font-semibold text-[var(--text-primary)]">
                {security.findings.length}
              </div>
            </div>
          </div>

          {security.extension_mismatch && (
            <div
              className="flex items-start gap-2.5 rounded-[var(--radius-md)] border px-3.5 py-3 text-[12px]"
              style={{
                borderColor: "var(--status-danger)",
                backgroundColor: "var(--status-danger-bg)",
                color: "var(--status-danger)",
              }}
            >
              <FileWarning size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold">Extension Mismatch Detected</div>
                <div className="mt-0.5 opacity-90">
                  File signature ({security.detected_mime}) does not match the declared extension (.
                  {doc.format}).
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px]">
              <TerminalSquare
                size={15}
                strokeWidth={1.75}
                style={{
                  color: security.code_execution_blocked
                    ? "var(--status-safe)"
                    : "var(--status-warning)",
                }}
              />
              <span className="font-medium text-[var(--text-primary)]">
                {security.code_execution_blocked ? "Code Exec Blocked" : "Exec Check Pending"}
              </span>
            </div>
            <div className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px]">
              <GlobeLock
                size={15}
                strokeWidth={1.75}
                style={{
                  color: security.external_network_blocked
                    ? "var(--status-safe)"
                    : "var(--status-warning)",
                }}
              />
              <span className="font-medium text-[var(--text-primary)]">
                {security.external_network_blocked ? "Network Blocked" : "Network Unrestricted"}
              </span>
            </div>
          </div>

          <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-[12px]">
            <div>
              <div className="text-[11px] font-medium text-[var(--text-muted)]">SHA-256 Digest</div>
              <div
                className="mt-0.5 break-all text-[11px] text-[var(--text-primary)]"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {security.sha256}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">Detected MIME</div>
                <div className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                  {security.detected_mime}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">Scanned At</div>
                <div className="tabular-nums truncate text-[11px] font-medium text-[var(--text-primary)]">
                  {security.scanned_at}
                </div>
              </div>
            </div>
          </div>

          {security.sanitization_actions.length > 0 && (
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
                <Sparkles size={14} strokeWidth={1.75} style={{ color: "var(--accent-primary)" }} />
                Sanitization Actions Taken
              </h3>
              <ul className="space-y-1.5">
                {security.sanitization_actions.map((action, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[12px] text-[var(--text-secondary)]"
                  >
                    <CheckCircle2
                      size={14}
                      strokeWidth={1.75}
                      className="mt-0.5 shrink-0"
                      style={{ color: "var(--status-safe)" }}
                    />
                    <span>{action}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
              <AlertTriangle size={14} strokeWidth={1.75} />
              Threat Findings ({security.findings.length})
            </h3>
            {security.findings.length === 0 ? (
              <div className="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-[12px] text-[var(--text-secondary)]">
                <ShieldCheck size={16} strokeWidth={1.75} style={{ color: "var(--status-safe)" }} />
                <span>No active threat vectors or payload anomalies detected.</span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {security.findings.map((finding) => {
                  const sev = getRiskMeta(finding.severity);
                  return (
                    <div
                      key={finding.id}
                      className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-[12px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-semibold"
                          style={{ color: sev.color, backgroundColor: sev.bg }}
                        >
                          {sev.label}
                        </span>
                        <span
                          className="text-[11px] font-medium text-[var(--text-muted)]"
                          style={{ fontFamily: "var(--font-mono)" }}
                        >
                          {finding.code}
                        </span>
                      </div>
                      <div className="font-medium text-[var(--text-primary)]">
                        {finding.description}
                      </div>
                      <div className="space-y-1 text-[11px] text-[var(--text-secondary)]">
                        <div>
                          <span className="font-semibold text-[var(--text-muted)]">Location: </span>
                          <span style={{ fontFamily: "var(--font-mono)" }}>{finding.location}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-[var(--text-muted)]">Attack Vector: </span>
                          {finding.attack_vector}
                        </div>
                        <div>
                          <span className="font-semibold text-[var(--text-muted)]">Remediation: </span>
                          {finding.remediation}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3.5">
          {doc.source_path && (
            <button
              type="button"
              disabled={loading}
              onClick={() => openSanitizedCopy(doc.source_path!)}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-2 text-[12px] font-medium text-[var(--text-on-accent)] transition hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              <Sparkles size={14} strokeWidth={1.75} />
              {t(language, "sanitizeOpenAction")}
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
