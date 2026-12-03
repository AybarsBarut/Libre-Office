use std::fs;
use std::path::{Path, PathBuf};

use core_model::{QuarantineEntry, RiskLevel, SecurityReport};
use uuid::Uuid;

/// Persistent Quarantine Vault managing isolated copies of flagged documents and an audit ledger.
#[derive(Debug, Clone)]
pub struct QuarantineVault {
    root_dir: PathBuf,
}

impl QuarantineVault {
    pub fn new(root_dir: impl AsRef<Path>) -> Result<Self, String> {
        let root = root_dir.as_ref().to_path_buf();
        fs::create_dir_all(&root).map_err(|e| format!("Failed to initialize quarantine vault: {e}"))?;
        Ok(Self { root_dir: root })
    }

    pub fn default_vault_dir() -> PathBuf {
        std::env::temp_dir().join("libre-office-quarantine-vault")
    }

    fn ledger_path(&self) -> PathBuf {
        self.root_dir.join("ledger.json")
    }

    pub fn list(&self) -> Result<Vec<QuarantineEntry>, String> {
        let ledger = self.ledger_path();
        if !ledger.exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(&ledger).map_err(|e| format!("Failed to read quarantine ledger: {e}"))?;
        let entries: Vec<QuarantineEntry> = serde_json::from_str(&raw).unwrap_or_default();
        Ok(entries)
    }

    pub fn isolate(
        &self,
        original_name: &str,
        original_path: Option<&str>,
        raw_bytes: &[u8],
        report: &SecurityReport,
    ) -> Result<QuarantineEntry, String> {
        let id = Uuid::new_v4().to_string();
        let safe_file_name = format!("{}.quarantined", id);
        let q_path = self.root_dir.join(&safe_file_name);
        fs::write(&q_path, raw_bytes).map_err(|e| format!("Failed to write quarantine payload: {e}"))?;

        let summary = if report.findings.is_empty() {
            "Isolated by policy".to_string()
        } else {
            report
                .findings
                .iter()
                .take(3)
                .map(|f| f.code.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        };

        let entry = QuarantineEntry {
            id: id.clone(),
            original_name: original_name.to_string(),
            original_path: original_path.map(|s| s.to_string()),
            quarantined_path: q_path.to_string_lossy().to_string(),
            sha256: report.sha256.clone(),
            risk_level: report.risk_level,
            findings_count: report.findings.len(),
            summary,
            quarantined_at: chrono::Utc::now().to_rfc3339(),
        };

        let mut entries = self.list().unwrap_or_default();
        entries.retain(|e| e.sha256 != entry.sha256);
        entries.insert(0, entry.clone());
        let json = serde_json::to_string_pretty(&entries).map_err(|e| e.to_string())?;
        fs::write(self.ledger_path(), json).map_err(|e| format!("Failed to update quarantine ledger: {e}"))?;

        Ok(entry)
    }

    pub fn get(&self, id: &str) -> Result<Option<QuarantineEntry>, String> {
        Ok(self.list()?.into_iter().find(|e| e.id == id))
    }

    pub fn delete(&self, id: &str) -> Result<bool, String> {
        let mut entries = self.list()?;
        let idx = entries.iter().position(|e| e.id == id);
        let Some(pos) = idx else {
            return Ok(false);
        };
        let removed = entries.remove(pos);
        let p = PathBuf::from(&removed.quarantined_path);
        if p.exists() {
            let _ = fs::remove_file(p);
        }
        let json = serde_json::to_string_pretty(&entries).map_err(|e| e.to_string())?;
        fs::write(self.ledger_path(), json).map_err(|e| format!("Failed to persist quarantine ledger: {e}"))?;
        Ok(true)
    }
}

pub fn should_quarantine(risk: RiskLevel) -> bool {
    matches!(risk, RiskLevel::High | RiskLevel::Critical)
}
