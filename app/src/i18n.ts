import { useSyncExternalStore } from "react";

import { invokeCommand } from "./bridge/tauri";

/** 界面语言与翻译偏好（与后端 `LangPrefsDto` 对齐）。 */
export interface LangPrefsDto {
  uiLang: string;
  translateEnabled: boolean;
  sourceLang: string;
  targetLang: string;
}

export const LANG_OPTIONS: readonly { code: string; label: string }[] = [
  { code: "zh", label: "中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "es", label: "Español" },
  { code: "ru", label: "Русский" },
];

const DEFAULT_PREFS: LangPrefsDto = {
  uiLang: "zh",
  translateEnabled: false,
  sourceLang: "zh",
  targetLang: "en",
};

let current: LangPrefsDto = DEFAULT_PREFS;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function normalize(raw: LangPrefsDto): LangPrefsDto {
  return {
    uiLang: raw.uiLang === "en" ? "en" : "zh",
    translateEnabled: raw.translateEnabled,
    sourceLang: raw.sourceLang === "" ? "zh" : raw.sourceLang,
    targetLang: raw.targetLang === "" ? "en" : raw.targetLang,
  };
}

export function useLangPrefs(): LangPrefsDto {
  return useSyncExternalStore(subscribe, () => current);
}

export async function loadLangPrefs(): Promise<void> {
  try {
    const prefs = await invokeCommand<LangPrefsDto>("lang_prefs");
    current = normalize(prefs);
    emit();
    applyTranslations();
  } catch {
    // 读不到就用默认中文
  }
}

export async function updateLangPrefs(patch: Partial<LangPrefsDto>): Promise<void> {
  const next = normalize({ ...current, ...patch });
  current = next;
  emit();
  applyTranslations();
  try {
    const saved = await invokeCommand<LangPrefsDto>("lang_prefs_save", { input: next });
    current = normalize(saved);
    emit();
    applyTranslations();
  } catch {
    // 保存失败仍保留本次会话内的选择
  }
}

/** 英文文案表；未收录的文案保持中文（配合 DOM 兜底翻译，覆盖未显式包裹的旧文案）。 */
const EN: Record<string, string> = {
  工作: "Work",
  设置: "Settings",
  暂停提示: "Pause tips",
  恢复提示: "Resume tips",
  未检测到会议: "No meeting detected",
  实时转写: "Live transcript",
  开始实时转写: "Start live transcript",
  停止转写: "Stop transcript",
  字幕: "Subtitles",
  字幕开: "Subtitles on",
  透明悬浮字幕: "Floating transparent subtitles",
  卡片: "Cards",
  清空: "Clear",
  质量: "Quality",
  暂无卡片: "No cards yet.",
  "选中一段文字，可以查意思、联网查，或直接让模型给提醒。":
    "Select text to look it up, search the web, or ask the model for tips.",
  "AI 提醒 / 怎么回": "AI tips / replies",
  "手动粘贴会议文本生成卡片": "Paste meeting text to create cards",
  "还没有转写内容。开始实时转写后，识别到的句子会逐条出现在这里。":
    "Nothing transcribed yet. Start live transcript and sentences will appear here.",
  "等待转写…": "Waiting for transcript…",
  开始转写: "Start transcript",
  字幕设置: "Subtitle settings",
  总在最前: "Always on top",
  取消总在最前: "Unpin",
  关闭字幕: "Close subtitles",
  字号: "Font size",
  背景: "Background",
  总在其他窗口上面: "Always on top of other windows",
  打开工作框: "Open work panel",
  "拖动任意空白处可移动字幕": "Drag any empty area to move subtitles",
  语言与翻译: "Language & translation",
  界面语言: "Interface language",
  "启用实时翻译（走已配置的大模型）": "Enable live translation (uses configured model)",
  源语言: "Source language",
  目标语言: "Target language",
  "配置一次，开会时就不用再翻这里": "Configure once, then just focus on the meeting",
  模型与凭据: "Model & credentials",
  界面显示: "Interface display",
  辅助回复窗口: "Assist window",
  联网查资料: "Web search",
  隐私与数据: "Privacy & data",
  测试连接: "Test connection",
  保存设置: "Save settings",
  清除设置: "Clear settings",
  打开日志: "Open log",
  收起高级信息: "Hide advanced info",
  展开高级信息: "Show advanced info",
  "粘贴 KEY": "Paste KEY",
  "粘贴 Key": "Paste Key",
  "已保存，重新输入可覆盖": "Saved; re-enter to overwrite",
  "只用于本次保存，不回显、不落盘。": "Only used for this save; never echoed or written to disk.",
  选择模型: "Model",
  服务地址: "Endpoint",
  默认服务: "Default endpoint",
  尚未配置: "Not configured",
  已保存未验证: "Saved, unverified",
  验证中: "Verifying",
  已验证: "Verified",
  验证失败: "Verification failed",
  冷却中: "Cooling down",
  悬停显示: "Show on hover",
  常显: "Always show",
  "左侧状态灯与右侧卡片平时只占一列窄条，鼠标移上去才展开文字。":
    "Status dots and cards stay compact until you hover to reveal text.",
  "转写时自动出卡（同一词 90 秒内不重复，每分钟最多 8 张）":
    "Auto-create cards while transcribing (same term deduped for 90s, max 8/min)",
  "生成卡片时自动补来源": "Auto-fill sources when creating cards",
  "提醒看最近（句）": "Tips window (lines)",
  "上下文（句）": "Context (lines)",
  保存: "Save",
  服务与限额: "Service & limits",
  "博查 Bocha（中文）": "Bocha (Chinese)",
  每小时上限: "Hourly limit",
  "检索 KEY": "Search KEY",
  清除: "Clear",
  "博查 已保存，留空不修改": "Bocha saved; leave blank to keep",
  "Tavily 已保存，留空不修改": "Tavily saved; leave blank to keep",
  "只有点「联网查」或勾选自动补来源时才会出网：发出去的是选中的词（≤80 字），不发整段转写；Key 存系统凭据，不进配置文件。":
    "Network is used only for Web search or auto-source; only the selected term (≤80 chars) is sent, never the transcript. Keys live in the OS credential store.",
  "只有点「联网查」或勾选自动补来源时才会出网：发出去的是选中的词（≤80 字），不发整段转写； Key 存系统凭据，不进配置文件。":
    "Network is used only for Web search or auto-source; only the selected term (≤80 chars) is sent. Keys live in the OS credential store.",
  自动外发: "Auto egress",
  查询脱敏: "Query masking",
  审计: "Audit",
  凭据: "Credentials",
  转写正文: "Transcript text",
  "不落盘、不写日志": "Not persisted, not logged",
  "选中文本只有在点「查意思 / 联网查」时才离开本机；卡片与来源按会话保存在本机库里。":
    "Selected text leaves the device only when you click Explain / Web search; cards and sources stay local.",
  已选中: "Selected",
  查意思: "Explain",
  "查询中…": "Looking up…",
  联网查: "Web search",
  "检索中…": "Searching…",
  取消选中: "Clear selection",
  "生成中…": "Generating…",
  卡片详情: "Card detail",
  收起: "Collapse",
  注意这些: "Watch out for",
  可以直接这么说: "You can say",
  删除: "Delete",
  页面切换: "Switch page",
  采集与隐私状态: "Capture & privacy status",
  工作区: "Workspace",
  "实时转写全文": "Full transcript",
  关键词卡片: "Keyword cards",
  "点「开始实时转写」，识别到的句子会逐条进入下方转写区。":
    "Click Start live transcript; recognized sentences appear below.",
  "质量：样本不足（无自动卡）": "Quality: not enough samples (no auto cards)",
  "暂无卡片。在转写区选中文字 → 查意思 → 生成卡片；也可以粘贴会议文本出卡。":
    "No cards yet. Select text → Explain → Create card, or paste meeting text.",
  会议检测: "Meeting detection",
  字幕文本通道: "Subtitle text channel",
  系统音频通道: "System audio channel",
  "本地 ASR": "Local ASR",
  未启用: "disabled",
  就绪: "ready",
  未开始: "not started",
  未启动或不可用: "not started or unavailable",
  运行就绪: "ready",
  "未接入 · 仅手动触发": "not connected · manual only",
  "未接入 · 发原文": "not connected · raw text",
  未接入: "not connected",
  访问密钥: "Access key",
  粘贴访问密钥: "Paste access key",
  测试并保存: "Test & save",
  文字显示方式: "Text display mode",
  "检索 Key": "Search Key",
  检索服务: "Search service",
  博查: "Bocha",
  "博查 Key": "Bocha Key",
  "博查 Bocha 已就绪 · 本小时 0/20 次": "Bocha ready · 0/20 this hour",
  "已保存，留空不修改": "Saved; leave blank to keep",
  "开启后，转写区与字幕会在原文下显示译文；翻译复用已配置的模型，不会另发整场转写。":
    "When enabled, transcript and subtitles show translations; translation reuses the configured model and never sends the whole transcript.",

  "未接入（仅手动触发）": "not connected (manual only)",
  "未接入（发原文）": "not connected (raw text)",
  系统凭据库: "OS credential store",
};

/** 带数字/变量的动态文案，用正则兜底翻译。 */
const EN_PATTERNS: readonly { re: RegExp; to: (m: RegExpMatchArray) => string }[] = [
  { re: /^已选中：(.+)$/s, to: (m) => `Selected: ${m[1] ?? ""}` },
  {
    re: /^当前：提醒看最近 (\d+) 句，回应参考最近 (\d+) 句。.*$/s,
    to: (m) =>
      `Current: tips use latest ${m[1] ?? ""} lines, replies reference latest ${m[2] ?? ""} lines.`,
  },
  { re: /^(.+) 已保存，留空不修改$/s, to: (m) => `${m[1] ?? ""} saved; leave blank to keep` },
  {
    re: /^质量：样本不足（自动 (\d+) 张，待反馈）$/,
    to: (m) => `Quality: not enough samples (${m[1] ?? ""} auto cards, awaiting feedback)`,
  },
  {
    re: /^质量：误触发 (\d+)% · 反馈 (\d+) · p95 (.+)$/,
    to: (m) =>
      `Quality: false trigger ${m[1] ?? ""}% · feedback ${m[2] ?? ""} · p95 ${m[3] ?? ""}`,
  },
  {
    re: /^(.+?)[:：](.+?)（(.+)）$/s,
    to: (m) => {
      const label = EN[m[1] ?? ""] ?? m[1] ?? "";
      const state = EN[m[2] ?? ""] ?? m[2] ?? "";
      const detail = EN[m[3] ?? ""] ?? m[3] ?? "";
      return `${label}: ${state} (${detail})`;
    },
  },
];

function translateString(text: string): string | null {
  if (current.uiLang !== "en") {
    return null;
  }
  const exact = EN[text];
  if (exact !== undefined) {
    return exact;
  }
  for (const pattern of EN_PATTERNS) {
    const match = text.match(pattern.re);
    if (match !== null) {
      return pattern.to(match);
    }
  }
  return null;
}

/** 取当前界面语言下的文案；未收录的返回原文。 */
export function t(text: string): string {
  return translateString(text) ?? text;
}

/**
 * DOM 兜底翻译：把还没用 `t()` 包裹的旧文案（设置页长文、动态标签）也按词表替换。
 * React 重渲染会写回中文，MutationObserver 再覆盖一次；切换回中文时用原始值还原。
 */
const textOriginals = new WeakMap<Text, string>();
const attrOriginals = new WeakMap<Element, Map<string, string>>();
let observer: MutationObserver | null = null;
let applyTimer: number | null = null;

const ATTRS = ["placeholder", "title", "aria-label"] as const;

function localizeText(node: Text): void {
  const value = node.nodeValue;
  if (value === null) {
    return;
  }
  const key = value.trim();
  if (key === "") {
    return;
  }
  const translated = translateString(key);
  if (translated === null) {
    if (current.uiLang !== "en") {
      const original = textOriginals.get(node);
      if (original !== undefined && node.nodeValue !== original) {
        node.nodeValue = original;
      }
    }
    return;
  }
  textOriginals.set(node, value);
  const start = value.indexOf(key);
  const next = value.slice(0, start) + translated + value.slice(start + key.length);
  if (node.nodeValue !== next) {
    node.nodeValue = next;
  }
}

function localizeElement(element: Element): void {
  for (const attr of ATTRS) {
    const value = element.getAttribute(attr);
    if (value === null) {
      continue;
    }
    const key = value.trim();
    const translated = translateString(key);
    if (translated !== null) {
      let stored = attrOriginals.get(element);
      if (stored === undefined) {
        stored = new Map();
        attrOriginals.set(element, stored);
      }
      if (!stored.has(attr)) {
        stored.set(attr, value);
      }
      if (element.getAttribute(attr) !== translated) {
        element.setAttribute(attr, translated);
      }
    } else if (current.uiLang !== "en") {
      const stored = attrOriginals.get(element);
      const original = stored?.get(attr);
      if (original !== undefined && element.getAttribute(attr) !== original) {
        element.setAttribute(attr, original);
      }
    }
  }
}

function applyAllTranslations(): void {

  localizeElement(document.documentElement);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node !== null) {
    localizeText(node as Text);
    node = walker.nextNode();
  }
  const elements = document.body.querySelectorAll("*");
  for (const element of elements) {
    localizeElement(element);
  }
}

function scheduleApply(): void {
  if (applyTimer !== null) {
    window.clearTimeout(applyTimer);
  }
  applyTimer = window.setTimeout(() => {
    applyTimer = null;
    applyAllTranslations();
  }, 40);
}

/** 在应用入口安装一次；语言切换时也复用这份逻辑。 */
export function installAutoTranslate(): void {
  if (observer !== null || typeof document === "undefined") {
    return;
  }
  observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData" || record.addedNodes.length > 0) {
        scheduleApply();
        return;
      }
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  applyAllTranslations();
}

function applyTranslations(): void {
  if (typeof document !== "undefined") {
    scheduleApply();
  }
}