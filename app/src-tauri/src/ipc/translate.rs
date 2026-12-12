//! 实时翻译：复用已配置的大模型，把转写文本翻成目标语言。
//!
//! 边界：只在用户开启翻译且拿到新文本时出网；后端加一层小缓存，避免字幕抖动时重复请求同一句。

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use tauri::State;

use crate::ipc::dto::IpcErrorDto;
use crate::ipc::state::AppState;

/// 单次翻译上限：字幕是一句/一截，过长就截断。
const MAX_INPUT_CHARS: usize = 600;
/// 输出上限：译文通常不会比原文长太多。
const MAX_TOKENS: u16 = 600;
/// 缓存条数上限，超了整批清空，避免内存无限涨。
const CACHE_CAP: usize = 512;

pub struct TranslateState {
    cache: Mutex<HashMap<String, String>>,
}

impl TranslateState {
    pub fn new() -> Self {
        Self {
            cache: Mutex::new(HashMap::new()),
        }
    }
}

fn lang_name(code: &str) -> &'static str {
    match code {
        "zh" => "简体中文",
        "en" => "English",
        "ja" => "日本語",
        "ko" => "한국어",
        "fr" => "Français",
        "de" => "Deutsch",
        "es" => "Español",
        "ru" => "Русский",
        _ => "English",
    }
}

/// 翻译一段文本；source 与 target 相同直接原样返回，不消耗模型额度。
#[tauri::command]
pub fn translate_text(
    state: State<'_, AppState>,
    cache_state: State<'_, Arc<TranslateState>>,
    text: String,
    source_lang: String,
    target_lang: String,
) -> Result<String, IpcErrorDto> {
    let source = source_lang.trim();
    let target = target_lang.trim();
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err(IpcErrorDto::new("empty_text", "没有可翻译的文本。", false));
    }
    if source == target {
        return Ok(trimmed.to_owned());
    }

    let limited: String = trimmed.chars().take(MAX_INPUT_CHARS).collect();
    let key = format!("{source}|{target}|{limited}");
    if let Ok(cache) = cache_state.cache.lock() {
        if let Some(hit) = cache.get(&key) {
            return Ok(hit.clone());
        }
    }

    let Some(secret) = crate::ipc::llm::read_secret(&state)? else {
        return Err(IpcErrorDto::new(
            "llm_key_missing",
            "请先在设置页配置 API Key，再使用翻译。",
            false,
        ));
    };
    let model = crate::ipc::llm::current_model(&state)?;
    let system = format!(
        "你是专业同声传译译者。把用户给出的文本从{}翻译成{}。\
只输出译文本身，不要解释、不要引号、不要 Markdown；专有名词可保留原文；\
语气自然、贴近会议口语；如果原文不完整，就只翻译已有部分，不要补全或编造。",
        lang_name(source),
        lang_name(target)
    );
    let translated = crate::ipc::llm::call_llm(&secret, &model, &system, &limited, MAX_TOKENS)?;
    let cleaned = translated.trim().trim_matches('"').trim().to_owned();
    if cleaned.is_empty() {
        return Err(IpcErrorDto::new(
            "translate_empty",
            "模型没有返回译文，请重试。",
            true,
        ));
    }

    if let Ok(mut cache) = cache_state.cache.lock() {
        if cache.len() >= CACHE_CAP {
            cache.clear();
        }
        cache.insert(key, cleaned.clone());
    }
    Ok(cleaned)
}