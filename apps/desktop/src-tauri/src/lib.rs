use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, State};

struct PendingOpenFile(Mutex<Option<String>>);

const ALLOWED_READ_EXTS: &[&str] = &[
    "mindmap", "json", "xmind", "mm", "xml", "md", "markdown", "txt",
];
const ALLOWED_WRITE_EXTS: &[&str] = &["mindmap", "json", "md", "svg", "png"];
const MAX_READ_FILE_BYTES: u64 = 50 * 1024 * 1024;
const MAX_WRITE_FILE_BYTES: usize = 100 * 1024 * 1024;

static ATOMIC_TMP_SEQ: AtomicU64 = AtomicU64::new(0);

fn has_allowed_extension(path: &Path, allowed: &[&str]) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| allowed.iter().any(|a| ext.eq_ignore_ascii_case(a)))
        .unwrap_or(false)
}

fn sanitize_draft_id(id: &str) -> String {
    let cleaned: String = id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "default".to_string()
    } else {
        cleaned
    }
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode_utf8(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err("Incomplete percent-escape in path header".to_string());
            }
            let hi = hex_nibble(bytes[i + 1])
                .ok_or_else(|| "Invalid hex digit in path header".to_string())?;
            let lo = hex_nibble(bytes[i + 2])
                .ok_or_else(|| "Invalid hex digit in path header".to_string())?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|e| format!("Invalid UTF-8 path header: {e}"))
}

fn base64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let max_b64_len = (MAX_WRITE_FILE_BYTES / 3 + 1) * 4;
    if input.len() > max_b64_len {
        return Err(format!(
            "Export payload exceeds maximum supported size ({} MB)",
            MAX_WRITE_FILE_BYTES / (1024 * 1024)
        ));
    }
    let mut out = Vec::with_capacity((input.len() / 4) * 3);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;

    for &b in input.as_bytes() {
        if b.is_ascii_whitespace() {
            continue;
        }
        if b == b'=' {
            break;
        }
        let val = base64_val(b).ok_or_else(|| "Invalid base64 character in payload".to_string())?;
        buf = (buf << 6) | u32::from(val);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    Ok(out)
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create target directory: {e}"))?;
        }
    }

    let seq = ATOMIC_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_name = format!("~raymind-{}-{seq}.tmp", std::process::id());
    let tmp_path = match path.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent.join(tmp_name),
        _ => PathBuf::from(tmp_name),
    };

    if let Err(e) = fs::write(&tmp_path, bytes) {
        let _ = fs::remove_file(&tmp_path);
        // Fall back to direct write if creating a sibling temp file is restricted
        return fs::write(path, bytes)
            .map_err(|direct_err| format!("Failed to write file {}: {direct_err} (temp write failed: {e})", path.display()));
    }

    if let Err(first_err) = fs::rename(&tmp_path, path) {
        // On Windows, fs::rename fails when destination exists or antivirus/OneDrive briefly locks the file.
        #[cfg(target_os = "windows")]
        {
            for _ in 0..3 {
                if path.exists() {
                    let _ = fs::remove_file(path);
                }
                if fs::rename(&tmp_path, path).is_ok() {
                    return Ok(());
                }
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
        }
        let _ = fs::remove_file(&tmp_path);
        // Final fallback: direct write to target path (avoids failing user export due to temp rename policy)
        if fs::write(path, bytes).is_ok() {
            return Ok(());
        }
        return Err(format!(
            "Failed to commit file {}: {first_err}",
            path.display()
        ));
    }

    Ok(())
}

fn validate_and_write_mindmap_file(path: &str, bytes: &[u8]) -> Result<(), String> {
    let p = Path::new(path);
    if !has_allowed_extension(p, ALLOWED_WRITE_EXTS) {
        return Err(format!("Unsupported export extension: {path}"));
    }
    if bytes.len() > MAX_WRITE_FILE_BYTES {
        return Err(format!(
            "Export payload exceeds maximum supported size ({} MB)",
            MAX_WRITE_FILE_BYTES / (1024 * 1024)
        ));
    }
    atomic_write(p, bytes)
}

fn draft_file_path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    let drafts_dir = base.join("drafts");
    fs::create_dir_all(&drafts_dir)
        .map_err(|e| format!("Failed to create drafts directory: {e}"))?;
    Ok(drafts_dir.join(format!("{}.json", sanitize_draft_id(id))))
}

