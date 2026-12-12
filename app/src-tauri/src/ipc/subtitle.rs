//! 透明字幕悬浮窗：独立无边框窗口 + 字幕偏好持久化。
//!
//! 设计参考三处：
//! - 本地 `sheen`（透明点击穿透层，Win32 `WS_EX_*` 与 Z 序处理见
//!   `crates/sheen-win/src/window.rs`）：确认了「透明 + 工具窗口 + 置顶」这组窗口属性。
//! - 开源 `MusicBee-DesktopLyrics`（C# WPF 桌面歌词）：无边框 `TopMost` 窗口、拖动即改位置、
//!   字体/颜色在独立设置面板里调并持久化。
//! - Tauri v2 官方文档（WindowConfig / window-state 插件）：`transparent`、`alwaysOnTop`、
//!   `skipTaskbar`、`shadow` 等窗口字段与位置恢复方式。
//!
//! 与歌词项目不同的一点：这里不自己画像素，文本由 WebView 里的 React 渲染，所以只需把
//! 「窗口属性 + 偏好」做对，排版交给 `SubtitleOverlay`。

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use meeting_copilot_application::settings::PortError;
use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

use crate::ipc::dto::IpcErrorDto;

/// 字幕窗口标签：前端与 Rust 都靠它定位同一个窗口。
const WINDOW_LABEL: &str = "subtitle";
/// 偏好文件：与 `ui.json`、`settings.json` 分开，坏了不连累主界面。
const CONFIG_FILE: &str = "subtitle.json";

const MIN_FONT_SIZE: f64 = 14.0;
const MAX_FONT_SIZE: f64 = 96.0;
const DEFAULT_FONT_SIZE: f64 = 32.0;

const MIN_WIDTH: u32 = 320;
const MAX_WIDTH: u32 = 4096;
const MIN_HEIGHT: u32 = 60;
const MAX_HEIGHT: u32 = 900;

/// 拖动时 `Moved` 事件非常密，节流后再落盘，避免每一像素写一次文件。
const GEOMETRY_PERSIST_INTERVAL: Duration = Duration::from_millis(400);

/// 暴露给前端的字幕偏好（camelCase，与 TS 的 `SubtitlePrefsDto` 对齐）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubtitlePrefsDto {
    pub font_size: f64,
    pub background_opacity: f64,
    pub always_on_top: bool,
    pub width: u32,
    pub height: u32,
    pub x: Option<i32>,
    pub y: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SubtitleFileV1 {
    schema_version: u32,
    font_size: f64,
    background_opacity: f64,
    always_on_top: bool,
    width: u32,
    height: u32,
    x: Option<i32>,
    y: Option<i32>,
}

impl Default for SubtitleFileV1 {
    fn default() -> Self {
        Self {
            schema_version: 1,
            font_size: DEFAULT_FONT_SIZE,
            background_opacity: 0.25,
            always_on_top: true,
            width: 960,
            height: 150,
            x: None,
            y: None,
        }
    }
}

/// 数值一律夹到安全区间：坏值（NaN、过大、负宽）不该让字幕窗口变形或看不见。
fn clamp_finite(value: f64, min: f64, max: f64, fallback: f64) -> f64 {
    if value.is_finite() {
        value.clamp(min, max)
    } else {
        fallback
    }
}

impl SubtitleFileV1 {
    fn sanitized(mut self) -> Self {
        if self.schema_version != 1 {
            self = Self::default();
        }
        self.font_size = clamp_finite(self.font_size, MIN_FONT_SIZE, MAX_FONT_SIZE, DEFAULT_FONT_SIZE);
        self.background_opacity = clamp_finite(self.background_opacity, 0.0, 1.0, 0.25);
        self.width = self.width.clamp(MIN_WIDTH, MAX_WIDTH);
        self.height = self.height.clamp(MIN_HEIGHT, MAX_HEIGHT);
        self
    }

    fn to_dto(&self) -> SubtitlePrefsDto {
        SubtitlePrefsDto {
            font_size: self.font_size,
            background_opacity: self.background_opacity,
            always_on_top: self.always_on_top,
            width: self.width,
            height: self.height,
            x: self.x,
            y: self.y,
        }
    }

    fn from_dto(dto: &SubtitlePrefsDto) -> Self {
        Self {
            schema_version: 1,
            font_size: dto.font_size,
            background_opacity: dto.background_opacity,
            always_on_top: dto.always_on_top,
            width: dto.width,
            height: dto.height,
            x: dto.x,
            y: dto.y,
        }
    }
}

/// 字幕偏好的磁盘存储：临时文件 + 同目录替换，写一半崩了也不会读回坏 JSON。
pub struct SubtitlePrefsStore {
    dir: PathBuf,
}

