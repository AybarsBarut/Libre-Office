use serde::{Deserialize, Serialize};

/// Severity levels for detected document threats.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThreatSeverity {
    Info,
    Low,
    Medium,
    High,
    Critical,
}

/// Overall risk classification for an inspected file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RiskLevel {
    Safe,
    Low,
    Medium,
    High,
    Critical,
}

/// Threat category classification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThreatCategory {
    ActiveScript,
    MacroPayload,
    CommandLaunch,
    DdeFieldInjection,
    ExternalTemplateOrFetch,
    EmbeddedExecutable,
    XxeEntityExpansion,
    ArchiveBomb,
    PathTraversal,
    PolyglotOrDisguisedMime,
    MalformedStructure,
}

/// Individual security finding discovered in a document.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ThreatFinding {
    pub id: String,
    pub code: String,
    pub severity: ThreatSeverity,
    pub category: ThreatCategory,
    pub location: String,
    pub description: String,
    pub attack_vector: String,
    pub remediation: String,
}

/// Security scan & sanitization audit summary attached to every opened document.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecurityReport {
    pub sha256: String,
    pub detected_mime: String,
    pub extension_mismatch: bool,
    pub risk_level: RiskLevel,
    pub quarantined: bool,
    pub quarantine_id: Option<String>,
    pub code_execution_blocked: bool,
    pub external_network_blocked: bool,
    pub findings: Vec<ThreatFinding>,
    pub sanitization_applied: bool,
    pub sanitization_actions: Vec<String>,
    pub scanned_at: String,
}

impl SecurityReport {
    /// Constructs a clean, safe default report.
    pub fn clean(sha256: String, detected_mime: String) -> Self {
        Self {
            sha256,
            detected_mime,
            extension_mismatch: false,
            risk_level: RiskLevel::Safe,
            quarantined: false,
            quarantine_id: None,
            code_execution_blocked: true,
            external_network_blocked: true,
            findings: Vec::new(),
            sanitization_applied: false,
            sanitization_actions: Vec::new(),
            scanned_at: chrono::Utc::now().to_rfc3339(),
        }
    }
}

/// Granular lock/protection detail found in a file.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProtectionDetail {
    pub kind: String,
    pub location: String,
    pub removable_without_password: bool,
    pub requires_user_password: bool,
    pub description: String,
}

/// Aggregate protection and read-only state for an opened document.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ProtectionState {
    pub is_read_only: bool,
    pub os_read_only: bool,
    pub format_protections: Vec<ProtectionDetail>,
    pub unlocked_by_user: bool,
}

/// Persisted metadata entry in the Quarantine Vault.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuarantineEntry {
    pub id: String,
    pub original_name: String,
    pub original_path: Option<String>,
    pub quarantined_path: String,
    pub sha256: String,
    pub risk_level: RiskLevel,
    pub findings_count: usize,
    pub summary: String,
    pub quarantined_at: String,
}
