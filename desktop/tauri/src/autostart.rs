use std::io;
use std::path::Path;

use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE};
use winreg::RegKey;

pub const AUTOSTART_VALUE_NAME: &str = "Workmate";

pub fn autostart_command_line(exe: &Path) -> String {
    format!("\"{}\" --minimized", exe.display())
}

// The exe a Run value starts: the quoted path, or the text before the first " --" option.
fn exe_in_value(value: &str) -> &str {
    let value = value.trim();
    if let Some(rest) = value.strip_prefix('"') {
        return rest.split('"').next().unwrap_or(rest);
    }
    value.split(" --").next().unwrap_or(value)
}

pub fn autostart_value_needs_repair(value: &str, exe: &Path) -> bool {
    let named = exe_in_value(value).to_lowercase();
    named != exe.display().to_string().to_lowercase()
}

const RUN_KEY_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

fn open_run_key(access: u32) -> io::Result<RegKey> {
    RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(RUN_KEY_PATH, access)
}

pub fn is_autostart_enabled() -> bool {
    open_run_key(KEY_READ)
        .and_then(|key| key.get_value::<String, _>(AUTOSTART_VALUE_NAME))
        .is_ok()
}

pub fn set_autostart(is_enabled: bool, exe: &Path) -> io::Result<()> {
    if is_enabled {
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RUN_KEY_PATH)?;
        return key.set_value(AUTOSTART_VALUE_NAME, &autostart_command_line(exe));
    }
    match open_run_key(KEY_SET_VALUE)?.delete_value(AUTOSTART_VALUE_NAME) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

// A value left by another build (the .NET shell) must follow the exe that runs now; a missing one stays missing.
pub fn repair_autostart(exe: &Path) -> io::Result<()> {
    let Ok(key) = open_run_key(KEY_READ | KEY_SET_VALUE) else {
        return Ok(());
    };
    let Ok(value) = key.get_value::<String, _>(AUTOSTART_VALUE_NAME) else {
        return Ok(());
    };
    if autostart_value_needs_repair(&value, exe) {
        key.set_value(AUTOSTART_VALUE_NAME, &autostart_command_line(exe))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn autostart_command_line_quotes_exe_and_adds_minimized() {
        let command_line =
            autostart_command_line(Path::new(r"C:\Program Files\Workmate\Workmate.exe"));
        assert_eq!(
            command_line,
            r#""C:\Program Files\Workmate\Workmate.exe" --minimized"#
        );
    }

    #[test]
    fn autostart_value_needs_repair_when_it_names_another_exe() {
        let exe = Path::new(r"C:\Users\me\AppData\Local\Workmate\Workmate.exe");
        let old = r#""C:\old\WorkmateDesktop.exe" --minimized"#;
        assert!(autostart_value_needs_repair(old, exe));
    }

    #[test]
    fn autostart_value_is_kept_when_it_names_this_exe_in_any_case() {
        let exe = Path::new(r"C:\Users\me\AppData\Local\Workmate\Workmate.exe");
        let same = r#""c:\users\ME\appdata\local\workmate\WORKMATE.EXE" --minimized"#;
        assert!(!autostart_value_needs_repair(same, exe));
    }
}