#[tauri::command]
fn read_mindmap_file(path: String) -> Result<Response, String> {
    let p = Path::new(&path);
    if !has_allowed_extension(p, ALLOWED_READ_EXTS) {
        return Err(format!("Unsupported file extension: {path}"));
    }
    let meta = fs::metadata(p).map_err(|e| format!("Failed to inspect file {path}: {e}"))?;
    if !meta.is_file() {
        return Err(format!("Target path is not a regular file: {path}"));
    }
    if meta.len() > MAX_READ_FILE_BYTES {
        return Err(format!(
            "File exceeds maximum supported size ({} MB): {path}",
            MAX_READ_FILE_BYTES / (1024 * 1024)
        ));
    }
    let bytes = fs::read(p).map_err(|e| format!("Failed to read file {path}: {e}"))?;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn write_mindmap_file(request: Request<'_>) -> Result<(), String> {
    match request.body() {
        InvokeBody::Raw(bytes) => {
            let encoded_path = request
                .headers()
                .get("x-file-path")
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| "Missing x-file-path header".to_string())?;
            let path = percent_decode_utf8(encoded_path)?;
            validate_and_write_mindmap_file(&path, bytes)
        }
        InvokeBody::Json(val) => {
            // Graceful fallback if Tauri IPC fell back to JSON/postMessage transport
            if let Some(arr) = val.as_array() {
                let encoded_path = request
                    .headers()
                    .get("x-file-path")
                    .and_then(|v| v.to_str().ok())
                    .ok_or_else(|| "Missing x-file-path header".to_string())?;
                let path = percent_decode_utf8(encoded_path)?;
                let mut bytes = Vec::with_capacity(arr.len());
                for item in arr {
                    let b = item
                        .as_u64()
                        .and_then(|n| u8::try_from(n).ok())
                        .ok_or_else(|| "Invalid byte value in JSON payload".to_string())?;
                    bytes.push(b);
                }
                return validate_and_write_mindmap_file(&path, &bytes);
            }
            if let Some(obj) = val.as_object() {
                let path = obj
                    .get("path")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing path in JSON payload".to_string())?;
                if let Some(b64) = obj.get("dataBase64").and_then(|v| v.as_str()) {
                    let bytes = decode_base64(b64)?;
                    return validate_and_write_mindmap_file(path, &bytes);
                }
            }
            Err("Expected raw binary request body".to_string())
        }
    }
}

#[tauri::command]
fn write_mindmap_file_base64(path: String, data_base64: String) -> Result<(), String> {
    let bytes = decode_base64(&data_base64)?;
    validate_and_write_mindmap_file(&path, &bytes)
}

#[tauri::command]
fn load_draft_document(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let target = draft_file_path(&app, &id)?;
    if !target.exists() {
        return Ok(None);
    }
    let meta = fs::metadata(&target).map_err(|e| format!("Failed to inspect draft: {e}"))?;
    if meta.len() > MAX_READ_FILE_BYTES {
        return Err("Draft file exceeds maximum supported size".to_string());
    }
    fs::read_to_string(&target)
        .map(Some)
        .map_err(|e| format!("Failed to read draft: {e}"))
}

#[tauri::command]
fn save_draft_document(app: AppHandle, id: String, json: String) -> Result<(), String> {
    if json.len() > MAX_WRITE_FILE_BYTES {
        return Err("Draft payload exceeds maximum supported size".to_string());
    }
    let target = draft_file_path(&app, &id)?;
    atomic_write(&target, json.as_bytes())
}

#[tauri::command]
fn take_pending_open_file(state: State<'_, PendingOpenFile>) -> Option<String> {
    state.0.lock().ok().and_then(|mut guard| guard.take())
}

#[tauri::command]
fn set_window_mode(window: tauri::WebviewWindow, mode: String) -> Result<(), String> {
    if mode != "editor" {
        return Ok(());
    }

    let target_w: f64 = 1360.0;
    let target_h: f64 = 860.0;
    let min_w: f64 = 960.0;
    let min_h: f64 = 620.0;

    window
        .set_min_size(Some(tauri::LogicalSize::new(min_w, min_h)))
        .map_err(|e| format!("Failed to set min size: {e}"))?;

    if window.is_maximized().unwrap_or(false) {
        return Ok(());
    }

    let (final_w, final_h, origin_x, origin_y) =
        if let Ok(Some(monitor)) = window.current_monitor() {
            let scale = monitor.scale_factor();
            let work = monitor.work_area();
            let work_w = work.size.width as f64 / scale;
            let work_h = work.size.height as f64 / scale;
            let work_x = work.position.x as f64 / scale;
            let work_y = work.position.y as f64 / scale;

            let w = target_w.min((work_w - 48.0).max(min_w));
            let h = target_h.min((work_h - 48.0).max(min_h));
            let x = work_x + (work_w - w) * 0.5;
            let y = work_y + (work_h - h) * 0.5;
            (w, h, Some(x), Some(y))
        } else {
            (target_w, target_h, None, None)
        };

    window
        .set_size(tauri::LogicalSize::new(final_w, final_h))
        .map_err(|e| format!("Failed to set window size: {e}"))?;

    if let (Some(x), Some(y)) = (origin_x, origin_y) {
        let _ = window.set_position(tauri::LogicalPosition::new(x, y));
    } else {
        let _ = window.center();
    }

    Ok(())
}

