use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, State};

struct PendingOpenFile(Mutex<Option<String>>);

const ALLOWED_READ_EXTS: &[&str] = &[
    "mindmap", "json", "xmind", "mm", "xml", "md", "markdown", "txt",
];
const ALLOWED_WRITE_EXTS: &[&str] = &["mindmap", "json", "md", "svg", "png"];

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
fn read_mindmap_file(path: String) -> Result<Vec<u8>, String> {
    let p = Path::new(&path);
    if !has_allowed_extension(p, ALLOWED_READ_EXTS) {
        return Err(format!("Unsupported file extension: {path}"));
    }
    fs::read(p).map_err(|e| format!("Failed to read file {path}: {e}"))
}

#[tauri::command]
fn write_mindmap_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    let p = Path::new(&path);
    if !has_allowed_extension(p, ALLOWED_WRITE_EXTS) {
        return Err(format!("Unsupported export extension: {path}"));
    }
    if let Some(parent) = p.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create target directory: {e}"))?;
        }
    }
    fs::write(p, bytes).map_err(|e| format!("Failed to write file {path}: {e}"))
}

#[tauri::command]
fn load_draft_document(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let target = draft_file_path(&app, &id)?;
    if !target.exists() {
        return Ok(None);
    }
    fs::read_to_string(&target)
        .map(Some)
        .map_err(|e| format!("Failed to read draft: {e}"))
}

#[tauri::command]
fn save_draft_document(app: AppHandle, id: String, json: String) -> Result<(), String> {
    let target = draft_file_path(&app, &id)?;
    let tmp = target.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("Failed to write draft temp file: {e}"))?;
    fs::rename(&tmp, &target).map_err(|e| format!("Failed to commit draft file: {e}"))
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
            "Mindmap Studio",
            true,
            &[
                &PredefinedMenuItem::about(app, Some("关于 Mindmap Studio"), None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, Some("服务"))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, Some("隐藏 Mindmap Studio"))?,
                &PredefinedMenuItem::hide_others(app, Some("隐藏其他"))?,
                &PredefinedMenuItem::show_all(app, Some("全部显示"))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::quit(app, Some("退出 Mindmap Studio"))?,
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
        .expect("error while building Mindmap Studio desktop app");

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
