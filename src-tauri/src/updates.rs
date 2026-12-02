use crate::update_install::{signed_candidate, PendingUpdate};
use reqwest::{header::ACCEPT, Client, StatusCode};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::Manager;

const API: &str = "https://api.github.com/repos/mouwuyunni/xbox-elite2-for-resolve/releases/latest";
const RELEASES: &str = "https://github.com/mouwuyunni/xbox-elite2-for-resolve/releases";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UpdateCheckResult {
    current_version: String,
    release_url: String,
    #[serde(flatten)]
    status: UpdateStatus,
}

#[derive(Serialize)]
#[serde(
    tag = "status",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum UpdateStatus {
    UpToDate {
        latest_version: String,
    },
    UpdateAvailable {
        latest_version: String,
        published_at: String,
        notes: String,
        download_url: String,
        has_exe_asset: bool,
        asset_name: Option<String>,
        can_auto_install: bool,
    },
    NoRelease {
        message: String,
    },
    Error {
        message: String,
    },
}

#[derive(Deserialize, Default)]
struct Release {
    tag_name: String,
    body: Option<String>,
    published_at: Option<String>,
    #[serde(default)]
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
}

impl Release {
    fn result(self, current: &Version, releases: &str) -> Result<UpdateCheckResult, String> {
        let tag = self.tag_name.trim();
        let latest = Version::parse(tag.strip_prefix('v').unwrap_or(tag))
            .map_err(|_| format!("无法解析 Release 版本标签「{tag}」"))?;
        let release_url = format!("{releases}/tag/{tag}");
        let latest_version = format!("v{latest}");
        let status = if latest.cmp_precedence(current).is_gt() {
            let exe = self.assets.into_iter().find(|asset| {
                asset.name.to_ascii_lowercase().ends_with(".exe")
                    && asset.browser_download_url.starts_with("https://")
            });
            UpdateStatus::UpdateAvailable {
                latest_version,
                published_at: self
                    .published_at
                    .as_deref()
                    .and_then(|s| s.get(..10))
                    .unwrap_or("")
                    .into(),
                notes: self.body.unwrap_or_default().trim().into(),
                has_exe_asset: exe.is_some(),
                download_url: exe
                    .as_ref()
                    .map_or(&release_url, |a| &a.browser_download_url)
                    .clone(),
                asset_name: exe.map(|a| a.name),
                can_auto_install: false,
            }
        } else {
            UpdateStatus::UpToDate { latest_version }
        };
        Ok(UpdateCheckResult {
            current_version: current.to_string(),
            release_url,
            status,
        })
    }
}

async fn api_release(client: &Client, api: &str) -> Result<Release, reqwest::Error> {
    client
        .get(api)
        .header(ACCEPT, "application/vnd.github+json")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await
}