impl SubtitlePrefsStore {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    fn main_path(&self) -> PathBuf {
        self.dir.join(CONFIG_FILE)
    }

    fn load(&self) -> SubtitleFileV1 {
        let Ok(text) = fs::read_to_string(self.main_path()) else {
            return SubtitleFileV1::default();
        };
        match serde_json::from_str::<SubtitleFileV1>(&text) {
            Ok(file) if file.schema_version == 1 => file.sanitized(),
            _ => SubtitleFileV1::default(),
        }
    }

    fn save(&self, file: &SubtitleFileV1) -> Result<(), PortError> {
        fs::create_dir_all(&self.dir).map_err(|_| PortError::Unavailable)?;
        let json = serde_json::to_vec_pretty(file).map_err(|_| PortError::Corrupted)?;
        let tmp = self.dir.join("subtitle.json.tmp");
        fs::write(&tmp, json).map_err(|_| PortError::Unavailable)?;
        fs::rename(&tmp, self.main_path()).map_err(|_| PortError::Unavailable)
    }
}

/// 字幕偏好运行态：偏好读写 + 拖动/改尺寸后的几何节流落盘。
pub struct SubtitlePrefsState {
    store: SubtitlePrefsStore,
    last_geometry_save: Mutex<Option<Instant>>,
}

impl SubtitlePrefsState {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self {
            store: SubtitlePrefsStore::new(dir),
            last_geometry_save: Mutex::new(None),
        }
    }

    pub fn prefs(&self) -> SubtitlePrefsDto {
        self.store.load().to_dto()
    }

    pub fn save(&self, input: &SubtitlePrefsDto) -> Result<SubtitlePrefsDto, IpcErrorDto> {
        let file = SubtitleFileV1::from_dto(input).sanitized();
        self.store.save(&file).map_err(|_| {
            IpcErrorDto::new("subtitle_prefs_unwritable", "字幕偏好保存失败。", true)
        })?;
        Ok(file.to_dto())
    }

    /// 窗口被拖动或改大小后记录几何；400ms 内的连续事件只写一次。
    pub fn observe_geometry(&self, x: i32, y: i32, width: u32, height: u32) {
        if let Ok(mut last) = self.last_geometry_save.lock() {
            if let Some(previous) = *last {
                if previous.elapsed() < GEOMETRY_PERSIST_INTERVAL {
                    return;
                }
            }
            *last = Some(Instant::now());
        }
        let mut file = self.store.load();
        file.x = Some(x);
        file.y = Some(y);
        file.width = width;
        file.height = height;
        let _ = self.store.save(&file.sanitized());
    }
}

#[tauri::command]
pub fn subtitle_prefs(state: State<'_, Arc<SubtitlePrefsState>>) -> SubtitlePrefsDto {
    state.prefs()
}

#[tauri::command]
pub fn subtitle_prefs_save(
    app: AppHandle,
    state: State<'_, Arc<SubtitlePrefsState>>,
    input: SubtitlePrefsDto,
) -> Result<SubtitlePrefsDto, IpcErrorDto> {
    let saved = state.save(&input)?;
    // 置顶是窗口级属性，保存后立刻作用到已开着的字幕窗口。
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let _ = window.set_always_on_top(saved.always_on_top);
    }
    Ok(saved)
}

#[tauri::command]
pub fn subtitle_status(app: AppHandle) -> bool {
    app.get_webview_window(WINDOW_LABEL)
        .is_some_and(|window| window.is_visible().unwrap_or(false))
}

