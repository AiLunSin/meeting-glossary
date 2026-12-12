import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installAutoTranslate, loadLangPrefs } from "./i18n";
import { SubtitleOverlay } from "./pages/SubtitleOverlay";
import "./styles.css";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("root container missing");
}

// 字幕窗口与主窗口共用同一份前端包，由 Rust 在创建窗口时注入的标记切分支。
const isSubtitle = window.__MEETING_SUBTITLE__ === true;
document.documentElement.classList.toggle("subtitle-mode", isSubtitle);

// 先读一次语言偏好，首屏就按用户上次选择渲染。
void loadLangPrefs();
installAutoTranslate();

createRoot(container).render(
  <StrictMode>
    {isSubtitle ? <SubtitleOverlay /> : <App />}
  </StrictMode>,
);