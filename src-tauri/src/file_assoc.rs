pub const PROGID_NAME: &str = "LibreOffice.Document";
pub const REGISTERED_APP_NAME: &str = "Libre-Office";

/// All 29 supported file extensions paired with concise descriptions.
pub const SUPPORTED_EXTENSIONS: &[(&str, &str)] = &[
    (".docx", "Microsoft Word Document"),
    (".docm", "Microsoft Word Macro-Enabled Document"),
    (".dotx", "Microsoft Word Template"),
    (".doc", "Microsoft Word 97-2003 Document"),
    (".odt", "OpenDocument Text"),
    (".rtf", "Rich Text Format Document"),
    (".md", "Markdown Document"),
    (".markdown", "Markdown Document"),
    (".html", "HTML Document"),
    (".htm", "HTML Document"),
    (".txt", "Plain Text Document"),
    (".log", "Log Text File"),
    (".json", "JSON Document"),
    (".xml", "XML Document"),
    (".yaml", "YAML Document"),
    (".yml", "YAML Document"),
    (".epub", "EPUB E-Book"),
    (".xlsx", "Microsoft Excel Workbook"),
    (".xlsm", "Microsoft Excel Macro-Enabled Workbook"),
    (".xls", "Microsoft Excel 97-2003 Workbook"),
    (".xlsb", "Microsoft Excel Binary Workbook"),
    (".ods", "OpenDocument Spreadsheet"),
    (".csv", "Comma-Separated Values"),
    (".tsv", "Tab-Separated Values"),
    (".pptx", "Microsoft PowerPoint Presentation"),
    (".pptm", "Microsoft PowerPoint Macro-Enabled Presentation"),
    (".ppt", "Microsoft PowerPoint 97-2003 Presentation"),
    (".odp", "OpenDocument Presentation"),
    (".odg", "OpenDocument Drawing"),
    (".svg", "Scalable Vector Graphics"),
    (".pdf", "PDF Document"),
];

#[cfg(windows)]
mod platform {
    use super::{PROGID_NAME, REGISTERED_APP_NAME, SUPPORTED_EXTENSIONS};
    use std::os::windows::process::CommandExt;
    use std::path::Path;
    use std::process::Command;
    use windows_sys::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const CAPABILITIES_REL_PATH: &str = "Software\\Libre-Office\\Capabilities";

    pub fn register_per_user_associations(exe_path: &Path) -> Result<usize, String> {
        let exe_str = exe_path
            .to_str()
            .ok_or_else(|| "Executable path is not valid UTF-8".to_string())?;
        let exe_name = exe_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("libre-office.exe");
        let open_cmd = format!("\"{exe_str}\" \"%1\"");
        let icon_spec = format!("\"{exe_str}\",0");

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);

        // 1. Register ProgID under HKCU\Software\Classes\LibreOffice.Document
        let progid_path = format!("Software\\Classes\\{PROGID_NAME}");
        let (progid_key, _) = hkcu
            .create_subkey(&progid_path)
            .map_err(|e| format!("Failed creating ProgID key: {e}"))?;
        progid_key
            .set_value("", &"Libre-Office Document")
            .map_err(|e| format!("Failed setting ProgID default: {e}"))?;
        progid_key
            .set_value("FriendlyTypeName", &"Libre-Office Document")
            .map_err(|e| format!("Failed setting FriendlyTypeName: {e}"))?;

        let (progid_app, _) = progid_key
            .create_subkey("Application")
            .map_err(|e| format!("Failed creating ProgID Application key: {e}"))?;
        let _ = progid_app.set_value("ApplicationName", &REGISTERED_APP_NAME);
        let _ = progid_app.set_value(
            "ApplicationDescription",
            &"Universal sandbox-isolated document viewer, editor, and converter",
        );

        let (progid_icon, _) = progid_key
            .create_subkey("DefaultIcon")
            .map_err(|e| format!("Failed creating ProgID DefaultIcon: {e}"))?;
        progid_icon
            .set_value("", &icon_spec)
            .map_err(|e| format!("Failed setting ProgID icon: {e}"))?;

        let (progid_cmd, _) = progid_key
            .create_subkey("shell\\open\\command")
            .map_err(|e| format!("Failed creating ProgID command: {e}"))?;
        progid_cmd
            .set_value("", &open_cmd)
            .map_err(|e| format!("Failed setting ProgID command: {e}"))?;

        // 2. Register Applications\<exe_name> for Windows "Birlikte ac" / Open With
        let app_reg_path = format!("Software\\Classes\\Applications\\{exe_name}");
        let (app_key, _) = hkcu
            .create_subkey(&app_reg_path)
            .map_err(|e| format!("Failed creating Applications key: {e}"))?;
        app_key
            .set_value("FriendlyAppName", &REGISTERED_APP_NAME)
            .map_err(|e| format!("Failed setting FriendlyAppName: {e}"))?;

        let (app_icon, _) = app_key
            .create_subkey("DefaultIcon")
            .map_err(|e| format!("Failed creating Applications DefaultIcon: {e}"))?;
        let _ = app_icon.set_value("", &icon_spec);

