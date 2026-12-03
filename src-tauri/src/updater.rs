use std::cmp::Ordering;
use std::io::Read;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const GITHUB_REPO: &str = "AybarsBarut/Libre-Office";
pub const LATEST_RELEASE_API: &str =
    "https://api.github.com/repos/AybarsBarut/Libre-Office/releases/latest";
const MAX_UPDATE_BYTES: usize = 150 * 1024 * 1024;
const MAX_CHECKSUM_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubAsset {
    pub name: String,
    pub browser_download_url: String,
    pub size: u64,
}

#[derive(Debug, Clone, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    published_at: Option<String>,
    html_url: String,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub tag_name: String,
    pub update_available: bool,
    pub release_name: String,
    pub release_notes: String,
    pub published_at: String,
    pub html_url: String,
    pub asset_name: Option<String>,
    pub asset_url: Option<String>,
    pub asset_size: Option<u64>,
    pub checksums_url: Option<String>,
    pub repo: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateInstallResult {
    pub installed_version: String,
    pub sha256_verified: bool,
    pub restarting: bool,
    pub message: String,
}

pub fn normalize_version(v: &str) -> String {
    let trimmed = v.trim();
    trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed)
        .to_string()
}

fn parse_semver(v: &str) -> ((u64, u64, u64), Option<String>) {
    let norm = normalize_version(v);
    let no_build = norm.split('+').next().unwrap_or(&norm);
    let mut dash_parts = no_build.splitn(2, '-');
    let core = dash_parts.next().unwrap_or("0.0.0");
    let pre = dash_parts
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let mut nums = core.split('.');
    let major = nums.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let minor = nums.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let patch = nums.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);

    ((major, minor, patch), pre)
}

pub fn compare_semver(current: &str, latest: &str) -> Ordering {
    let (cur_core, cur_pre) = parse_semver(current);
    let (lat_core, lat_pre) = parse_semver(latest);

    match cur_core.cmp(&lat_core) {
        Ordering::Equal => match (cur_pre, lat_pre) {
            (None, None) => Ordering::Equal,
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (Some(a), Some(b)) => a.cmp(&b),
        },
        non_eq => non_eq,
    }
}

pub fn is_allowed_github_url(url: &str) -> bool {
    url.starts_with("https://github.com/AybarsBarut/Libre-Office/")
        || url.starts_with("https://objects.githubusercontent.com/")
        || url.starts_with("https://release-assets.githubusercontent.com/")
}

pub fn parse_sha256_sums(content: &str, target_filename: &str) -> Option<String> {
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut parts = line.split_whitespace();
        let hash = parts.next()?;
        let rest = parts.next()?;
        if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            continue;
        }
        let clean_name = rest
            .trim_start_matches('*')
            .trim_start_matches("./")
            .trim_start_matches(".\\");
        if clean_name.eq_ignore_ascii_case(target_filename) {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

pub fn select_windows_asset(assets: &[GitHubAsset]) -> (Option<GitHubAsset>, Option<String>) {
    let checksums_url = assets
        .iter()
        .find(|a| {
            a.name.eq_ignore_ascii_case("SHA256SUMS.txt")
                && is_allowed_github_url(&a.browser_download_url)
        })
        .map(|a| a.browser_download_url.clone());

    let preferred_zip = assets
        .iter()
        .find(|a| {
            let lower = a.name.to_ascii_lowercase();
            lower.ends_with(".zip")
                && lower.contains("windows")
                && is_allowed_github_url(&a.browser_download_url)
        })
        .cloned();

    let fallback_exe = assets
        .iter()
        .find(|a| {
            a.name.eq_ignore_ascii_case("libre-office.exe")
                && is_allowed_github_url(&a.browser_download_url)
        })
        .cloned();

    (preferred_zip.or(fallback_exe), checksums_url)
}

fn build_http_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(120))
        .build()
}