#[tauri::command]
pub async fn subtitle_open(
    app: AppHandle,
    state: State<'_, Arc<SubtitlePrefsState>>,
) -> Result<(), IpcErrorDto> {
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let _ = window.show();
        return Ok(());
    }

    let prefs = state.prefs();
    let mut builder =
        WebviewWindowBuilder::new(&app, WINDOW_LABEL, WebviewUrl::App("index.html".into()))
            .title("会议副驾 · 字幕")
            .transparent(true)
            .decorations(false)
            .shadow(false)
            .always_on_top(prefs.always_on_top)
            .skip_taskbar(true)
            .resizable(true)
            .min_inner_size(MIN_WIDTH as f64, MIN_HEIGHT as f64)
            .inner_size(prefs.width as f64, prefs.height as f64)
            .focused(false)
            .visible(true)
            // 同一份前端包，用这个标记切成字幕渲染分支（见 main.tsx）。
            .initialization_script("window.__MEETING_SUBTITLE__ = true;");
    if let (Some(x), Some(y)) = (prefs.x, prefs.y) {
        builder = builder.position(f64::from(x), f64::from(y));
    }
    let window = builder.build().map_err(|error| {
        IpcErrorDto::new(
            "subtitle_window_failed",
            &format!("字幕窗口打开失败：{error}"),
            true,
        )
    })?;

    // 拖动/改尺寸后把位置存下来；下次打开字幕回到原位。
    let prefs_state = Arc::clone(state.inner());
    let handle = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Moved(position) => {
            if let Some(window) = handle.get_webview_window(WINDOW_LABEL) {
                if let Ok(size) = window.outer_size() {
                    prefs_state.observe_geometry(position.x, position.y, size.width, size.height);
                }
            }
        }
        WindowEvent::Resized(size) => {
            if let Some(window) = handle.get_webview_window(WINDOW_LABEL) {
                if let Ok(position) = window.outer_position() {
                    prefs_state.observe_geometry(position.x, position.y, size.width, size.height);
                }
            }
        }
        // 字幕窗被关掉后，工作框若还处于隐藏态要拉回来，别让进程只剩个隐形窗口。
        WindowEvent::CloseRequested { .. } => {
            if let Some(main) = handle.get_webview_window("main") {
                if !main.is_visible().unwrap_or(true) {
                    let _ = main.show();
                    let _ = main.set_focus();
                }
            }
        }
        _ => {}
    });

    Ok(())
}

#[tauri::command]
pub fn subtitle_close(app: AppHandle) -> Result<(), IpcErrorDto> {
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        window.close().map_err(|error| {
            IpcErrorDto::new(
                "subtitle_close_failed",
                &format!("关闭字幕窗口失败：{error}"),
                true,
            )
        })?;
    }
    // 关字幕时把被隐藏的工作框拉回来，避免进程只剩不可见窗口。
    if let Some(main) = app.get_webview_window("main") {
        if !main.is_visible().unwrap_or(true) {
            let _ = main.show();
            let _ = main.set_focus();
        }
    }
    Ok(())
}

/// 从字幕窗重新打开被隐藏的工作框。
#[tauri::command]
pub fn main_window_show(app: AppHandle) -> Result<(), IpcErrorDto> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| IpcErrorDto::new("main_window_missing", "工作框不存在。", false))?;
    let _ = window.unminimize();
    window
        .show()
        .map_err(|error| IpcErrorDto::new("main_window_show_failed", &format!("打开工作框失败：{error}"), true))?;
    let _ = window.set_focus();
    Ok(())
}

/// 拖动窗口：由前端在字幕区按下鼠标时调用，避免依赖 JS 窗口权限。
#[tauri::command]
pub fn subtitle_start_drag(app: AppHandle) -> Result<(), IpcErrorDto> {
    let window = app.get_webview_window(WINDOW_LABEL).ok_or_else(|| {
        IpcErrorDto::new("subtitle_window_missing", "字幕窗口不存在。", false)
    })?;
    window.start_dragging().map_err(|error| {
        IpcErrorDto::new(
            "subtitle_drag_failed",
            &format!("拖动字幕窗口失败：{error}"),
            true,
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join(".tmp")
            .join("subtitle-prefs-tests")
            .join(name);
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn missing_file_falls_back_to_defaults() {
        let state = SubtitlePrefsState::new(temp_dir("missing"));
        let prefs = state.prefs();
        assert_eq!(prefs.font_size, DEFAULT_FONT_SIZE);
        assert!(prefs.always_on_top);
        assert_eq!(prefs.x, None);
    }

    #[test]
    fn weird_values_are_clamped() {
        let state = SubtitlePrefsState::new(temp_dir("clamp"));
        let saved = state
            .save(&SubtitlePrefsDto {
                font_size: f64::NAN,
                background_opacity: 9.0,
                always_on_top: false,
                width: 1,
                height: 99999,
                x: Some(10),
                y: Some(20),
            })
            .expect("save");
        assert_eq!(saved.font_size, DEFAULT_FONT_SIZE);
        assert_eq!(saved.background_opacity, 1.0);
        assert_eq!(saved.width, MIN_WIDTH);
        assert_eq!(saved.height, MAX_HEIGHT);
        assert!(!saved.always_on_top);
    }

    #[test]
    fn save_then_load_roundtrips() {
        let state = SubtitlePrefsState::new(temp_dir("roundtrip"));
        let input = SubtitlePrefsDto {
            font_size: 44.0,
            background_opacity: 0.4,
            always_on_top: false,
            width: 1200,
            height: 180,
            x: Some(120),
            y: Some(340),
        };
        let saved = state.save(&input).expect("save");
        assert_eq!(saved, input);
        assert_eq!(state.prefs(), input);
    }
}