async fn web_release(
    client: &Client,
    releases: &str,
    current: &Version,
) -> Result<UpdateCheckResult, String> {
    let response = client
        .get(format!("{releases}/latest"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = response.status();
    let mut url = response.url().clone();
    url.set_query(None);
    url.set_fragment(None);
    let page = url.as_str().trim_end_matches('/');
    if status == StatusCode::NOT_FOUND || (status.is_success() && page == releases) {
        return Ok(UpdateCheckResult {
            current_version: current.to_string(),
            release_url: releases.into(),
            status: UpdateStatus::NoRelease {
                message: "仓库暂无可访问的公开 Release".into(),
            },
        });
    }
    if !status.is_success() {
        return Err(format!("Release 页面返回 {status}"));
    }
    let tag = page
        .strip_prefix(&format!("{releases}/tag/"))
        .ok_or("未跳转至本仓库的版本页面")?;
    Release {
        tag_name: tag.into(),
        ..Default::default()
    }
    .result(current, releases)
}

async fn check(
    client: &Client,
    api: &str,
    releases: &str,
    current: &Version,
) -> Result<UpdateCheckResult, String> {
    let api_result = api_release(client, api)
        .await
        .map_err(|e| e.to_string())
        .and_then(|release| release.result(current, releases));
    match api_result {
        Ok(result) => Ok(result),
        Err(api_error) => web_release(client, releases, current)
            .await
            .map_err(|web_error| format!("更新检查失败（API：{api_error}；网页：{web_error}）")),
    }
}

#[tauri::command]
pub(crate) async fn check_for_updates(app: tauri::AppHandle) -> UpdateCheckResult {
    let pending = app.state::<PendingUpdate>();
    let mut pending = pending.lock().await;
    let current = &app.package_info().version;
    let client = Client::builder()
        .user_agent(concat!(
            env!("CARGO_PKG_NAME"),
            "/",
            env!("CARGO_PKG_VERSION")
        ))
        .timeout(Duration::from_secs(8))
        .build();
    let result = match client {
        Ok(client) => check(&client, API, RELEASES, current).await,
        Err(error) => Err(error.to_string()),
    };
    let mut result = result.unwrap_or_else(|message| UpdateCheckResult {
        current_version: current.to_string(),
        release_url: RELEASES.into(),
        status: UpdateStatus::Error { message },
    });
    *pending = None;
    if let UpdateStatus::UpdateAvailable {
        latest_version,
        can_auto_install,
        ..
    } = &mut result.status
    {
        *pending = signed_candidate(&app, latest_version).await;
        *can_auto_install = pending.is_some();
    }
    let status = match &result.status {
        UpdateStatus::Error { message } | UpdateStatus::NoRelease { message } => message.as_str(),
        UpdateStatus::UpdateAvailable { latest_version, .. }
        | UpdateStatus::UpToDate { latest_version } => latest_version.as_str(),
    };
    crate::diagnostics::record(&app, &format!("检查更新：{status}"));
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
    };

    #[test]
    fn rate_limit_follows_web_redirect_and_serializes_page_download() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let root = format!("http://{}", listener.local_addr().unwrap());
        let releases = format!("{root}/releases");
        let server = std::thread::spawn(move || {
            for (path, response) in [
                ("/api", "403 Forbidden"),
                (
                    "/releases/latest",
                    "302 Found\r\nLocation: /releases/tag/v1.10.0",
                ),
                ("/releases/tag/v1.10.0", "200 OK"),
            ] {
                let (mut socket, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(&socket);
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                assert_eq!(line, format!("GET {path} HTTP/1.1\r\n"));
                loop {
                    line.clear();
                    if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                        break;
                    }
                }
                write!(
                    socket,
                    "HTTP/1.1 {response}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                )
                .unwrap();
            }
        });
        let client = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(4))
            .build()
            .unwrap();
        let result = tauri::async_runtime::block_on(check(
            &client,
            &format!("{root}/api"),
            &releases,
            &Version::new(1, 9, 0),
        ))
        .unwrap();
        let page = format!("{releases}/tag/v1.10.0");
        assert_eq!(
            serde_json::to_value(result).unwrap(),
            json!({
                "status":"update_available", "currentVersion":"1.9.0", "latestVersion":"v1.10.0",
                "publishedAt":"", "notes":"", "hasExeAsset":false, "assetName":null,
                "downloadUrl":page, "releaseUrl":page, "canAutoInstall":false
            })
        );
        server.join().unwrap();
    }

    #[test]
    fn api_release_maps_notes_date_and_executable() {
        let release: Release = serde_json::from_value(json!({
            "tag_name":"v1.2.0", "body":" 修复更新检查 ", "published_at":"2026-12-01T00:00:00Z",
            "assets":[{"name":"notes.txt","browser_download_url":"https://example.org/notes"},
                      {"name":"app.EXE","browser_download_url":"https://example.org/app.EXE"}]
        }))
        .unwrap();
        let value = release.result(&Version::new(1, 1, 0), RELEASES).unwrap();
        assert_eq!(
            serde_json::to_value(value).unwrap(),
            json!({
                "status":"update_available", "currentVersion":"1.1.0", "latestVersion":"v1.2.0",
                "publishedAt":"2026-12-01", "notes":"修复更新检查", "hasExeAsset":true,
                "assetName":"app.EXE", "downloadUrl":"https://example.org/app.EXE", "canAutoInstall":false,
                "releaseUrl":format!("{RELEASES}/tag/v1.2.0")
            })
        );
    }
}