pub fn check_latest_release() -> Result<UpdateCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let user_agent = format!("Libre-Office/{current_version}");
    let agent = build_http_agent();

    let response = agent
        .get(LATEST_RELEASE_API)
        .set("User-Agent", &user_agent)
        .set("Accept", "application/vnd.github+json")
        .call();

    let release: GitHubRelease = match response {
        Ok(resp) => resp
            .into_json()
            .map_err(|e| format!("Failed to parse GitHub release metadata: {e}"))?,
        Err(ureq::Error::Status(404, _)) => {
            return Err("No published GitHub release found yet for AybarsBarut/Libre-Office.".into());
        }
        Err(ureq::Error::Status(code, resp)) => {
            let status_text = resp.status_text().to_string();
            return Err(format!(
                "GitHub API returned HTTP {code} ({status_text}). Try again later."
            ));
        }
        Err(ureq::Error::Transport(err)) => {
            return Err(format!("Network error while checking GitHub releases: {err}"));
        }
    };

    let latest_version = normalize_version(&release.tag_name);
    let update_available = compare_semver(&current_version, &latest_version) == Ordering::Less;
    let (selected_asset, checksums_url) = select_windows_asset(&release.assets);

    Ok(UpdateCheckResult {
        current_version,
        latest_version,
        tag_name: release.tag_name.clone(),
        update_available,
        release_name: release
            .name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| release.tag_name.clone()),
        release_notes: release.body.unwrap_or_default(),
        published_at: release.published_at.unwrap_or_default(),
        html_url: release.html_url,
        asset_name: selected_asset.as_ref().map(|a| a.name.clone()),
        asset_url: selected_asset
            .as_ref()
            .map(|a| a.browser_download_url.clone()),
        asset_size: selected_asset.as_ref().map(|a| a.size),
        checksums_url,
        repo: GITHUB_REPO.to_string(),
    })
}