fn build_native_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let export_svg = MenuItem::with_id(app, "export-svg", "导出矢量 SVG...", true, None::<&str>)?;
    let export_png = MenuItem::with_id(app, "export-png", "导出 2x 高清 PNG...", true, None::<&str>)?;
    let export_md = MenuItem::with_id(app, "export-md", "导出 Markdown 大纲...", true, None::<&str>)?;
    let export_json = MenuItem::with_id(app, "export-json", "导出 Mindmap JSON...", true, None::<&str>)?;
    let export_submenu = Submenu::with_items(
        app,
        "导出",
        true,
        &[&export_svg, &export_png, &export_md, &export_json],
    )?;

    let file_new = MenuItem::with_id(app, "new", "新建导图", true, Some("CmdOrCtrl+N"))?;
    let file_open = MenuItem::with_id(app, "open", "打开文件...", true, Some("CmdOrCtrl+O"))?;
    let file_save = MenuItem::with_id(app, "save", "保存", true, Some("CmdOrCtrl+S"))?;
    let file_save_as = MenuItem::with_id(app, "save-as", "另存为...", true, Some("CmdOrCtrl+Shift+S"))?;
    let file_menu = Submenu::with_items(
        app,
        "文件",
        true,
        &[
            &file_new,
            &file_open,
            &PredefinedMenuItem::separator(app)?,
            &file_save,
            &file_save_as,
            &PredefinedMenuItem::separator(app)?,
            &export_submenu,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, Some("关闭窗口"))?,
        ],
    )?;

    let edit_undo = MenuItem::with_id(app, "undo", "撤销", true, Some("CmdOrCtrl+Z"))?;
    let edit_redo = MenuItem::with_id(app, "redo", "重做", true, Some("CmdOrCtrl+Shift+Z"))?;
    let edit_menu = Submenu::with_items(
        app,
        "编辑",
        true,
        &[
            &edit_undo,
            &edit_redo,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some("剪切"))?,
            &PredefinedMenuItem::copy(app, Some("复制"))?,
            &PredefinedMenuItem::paste(app, Some("粘贴"))?,
            &PredefinedMenuItem::select_all(app, Some("全选"))?,
        ],
    )?;

    let view_outline = MenuItem::with_id(app, "toggle-outline", "切换脑图 / 大纲模式", true, Some("CmdOrCtrl+\\"))?;
    let view_fit = MenuItem::with_id(app, "fit-view", "适应画布居中", true, Some("CmdOrCtrl+0"))?;
    let view_zoom_in = MenuItem::with_id(app, "zoom-in", "放大", true, Some("CmdOrCtrl+="))?;
    let view_zoom_out = MenuItem::with_id(app, "zoom-out", "缩小", true, Some("CmdOrCtrl+-"))?;
    let view_zoom_reset = MenuItem::with_id(app, "zoom-reset", "重置缩放 100%", true, None::<&str>)?;
    let view_menu = Submenu::with_items(
        app,
        "视图",
        true,
        &[
            &view_outline,
            &PredefinedMenuItem::separator(app)?,
            &view_fit,
            &view_zoom_in,
            &view_zoom_out,
            &view_zoom_reset,
        ],
    )?;

    let window_menu = Submenu::with_items(
        app,
        "窗口",
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some("最小化"))?,
            &PredefinedMenuItem::maximize(app, Some("缩放"))?,
        ],
    )?;

    #[cfg(target_os = "macos")]
    {
        let app_menu = Submenu::with_items(
            app,
            "RayMind",
            true,
            &[
                &PredefinedMenuItem::about(app, Some("关于 RayMind"), None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, Some("服务"))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, Some("隐藏 RayMind"))?,
                &PredefinedMenuItem::hide_others(app, Some("隐藏其他"))?,
                &PredefinedMenuItem::show_all(app, Some("全部显示"))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::quit(app, Some("退出 RayMind"))?,
            ],
        )?;
        Menu::with_items(app, &[&app_menu, &file_menu, &edit_menu, &view_menu, &window_menu])
    }

    #[cfg(not(target_os = "macos"))]
    {
        Menu::with_items(app, &[&file_menu, &edit_menu, &view_menu, &window_menu])
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Capture CLI file path passed on Windows/Linux launch
    let initial_cli_file = std::env::args()
        .skip(1)
        .find(|arg| has_allowed_extension(Path::new(arg), ALLOWED_READ_EXTS));

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(PendingOpenFile(Mutex::new(initial_cli_file)))
        .invoke_handler(tauri::generate_handler![
            read_mindmap_file,
            write_mindmap_file,
            write_mindmap_file_base64,
            load_draft_document,
            save_draft_document,
            take_pending_open_file,
            set_window_mode
        ])
        .setup(|app| {
            let menu = build_native_menu(app.handle())?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            let _ = app.emit("menu-action", id);
        })
        .build(tauri::generate_context!())
        .expect("error while building RayMind desktop app");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            if let Some(path) = urls
                .into_iter()
                .filter_map(|u| u.to_file_path().ok())
                .find(|p| has_allowed_extension(p, ALLOWED_READ_EXTS))
            {
                let path_str = path.to_string_lossy().to_string();
                if let Some(state) = app_handle.try_state::<PendingOpenFile>() {
                    if let Ok(mut guard) = state.0.lock() {
                        *guard = Some(path_str.clone());
                    }
                }
                let _ = app_handle.emit("open-file-path", path_str);
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_allowed_extensions_case_insensitively() {
        assert!(has_allowed_extension(
            Path::new("demo.MINDMAP"),
            ALLOWED_READ_EXTS
        ));
        assert!(has_allowed_extension(
            Path::new("export.PNG"),
            ALLOWED_WRITE_EXTS
        ));
        assert!(!has_allowed_extension(
            Path::new("secret.sh"),
            ALLOWED_READ_EXTS
        ));
        assert!(!has_allowed_extension(
            Path::new("noext"),
            ALLOWED_WRITE_EXTS
        ));
    }

    #[test]
    fn sanitizes_draft_ids() {
        assert_eq!(sanitize_draft_id("default-mindmap"), "default-mindmap");
        assert_eq!(sanitize_draft_id("../evil/id"), "___evil_id");
        assert_eq!(sanitize_draft_id(""), "default");
    }

    #[test]
    fn decodes_utf8_percent_encoded_paths() {
        let encoded = "%2FUsers%2Fray%2F%E6%80%9D%E7%BB%B4%E5%AF%BC%E5%9B%BE%20v1.mindmap.json";
        assert_eq!(
            percent_decode_utf8(encoded).unwrap(),
            "/Users/ray/思维导图 v1.mindmap.json"
        );
        assert!(percent_decode_utf8("%ZZ").is_err());
        assert!(percent_decode_utf8("abc%2").is_err());
    }

    #[test]
    fn decodes_base64_payloads() {
        assert_eq!(decode_base64("").unwrap(), Vec::<u8>::new());
        assert_eq!(decode_base64("SGVsbG8=").unwrap(), b"Hello");
        assert_eq!(decode_base64("UmF5TWluZA==").unwrap(), b"RayMind");
        assert_eq!(
            decode_base64("5oCd57u05a+85Zu+").unwrap(),
            "思维导图".as_bytes()
        );
        assert!(decode_base64("!!!invalid!!!").is_err());
    }

    #[test]
    fn atomic_write_creates_overwrites_and_leaves_no_temp_files() {
        let dir = std::env::temp_dir().join(format!("raymind_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let file = dir.join("nested").join("sample.mindmap.json");

        atomic_write(&file, b"{\"v\":1}").expect("initial write");
        assert_eq!(fs::read(&file).unwrap(), b"{\"v\":1}");

        atomic_write(&file, b"{\"v\":2}").expect("overwrite");
        assert_eq!(fs::read(&file).unwrap(), b"{\"v\":2}");

        let entries: Vec<_> = fs::read_dir(file.parent().unwrap())
            .unwrap()
            .filter_map(|e| e.ok())
            .collect();
        assert_eq!(entries.len(), 1, "expected only target file, no leftover .tmp");

        let _ = fs::remove_dir_all(&dir);
    }
}
