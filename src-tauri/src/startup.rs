use crate::state::profile::StartupConfig;
use std::{ffi::OsString, io, path::Path};
use windows_registry::{Key, Value, CURRENT_USER, HSTRING};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const NAME: &str = "XD Resolve";

fn command(exe: &Path, minimized: bool) -> Value {
    let mut line = OsString::from("\"");
    line.push(exe);
    line.push(if minimized { "\" --minimized" } else { "\"" });
    Value::from(&HSTRING::from(line.as_os_str()))
}

// Reading a missing key or value is normal on a fresh installation.
fn optional<T>(result: windows_registry::Result<T>) -> io::Result<Option<T>> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(e) if e.code().0 == windows::core::HRESULT::from_win32(2).0 => Ok(None),
        Err(e) => Err(io::Error::other(e)),
    }
}

fn set(key: &Key, value: Option<&Value>) -> io::Result<()> {
    match value {
        Some(value) => key.set_value(NAME, value).map_err(io::Error::other),
        None => optional(key.remove_value(NAME)).map(|_| ()),
    }
}

pub(crate) fn save_with_registration(
    config: StartupConfig,
    save: impl FnOnce() -> io::Result<()>,
) -> io::Result<()> {
    let desired = if config.launch_on_boot {
        Some(command(
            &std::env::current_exe()?,
            config.start_minimized_to_tray,
        ))
    } else {
        None
    };
    save_at(RUN, desired, save)
}

fn save_at(
    path: &str,
    desired: Option<Value>,
    save: impl FnOnce() -> io::Result<()>,
) -> io::Result<()> {
    let previous = match optional(CURRENT_USER.open(path))? {
        Some(key) => optional(key.get_value(NAME))?,
        None => None,
    };
    if previous == desired {
        return save();
    }
    let key = CURRENT_USER.create(path).map_err(io::Error::other)?;
    set(&key, desired.as_ref())?;
    if let Err(error) = save() {
        set(&key, previous.as_ref()).map_err(|undo| {
            io::Error::other(format!(
                "保存配置失败（{error}），恢复自启动项也失败（{undo}）"
            ))
        })?;
        return Err(error);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn registration_quotes_path_restores_on_failure_and_removes_only_owned_value() {
        let path = format!(r"Software\XDResolve-Test-{}", std::process::id());
        let key = CURRENT_USER.create(&path).unwrap();
        key.set_string("unrelated", "keep").unwrap();
        let exe = Path::new(r"C:\Program Files\中文\XD Resolve.exe");
        save_at(&path, Some(command(exe, true)), || Ok(())).unwrap();
        assert_eq!(
            key.get_string(NAME).unwrap(),
            r#""C:\Program Files\中文\XD Resolve.exe" --minimized"#
        );
        assert!(save_at(&path, None, || Err(io::Error::other("disk full"))).is_err());
        assert_eq!(key.get_value(NAME).unwrap(), command(exe, true));
        save_at(&path, None, || Ok(())).unwrap();
        assert!(optional(key.get_value(NAME)).unwrap().is_none());
        assert_eq!(key.get_string("unrelated").unwrap(), "keep");
        drop(key);
        CURRENT_USER.remove_tree(path).unwrap();
    }
}