fn read_bounded_bytes(url: &str, max_bytes: usize, user_agent: &str) -> Result<Vec<u8>, String> {
    if !is_allowed_github_url(url) {
        return Err(format!("Blocked untrusted update URL: {url}"));
    }

    let agent = build_http_agent();
    let resp = agent
        .get(url)
        .set("User-Agent", user_agent)
        .call()
        .map_err(|e| format!("Failed downloading update resource: {e}"))?;

    let mut buf = Vec::new();
    resp.into_reader()
        .take((max_bytes + 1) as u64)
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed reading update payload: {e}"))?;

    if buf.len() > max_bytes {
        return Err(format!(
            "Update payload exceeded maximum allowed size ({} bytes).",
            max_bytes
        ));
    }

    Ok(buf)
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

#[cfg(windows)]
mod platform_update {
    use super::{
        is_allowed_github_url, parse_sha256_sums, read_bounded_bytes, sha256_hex,
        UpdateCheckResult, UpdateInstallResult, MAX_CHECKSUM_BYTES, MAX_UPDATE_BYTES,
    };
    use std::fs;
    use std::io::{Cursor, Read, Write};
    use std::os::windows::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    fn sanitize_tag_dir(tag: &str) -> String {
        let filtered: String = tag
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        if filtered.is_empty() {
            "latest".to_string()
        } else {
            filtered
        }
    }

    fn update_root_dir() -> PathBuf {
        std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .map(|p| p.join("Libre-Office").join("updates"))
            .unwrap_or_else(|| std::env::temp_dir().join("libre-office-updates"))
    }

    fn verify_target_dir_writable(target_dir: &Path) -> Result<(), String> {
        let probe = target_dir.join(format!(".libre_office_write_probe_{}", std::process::id()));
        match fs::File::create(&probe) {
            Ok(_) => {
                let _ = fs::remove_file(&probe);
                Ok(())
            }
            Err(err) => Err(format!(
                "Installation directory is not writable ({}): {err}. Download the update manually from GitHub Releases.",
                target_dir.display()
            )),
        }
    }

    pub fn stage_and_launch_windows_update(
        info: &UpdateCheckResult,
    ) -> Result<UpdateInstallResult, String> {
        let asset_name = info
            .asset_name
            .as_deref()
            .ok_or_else(|| "No Windows update package was found in the release assets.".to_string())?;
        let asset_url = info
            .asset_url
            .as_deref()
            .ok_or_else(|| "No downloadable asset URL is available for this release.".to_string())?;

        if !is_allowed_github_url(asset_url) {
            return Err("Blocked update asset outside AybarsBarut/Libre-Office GitHub release hosts.".into());
        }

        let current_exe = std::env::current_exe()
            .map_err(|e| format!("Failed to locate running executable: {e}"))?;
        let target_dir = current_exe
            .parent()
            .ok_or_else(|| "Cannot determine installation directory.".to_string())?;
        let exe_name = current_exe
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("libre-office.exe");

        verify_target_dir_writable(target_dir)?;

        let user_agent = format!("Libre-Office/{}", env!("CARGO_PKG_VERSION"));
        let payload = read_bounded_bytes(asset_url, MAX_UPDATE_BYTES, &user_agent)?;
        let actual_hash = sha256_hex(&payload);

        let mut sha256_verified = false;
        if let Some(sums_url) = info.checksums_url.as_deref() {
            if is_allowed_github_url(sums_url) {
                let sums_bytes = read_bounded_bytes(sums_url, MAX_CHECKSUM_BYTES, &user_agent)?;
                let sums_text = String::from_utf8_lossy(&sums_bytes);
                if let Some(expected_hash) = parse_sha256_sums(&sums_text, asset_name) {
                    if expected_hash != actual_hash {
                        return Err(format!(
                            "SHA-256 checksum mismatch for {asset_name}: expected {expected_hash}, got {actual_hash}."
                        ));
                    }
                    sha256_verified = true;
                }
            }
        }

        let updates_root = update_root_dir();
        let stage_dir = updates_root.join(sanitize_tag_dir(&info.tag_name));
        if stage_dir.exists() {
            let _ = fs::remove_dir_all(&stage_dir);
        }
        fs::create_dir_all(&stage_dir)
            .map_err(|e| format!("Failed creating staging directory: {e}"))?;

        if asset_name.to_ascii_lowercase().ends_with(".zip") {
            let cursor = Cursor::new(payload);
            let mut archive = zip::ZipArchive::new(cursor)
                .map_err(|e| format!("Downloaded ZIP package is invalid: {e}"))?;
            let allowed_names = [
                "libre-office.exe",
                "libre-office-worker.exe",
                "register-windows-associations.ps1",
            ];
            let mut extracted_main = false;

            for i in 0..archive.len() {
                let mut entry = archive
                    .by_index(i)
                    .map_err(|e| format!("Failed reading ZIP entry: {e}"))?;
                if entry.is_dir() {
                    continue;
                }
                let raw_name = entry.name().to_string();
                if raw_name.contains("..") {
                    return Err("Update archive contains unsafe relative path.".into());
                }
                let Some(base_name) = Path::new(&raw_name)
                    .file_name()
                    .and_then(|n| n.to_str())
                else {
                    continue;
                };
                if !allowed_names
                    .iter()
                    .any(|allowed| allowed.eq_ignore_ascii_case(base_name))
                {
                    continue;
                }
                let dest_path = stage_dir.join(base_name);
                let mut out_bytes = Vec::new();
                entry
                    .read_to_end(&mut out_bytes)
                    .map_err(|e| format!("Failed extracting {base_name}: {e}"))?;
                fs::write(&dest_path, &out_bytes)
                    .map_err(|e| format!("Failed writing staged {base_name}: {e}"))?;
                if base_name.eq_ignore_ascii_case("libre-office.exe") {
                    extracted_main = true;
                }
            }

            if !extracted_main {
                return Err(
                    "Update archive did not contain libre-office.exe.".into(),
                );
            }
        } else if asset_name.eq_ignore_ascii_case("libre-office.exe") {
            fs::write(stage_dir.join("libre-office.exe"), &payload)
                .map_err(|e| format!("Failed writing staged executable: {e}"))?;
        } else {
            return Err(format!("Unsupported release asset format: {asset_name}"));
        }

        let script_path = updates_root.join("apply-update.ps1");
        let ps_script = r#"param(
  [int]$WaitPid,
  [string]$SourceDir,
  [string]$TargetDir,
  [string]$ExeName
)

$ErrorActionPreference = 'Stop'

for ($i = 0; $i -lt 60; $i++) {
  $proc = Get-Process -Id $WaitPid -ErrorAction SilentlyContinue
  if (-not $proc) { break }
  Start-Sleep -Milliseconds 500
}

$files = @('libre-office.exe', 'libre-office-worker.exe', 'register-windows-associations.ps1')
foreach ($file in $files) {
  $src = Join-Path $SourceDir $file
  if (Test-Path $src) {
    $dst = Join-Path $TargetDir $file
    $copied = $false
    for ($try = 0; $try -lt 10; $try++) {
      try {
        Copy-Item -LiteralPath $src -Destination $dst -Force
        $copied = $true
        break
      } catch {
        Start-Sleep -Milliseconds 500
      }
    }
    if (-not $copied -and $file -eq 'libre-office.exe') {
      exit 1
    }
  }
}

$launchExe = Join-Path $TargetDir $ExeName
if (Test-Path $launchExe) {
  Start-Process -FilePath $launchExe -WorkingDirectory $TargetDir
}

Remove-Item -LiteralPath $SourceDir -Recurse -Force -ErrorAction SilentlyContinue
"#;

        let mut script_file = fs::File::create(&script_path)
            .map_err(|e| format!("Failed writing update helper script: {e}"))?;
        script_file
            .write_all(ps_script.as_bytes())
            .map_err(|e| format!("Failed flushing update helper script: {e}"))?;

        let pid_str = std::process::id().to_string();
        Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-File",
                &script_path.to_string_lossy(),
                "-WaitPid",
                &pid_str,
                "-SourceDir",
                &stage_dir.to_string_lossy(),
                "-TargetDir",
                &target_dir.to_string_lossy(),
                "-ExeName",
                exe_name,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed launching update installer process: {e}"))?;

        Ok(UpdateInstallResult {
            installed_version: info.latest_version.clone(),
            sha256_verified,
            restarting: true,
            message: format!(
                "Update v{} downloaded and staged. Restarting Libre-Office...",
                info.latest_version
            ),
        })
    }

    pub fn open_release_url(url: &str) -> Result<(), String> {
        if !url.starts_with("https://github.com/AybarsBarut/Libre-Office") {
            return Err("Blocked external URL outside AybarsBarut/Libre-Office repository.".into());
        }
        Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed opening browser for GitHub release URL: {e}"))?;
        Ok(())
    }
}