        let (app_cmd, _) = app_key
            .create_subkey("shell\\open\\command")
            .map_err(|e| format!("Failed creating Applications command: {e}"))?;
        app_cmd
            .set_value("", &open_cmd)
            .map_err(|e| format!("Failed setting Applications command: {e}"))?;

        let (supported_types, _) = app_key
            .create_subkey("SupportedTypes")
            .map_err(|e| format!("Failed creating SupportedTypes key: {e}"))?;

        // 3. Register Capabilities and RegisteredApplications for Default Apps Settings
        let (cap_key, _) = hkcu
            .create_subkey(CAPABILITIES_REL_PATH)
            .map_err(|e| format!("Failed creating Capabilities key: {e}"))?;
        cap_key
            .set_value("ApplicationName", &REGISTERED_APP_NAME)
            .map_err(|e| format!("Failed setting Capabilities ApplicationName: {e}"))?;
        cap_key
            .set_value(
                "ApplicationDescription",
                &"Universal sandbox-isolated document viewer, editor, and converter for 29 office, PDF, and text formats.",
            )
            .map_err(|e| format!("Failed setting Capabilities description: {e}"))?;

        let (cap_icon, _) = hkcu
            .create_subkey("Software\\Libre-Office\\DefaultIcon")
            .map_err(|e| format!("Failed creating Capabilities DefaultIcon: {e}"))?;
        let _ = cap_icon.set_value("", &icon_spec);

        let (file_assoc_key, _) = cap_key
            .create_subkey("FileAssociations")
            .map_err(|e| format!("Failed creating FileAssociations key: {e}"))?;

        let (reg_apps, _) = hkcu
            .create_subkey("Software\\RegisteredApplications")
            .map_err(|e| format!("Failed opening RegisteredApplications: {e}"))?;
        reg_apps
            .set_value(REGISTERED_APP_NAME, &CAPABILITIES_REL_PATH)
            .map_err(|e| format!("Failed registering application capabilities: {e}"))?;

        // 4. Register every extension in OpenWithProgids, SupportedTypes, and FileAssociations
        let mut count = 0usize;
        for (ext, _desc) in SUPPORTED_EXTENSIONS {
            let open_with_path = format!("Software\\Classes\\{ext}\\OpenWithProgids");
            let (open_with_key, _) = hkcu
                .create_subkey(&open_with_path)
                .map_err(|e| format!("Failed creating OpenWithProgids for {ext}: {e}"))?;
            open_with_key
                .set_value(PROGID_NAME, &"")
                .map_err(|e| format!("Failed registering {ext} OpenWithProgids: {e}"))?;

            supported_types
                .set_value(*ext, &"")
                .map_err(|e| format!("Failed registering {ext} SupportedTypes: {e}"))?;

            file_assoc_key
                .set_value(*ext, &PROGID_NAME)
                .map_err(|e| format!("Failed registering {ext} FileAssociations: {e}"))?;

            count += 1;
        }

        notify_shell_assoc_changed();
        Ok(count)
    }

    pub fn unregister_per_user_associations() -> Result<(), String> {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);

        if let Ok(reg_apps) = hkcu.open_subkey_with_flags(
            "Software\\RegisteredApplications",
            winreg::enums::KEY_SET_VALUE,
        ) {
            let _ = reg_apps.delete_value(REGISTERED_APP_NAME);
        }

        let _ = hkcu.delete_subkey_all("Software\\Libre-Office");
        let _ = hkcu.delete_subkey_all(format!("Software\\Classes\\{PROGID_NAME}"));
        let _ = hkcu.delete_subkey_all("Software\\Classes\\Applications\\libre-office.exe");

        for (ext, _) in SUPPORTED_EXTENSIONS {
            let open_with_path = format!("Software\\Classes\\{ext}\\OpenWithProgids");
            if let Ok(open_with_key) =
                hkcu.open_subkey_with_flags(&open_with_path, winreg::enums::KEY_SET_VALUE)
            {
                let _ = open_with_key.delete_value(PROGID_NAME);
            }
        }

        notify_shell_assoc_changed();
        Ok(())
    }

    pub fn open_default_apps_settings() -> Result<(), String> {
        Command::new("cmd")
            .args(["/C", "start", "", "ms-settings:defaultapps"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to open Windows Default Apps settings: {e}"))?;
        Ok(())
    }

    fn notify_shell_assoc_changed() {
        unsafe {
            SHChangeNotify(
                SHCNE_ASSOCCHANGED as i32,
                SHCNF_IDLIST,
                std::ptr::null(),
                std::ptr::null(),
            );
        }
    }
}

#[cfg(not(windows))]
mod platform {
    use std::path::Path;

    pub fn register_per_user_associations(_exe_path: &Path) -> Result<usize, String> {
        Ok(0)
    }

    pub fn unregister_per_user_associations() -> Result<(), String> {
        Ok(())
    }

    pub fn open_default_apps_settings() -> Result<(), String> {
        Err("Windows Default Apps settings are only available on Windows".to_string())
    }
}

pub use platform::{
    open_default_apps_settings, register_per_user_associations, unregister_per_user_associations,
};
