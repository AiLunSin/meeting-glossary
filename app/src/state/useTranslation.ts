import { useEffect, useRef, useState } from "react";

import { invokeCommand } from "../bridge/tauri";
import type { TranscriptLineDto } from "../bridge/types";
import { useLangPrefs } from "../i18n";

/** 翻译缓存：同一句翻一次就够，字幕/工作框共用。 */
const cache = new Map<string, string>();

function cacheKey(text: string, target: string): string {
  return `${target}|${text}`;
}

/** 工作框逐条译文：只翻最近 20 句，避免一次性发起太多请求。 */
export function useLineTranslations(
  lines: readonly TranscriptLineDto[],
): ReadonlyMap<number, string> {
  const prefs = useLangPrefs();
  const [translations, setTranslations] = useState<ReadonlyMap<number, string>>(new Map());
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!prefs.translateEnabled || prefs.sourceLang === prefs.targetLang) {
      return;
    }
    const pending = lines
      .slice(-20)
      .filter((line) => line.text.trim() !== "" && !translations.has(line.index));
    if (pending.length === 0) {
      return;
    }
    let cancelled = false;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
    }
    timer.current = window.setTimeout(() => {
      void (async () => {
        for (const line of pending) {
          if (cancelled) {
            return;
          }
          const key = cacheKey(line.text, prefs.targetLang);
          let translated = cache.get(key);
          if (translated === undefined) {
            try {
              translated = await invokeCommand<string>("translate_text", {
                text: line.text,
                sourceLang: prefs.sourceLang,
                targetLang: prefs.targetLang,
              });
              cache.set(key, translated);
            } catch {
              continue;
            }
          }

          const value = translated;
          setTranslations((prev) => new Map(prev).set(line.index, value));
        }
      })();
    }, 500);
    return () => {
      cancelled = true;
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
      }
    };
  }, [lines, prefs.translateEnabled, prefs.sourceLang, prefs.targetLang, translations]);

  return translations;
}

/** 字幕实时译文：文本稳定 600ms 后再翻，避免每个字都请求一次。 */
export function useLiveTranslation(text: string): string {
  const prefs = useLangPrefs();
  const [translated, setTranslated] = useState("");

  useEffect(() => {
    if (!prefs.translateEnabled || prefs.sourceLang === prefs.targetLang || text.trim() === "") {
      setTranslated("");
      return;
    }
    let cancelled = false;
    const key = cacheKey(text, prefs.targetLang);
    const cached = cache.get(key);
    if (cached !== undefined) {
      setTranslated(cached);
      return;
    }
    const id = window.setTimeout(() => {
      void (async () => {
        try {
          const result = await invokeCommand<string>("translate_text", {
            text,
            sourceLang: prefs.sourceLang,
            targetLang: prefs.targetLang,
          });
          cache.set(key, result);
          if (!cancelled) {
            setTranslated(result);
          }
        } catch {
          if (!cancelled) {
            setTranslated("");
          }
        }
      })();
    }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [text, prefs.translateEnabled, prefs.sourceLang, prefs.targetLang]);

  return translated;
}