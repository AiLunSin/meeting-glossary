/// <reference types="vite/client" />
interface Window {
  /** 由 Rust 创建字幕窗口时注入：true 表示当前 webview 是字幕窗口。 */
  __MEETING_SUBTITLE__?: boolean;
}