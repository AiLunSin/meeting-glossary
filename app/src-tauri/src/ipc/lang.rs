//! 语言与翻译偏好：界面语言、源/目标语言、是否开启实时翻译。
//!
//! 单独存 `lang.json`，与 `ui.json`（显示方式）、`settings.json`（恰 4 键）分开；
//! 坏值统一回默认，不认识的语种当作未设置处理。

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use meeting_copilot_application::settings::PortError;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::ipc::dto::IpcErrorDto;

const CONFIG_FILE: &str = "lang.json";
const DEFAULT_UI_LANG: &str = "zh";
const DEFAULT_SOURCE_LANG: &str = "zh";
const DEFAULT_TARGET_LANG: &str = "en";

/// 允许的语种码；前端下拉与 ASR/翻译共用。
pub const LANGS: [&str; 8] = ["zh", "en", "ja", "ko", "fr", "de", "es", "ru"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LangPrefsDto {
    pub ui_lang: String,
    pub translate_enabled: bool,
    pub source_lang: String,
    pub target_lang: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LangFileV1 {
    schema_version: u32,
    ui_lang: String,
    translate_enabled: bool,
    source_lang: String,
    target_lang: String,
}

impl Default for LangFileV1 {
    fn default() -> Self {
        Self {
            schema_version: 1,
            ui_lang: DEFAULT_UI_LANG.to_owned(),
            translate_enabled: false,
            source_lang: DEFAULT_SOURCE_LANG.to_owned(),
            target_lang: DEFAULT_TARGET_LANG.to_owned(),
        }
    }
}

fn sanitized_lang(raw: &str, fallback: &str) -> String {
    let code = raw.trim();
    if LANGS.contains(&code) {
        code.to_owned()
    } else {
        fallback.to_owned()
    }
}

impl LangFileV1 {
    fn sanitized(mut self) -> Self {
        if self.schema_version != 1 {
            self = Self::default();
        }
        self.ui_lang = sanitized_lang(&self.ui_lang, DEFAULT_UI_LANG);
        self.source_lang = sanitized_lang(&self.source_lang, DEFAULT_SOURCE_LANG);
        self.target_lang = sanitized_lang(&self.target_lang, DEFAULT_TARGET_LANG);
        // 同语种翻译无意义，回退到中→英。
        if self.source_lang == self.target_lang {
            self.source_lang = DEFAULT_SOURCE_LANG.to_owned();
            self.target_lang = DEFAULT_TARGET_LANG.to_owned();
        }
        self
    }

    fn to_dto(&self) -> LangPrefsDto {
        LangPrefsDto {
            ui_lang: self.ui_lang.clone(),
            translate_enabled: self.translate_enabled,
            source_lang: self.source_lang.clone(),
            target_lang: self.target_lang.clone(),
        }
    }
}

pub struct LangPrefsStore {
    dir: PathBuf,
}

impl LangPrefsStore {
    fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    fn main_path(&self) -> PathBuf {
        self.dir.join(CONFIG_FILE)
    }

    fn load(&self) -> LangFileV1 {
        let Ok(text) = fs::read_to_string(self.main_path()) else {
            return LangFileV1::default();
        };
        match serde_json::from_str::<LangFileV1>(&text) {
            Ok(file) if file.schema_version == 1 => file.sanitized(),
            _ => LangFileV1::default(),
        }
    }

    fn save(&self, file: &LangFileV1) -> Result<(), PortError> {
        fs::create_dir_all(&self.dir).map_err(|_| PortError::Unavailable)?;
        let json = serde_json::to_vec_pretty(file).map_err(|_| PortError::Corrupted)?;
        let tmp = self.dir.join("lang.json.tmp");
        fs::write(&tmp, json).map_err(|_| PortError::Unavailable)?;
        fs::rename(&tmp, self.main_path()).map_err(|_| PortError::Unavailable)
    }
}

pub struct LangPrefsState {
    store: LangPrefsStore,
}

impl LangPrefsState {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self {
            store: LangPrefsStore::new(dir),
        }
    }

    pub fn prefs(&self) -> LangPrefsDto {
        self.store.load().to_dto()
    }

    pub fn save(&self, input: &LangPrefsDto) -> Result<LangPrefsDto, IpcErrorDto> {
        let file = LangFileV1 {
            schema_version: 1,
            ui_lang: input.ui_lang.clone(),
            translate_enabled: input.translate_enabled,
            source_lang: input.source_lang.clone(),
            target_lang: input.target_lang.clone(),
        }
        .sanitized();
        self.store.save(&file).map_err(|_| {
            IpcErrorDto::new("lang_prefs_unwritable", "语言设置保存失败。", true)
        })?;
        Ok(file.to_dto())
    }
}

#[tauri::command]
pub fn lang_prefs(state: State<'_, Arc<LangPrefsState>>) -> LangPrefsDto {
    state.prefs()
}

#[tauri::command]
pub fn lang_prefs_save(
    state: State<'_, Arc<LangPrefsState>>,
    input: LangPrefsDto,
) -> Result<LangPrefsDto, IpcErrorDto> {
    state.save(&input)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join(".tmp")
            .join("lang-prefs-tests")
            .join(name);
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn missing_file_defaults_to_chinese_ui() {
        let state = LangPrefsState::new(temp_dir("missing"));
        let prefs = state.prefs();
        assert_eq!(prefs.ui_lang, "zh");
        assert!(!prefs.translate_enabled);
        assert_eq!(prefs.target_lang, "en");
    }

    #[test]
    fn unknown_langs_are_sanitized() {
        let state = LangPrefsState::new(temp_dir("sanitize"));
        let saved = state
            .save(&LangPrefsDto {
                ui_lang: "xx".to_owned(),
                translate_enabled: true,
                source_lang: "klingon".to_owned(),
                target_lang: "klingon".to_owned(),
            })
            .expect("save");
        assert_eq!(saved.ui_lang, "zh");
        assert_eq!(saved.source_lang, "zh");
        assert_eq!(saved.target_lang, "en");
    }
}