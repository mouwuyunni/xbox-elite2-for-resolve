use reqwest::Url;
use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};

const REPOSITORY: &str = "https://github.com/mouwuyunni/xbox-elite2-for-resolve";

pub(crate) fn repository_url(input: &str) -> Option<Url> {
    fn in_repository(value: &str) -> bool {
        value
            .strip_prefix(REPOSITORY)
            .is_some_and(|suffix| suffix.is_empty() || suffix.starts_with(['/', '?', '#']))
    }
    if !in_repository(input) || input.chars().any(|c| c.is_control() || c == '\\') {
        return None;
    }
    let url = Url::parse(input).ok()?;
    let path = url.path().to_ascii_lowercase();
    // Reject ambiguous encoded separators and nested escapes before Windows handles the URL.
    (in_repository(url.as_str()) && !["%2f", "%5c", "%25"].iter().any(|s| path.contains(s)))
        .then_some(url)
}

#[tauri::command]
pub(crate) fn open_external_url(url: String) -> Result<(), String> {
    let url = repository_url(&url).ok_or("仅允许打开本项目的 GitHub 链接")?;
    let target = HSTRING::from(url.as_str());
    let status = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &target,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    }
    .0 as isize;
    if status <= 32 {
        return Err(format!("无法打开默认浏览器（ShellExecuteW {status}）"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_repository_pages_and_downloads() {
        for suffix in [
            "",
            "/",
            "#readme",
            "?tab=readme",
            "/releases/tag/v1.2.0",
            "/releases/download/v1.2.0/XD%20Resolve.exe",
        ] {
            assert!(repository_url(&format!("{REPOSITORY}{suffix}")).is_some());
        }
    }

    #[test]
    fn rejects_other_origins_repositories_and_path_escapes() {
        for input in [
            REPOSITORY.replace("https:", "http:"),
            REPOSITORY.replace("github.com", "github.com@other.test"),
            "file:///C:/Windows".into(),
            "javascript:alert(1)".into(),
        ] {
            assert!(repository_url(&input).is_none());
        }
        for suffix in [
            "-fork/releases",
            "/../elsewhere",
            "/%2e%2e/elsewhere",
            "/..%2felsewhere",
            "/%255c",
            "/a\\..\\..\\other",
            "/foo\0bar",
        ] {
            assert!(repository_url(&format!("{REPOSITORY}{suffix}")).is_none());
        }
    }
}
