import { useEffect, useRef, useState, type JSX } from "react";

import { invokeCommand } from "../bridge/tauri";
import type { SubtitlePrefsDto, TranscriptLineDto } from "../bridge/types";
import { t, useLangPrefs } from "../i18n";
import { useLiveTranslation } from "../state/useTranslation";

const DEFAULT_PREFS: SubtitlePrefsDto = {
  fontSize: 32,
  backgroundOpacity: 0.25,
  alwaysOnTop: true,
  width: 960,
  height: 150,
  x: null,
  y: null,
};

/** 字幕最多保留的字符数：只留最新一截，避免长句铺满屏幕。 */
const MAX_SUBTITLE_CHARS = 60;

/**
 * 透明字幕窗口内容：与主窗口同一份前端包，靠 `window.__MEETING_SUBTITLE__` 切进来。
 *
 * 字幕与工作框是两个独立出口：工作框关掉后字幕继续显示，字幕里也能重新打开工作框、
 * 直接开始/停止转写，不必依赖主窗口一直开着。
 *
 * 速度上不读"稳定句"历史，而是高频读 `asr_status` 的实时识别文本，只显示最新一句尾部。
 */
export function SubtitleOverlay(): JSX.Element {
  useLangPrefs();
  const [prefs, setPrefs] = useState<SubtitlePrefsDto>(DEFAULT_PREFS);
  const [lines, setLines] = useState<TranscriptLineDto[]>([]);
  const [asrRunning, setAsrRunning] = useState(false);
  const [asrText, setAsrText] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadPrefs(): Promise<void> {
      try {
        const next = await invokeCommand<SubtitlePrefsDto>("subtitle_prefs");
        if (!cancelled) {
          setPrefs(next);
        }
      } catch {
        // 读不到就用默认值，字照样能显示
      }
    }
    void loadPrefs();
    return () => {
      cancelled = true;
    };
  }, []);

  // 实时文本为主：250ms 拉一次，尽量贴近说话的节奏。
  useEffect(() => {
    let cancelled = false;
    async function pollAsr(): Promise<void> {
      try {
        const [running, text] = await invokeCommand<[boolean, string, string, string, boolean]>(
          "asr_status",
        );
        if (!cancelled) {
          setAsrRunning(running);
          setAsrText(text);
        }
      } catch {
        // 保留上一次内容
      }
    }
    void pollAsr();
    const id = window.setInterval(() => {
      void pollAsr();
    }, 250);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  // 没有实时文本时（比如刚启动/已停止），用转写稳定句兜底。
  useEffect(() => {
    let cancelled = false;
    async function pollLines(): Promise<void> {
      try {
        const next = await invokeCommand<TranscriptLineDto[]>("transcript_snapshot");
        if (!cancelled) {
          setLines(next);
        }
      } catch {
        // 保留上一句
      }
    }
    void pollLines();
    const id = window.setInterval(() => {
      void pollLines();
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  // 设置改动立即生效，落盘做 250ms 防抖，拖动滑块时不会连写文件。
  function updatePrefs(patch: Partial<SubtitlePrefsDto>): void {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
    }
    saveTimer.current = window.setTimeout(() => {
      void (async () => {
        try {
          const saved = await invokeCommand<SubtitlePrefsDto>("subtitle_prefs_save", {
            input: next,
          });
          setPrefs(saved);
          setNotice("");
        } catch {
          setNotice("设置没存下来");
        }
      })();
    }, 250);
  }

  function togglePin(): void {
    updatePrefs({ alwaysOnTop: !prefs.alwaysOnTop });
  }

  async function toggleAsr(): Promise<void> {
    try {
      await invokeCommand(asrRunning ? "stop_asr" : "start_asr");
      setAsrRunning(!asrRunning);
      setNotice("");
    } catch {
      setNotice("转写开关失败");
    }
  }

  async function openMainWindow(): Promise<void> {
    try {
      await invokeCommand("main_window_show");
    } catch {
      setNotice("工作框打不开");
    }
  }

  async function closeWindow(): Promise<void> {
    try {
      await invokeCommand("subtitle_close");
    } catch {
      // 窗口已经不在了也无所谓
    }
  }

  function startDrag(event: React.MouseEvent): void {
    if (event.button !== 0) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest(".subtitle-tools, .subtitle-settings") !== null) {
      return;
    }
    void invokeCommand("subtitle_start_drag").catch(() => {});
  }

  const lastLine = lines
    .map((line) => line.text.trim())
    .filter((text) => text !== "")
    .slice(-1)[0];
  const liveText = asrText.trim() !== "" ? asrText.trim() : (lastLine ?? "");
  const shownText =
    liveText.length > MAX_SUBTITLE_CHARS
      ? `…${liveText.slice(-MAX_SUBTITLE_CHARS)}`
      : liveText;
  const translated = useLiveTranslation(liveText);
  const shownTranslation =
    translated.length > MAX_SUBTITLE_CHARS
      ? `…${translated.slice(-MAX_SUBTITLE_CHARS)}`
      : translated;

  return (
    <div
      className="subtitle-shell"
      style={{
        backgroundColor: `rgba(8, 10, 14, ${String(prefs.backgroundOpacity)})`,
        fontSize: `${String(prefs.fontSize)}px`,
      }}
      onMouseDown={startDrag}
    >
      <div className="subtitle-text">
        {shownText === "" ? (
          <span className="subtitle-idle">{t("等待转写…")}</span>
        ) : (
          <p className="subtitle-line">{shownText}</p>
        )}
        {shownTranslation === "" ? null : (
          <p className="subtitle-translation">{shownTranslation}</p>
        )}
      </div>

      <div className="subtitle-tools">
        <button
          type="button"
          title={asrRunning ? t("停止转写") : t("开始转写")}
          aria-label={asrRunning ? t("停止转写") : t("开始转写")}
          aria-pressed={asrRunning}
          onClick={() => {
            void toggleAsr();
          }}
        >
          {asrRunning ? "⏸" : "▶"}
        </button>
        <button
          type="button"
          title={t("字幕设置")}
          aria-label={t("字幕设置")}
          onClick={() => {
            setSettingsOpen((open) => !open);
          }}
        >
          ⚙
        </button>
        <button
          type="button"
          title={prefs.alwaysOnTop ? t("取消总在最前") : t("总在最前")}
          aria-pressed={prefs.alwaysOnTop}
          onClick={() => {
            togglePin();
          }}
        >
          {prefs.alwaysOnTop ? "📌" : "📍"}
        </button>
        <button
          type="button"
          title={t("关闭字幕")}
          aria-label={t("关闭字幕")}
          onClick={() => {
            void closeWindow();
          }}
        >
          ✕
        </button>
      </div>

      {settingsOpen ? (
        <div
          className="subtitle-settings"
          onMouseDown={(event) => {
            event.stopPropagation();
          }}
        >
          <label>
            <span>{t("字号")}</span>
            <input
              type="range"
              min={14}
              max={96}
              step={1}
              value={prefs.fontSize}
              onChange={(event) => {
                updatePrefs({ fontSize: Number(event.target.value) });
              }}
            />
            <span className="subtitle-value">{String(Math.round(prefs.fontSize))}</span>
          </label>
          <label>
            <span>{t("背景")}</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(prefs.backgroundOpacity * 100)}
              onChange={(event) => {
                updatePrefs({ backgroundOpacity: Number(event.target.value) / 100 });
              }}
            />
            <span className="subtitle-value">
              {String(Math.round(prefs.backgroundOpacity * 100))}%
            </span>
          </label>
          <label className="subtitle-check">
            <input
              type="checkbox"
              checked={prefs.alwaysOnTop}
              onChange={(event) => {
                updatePrefs({ alwaysOnTop: event.target.checked });
              }}
            />
            <span>{t("总在其他窗口上面")}</span>
          </label>
          <div className="subtitle-actions">
            <button type="button" onClick={() => void toggleAsr()}>
              {asrRunning ? t("停止转写") : t("开始转写")}
            </button>
            <button type="button" onClick={() => void openMainWindow()}>
              {t("打开工作框")}
            </button>
          </div>
          <p className="subtitle-hint">{t("拖动任意空白处可移动字幕")}</p>
          {notice === "" ? null : <p className="subtitle-hint">{notice}</p>}
        </div>
      ) : null}
    </div>
  );
}