#[cfg(not(windows))]
mod platform_update {
    use super::{UpdateCheckResult, UpdateInstallResult};

    pub fn stage_and_launch_windows_update(
        info: &UpdateCheckResult,
    ) -> Result<UpdateInstallResult, String> {
        Err(format!(
            "Automatic executable swap is currently supported on Windows. Download v{} from {}",
            info.latest_version, info.html_url
        ))
    }

    pub fn open_release_url(url: &str) -> Result<(), String> {
        if !url.starts_with("https://github.com/AybarsBarut/Libre-Office") {
            return Err("Blocked external URL outside AybarsBarut/Libre-Office repository.".into());
        }
        Err("Opening external release URL via OS shell is configured for Windows.".into())
    }
}

pub use platform_update::{open_release_url, stage_and_launch_windows_update};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparisons_handle_prefixes_and_prereleases() {
        assert_eq!(compare_semver("0.1.0", "0.2.0"), Ordering::Less);
        assert_eq!(compare_semver("v0.2.0", "0.2.0"), Ordering::Equal);
        assert_eq!(compare_semver("0.2.0-rc1", "0.2.0"), Ordering::Less);
        assert_eq!(compare_semver("0.3.0", "0.2.9"), Ordering::Greater);
        assert_eq!(compare_semver("1.0.0", "0.99.99"), Ordering::Greater);
    }

    #[test]
    fn allowed_github_urls_reject_third_party_origins() {
        assert!(is_allowed_github_url(
            "https://github.com/AybarsBarut/Libre-Office/releases/download/v0.2.0/Libre-Office-v0.2.0-windows-x64.zip"
        ));
        assert!(is_allowed_github_url(
            "https://objects.githubusercontent.com/github-production-release-asset-123/file.zip"
        ));
        assert!(!is_allowed_github_url("https://evil.example.com/libre-office.exe"));
        assert!(!is_allowed_github_url("http://github.com/AybarsBarut/Libre-Office/releases"));
    }

    #[test]
    fn sha256_sums_parser_matches_case_insensitively() {
        let sample = "\
a1b2c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcdef  Libre-Office-v0.2.0-windows-x64.zip
1111111111111111111111111111111111111111111111111111111111111111 *./libre-office.exe
";
        assert_eq!(
            parse_sha256_sums(sample, "libre-office-v0.2.0-windows-x64.zip"),
            Some("a1b2c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcdef".to_string())
        );
        assert_eq!(
            parse_sha256_sums(sample, "libre-office.exe"),
            Some("1111111111111111111111111111111111111111111111111111111111111111".to_string())
        );
        assert_eq!(parse_sha256_sums(sample, "missing.exe"), None);
    }

    #[test]
    fn select_windows_asset_prefers_zip_and_checksums() {
        let assets = vec![
            GitHubAsset {
                name: "libre-office.exe".into(),
                browser_download_url: "https://github.com/AybarsBarut/Libre-Office/releases/download/v0.2.0/libre-office.exe".into(),
                size: 100,
            },
            GitHubAsset {
                name: "Libre-Office-v0.2.0-windows-x64.zip".into(),
                browser_download_url: "https://github.com/AybarsBarut/Libre-Office/releases/download/v0.2.0/Libre-Office-v0.2.0-windows-x64.zip".into(),
                size: 200,
            },
            GitHubAsset {
                name: "SHA256SUMS.txt".into(),
                browser_download_url: "https://github.com/AybarsBarut/Libre-Office/releases/download/v0.2.0/SHA256SUMS.txt".into(),
                size: 50,
            },
        ];

        let (chosen, sums) = select_windows_asset(&assets);
        assert_eq!(chosen.unwrap().name, "Libre-Office-v0.2.0-windows-x64.zip");
        assert!(sums.is_some());
    }
}
