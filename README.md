# 会议副驾（Meeting Copilot）

**开会时听不懂的术语，选中就能查。不选它，它一句都不打扰。**

Windows 10/11 · 实时转写在你自己的电脑上跑 · 只有你点的那一下才联网

支持实时转写、**透明悬浮字幕**、**中/英界面切换**与**8 语种实时翻译**。

<p>
  <a href="https://github.com/AiLunSin/meeting-glossary/actions/workflows/ci.yml"><img src="https://github.com/AiLunSin/meeting-glossary/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License">
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6" alt="Platform">
  <img src="https://img.shields.io/badge/rust-1.89%2B-000000" alt="Rust">
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB" alt="Tauri">
  <img src="https://img.shields.io/badge/React-19-61DAFB" alt="React">
  <a href="https://github.com/AiLunSin/meeting-glossary/releases/latest"><img src="https://img.shields.io/github/v/release/AiLunSin/meeting-glossary?label=release" alt="Release"></a>
  <a href="https://github.com/AiLunSin/meeting-glossary/issues"><img src="https://img.shields.io/badge/issues-welcome-7057ff" alt="Issues"></a>
</p>

<p>
  <a href="https://github.com/AiLunSin/meeting-glossary/releases/latest">
    <img src="https://img.shields.io/badge/Download-Windows%20x64%20installer-2ea44f?style=for-the-badge" alt="下载 Windows 安装包">
  </a>
</p>

## 三步装好（不用配环境）

不用装 Python、Node、Rust，也不用注册账号：

1. 打开 [最新 Release](https://github.com/AiLunSin/meeting-glossary/releases/latest)，下载 `MeetingCopilot-*-full-x64-setup.exe`（约 60 MB，装完就能转写）。
2. 双击安装。安装包没有代码签名，Windows 会拦一次：点 **更多信息 → 仍要运行**。
3. 打开「会议副驾」，进会议，点 **开始实时转写**。

到这一步已经能用了：转写在本机跑，不填任何 Key 也不影响。想用 AI 释义、联网查、AI 提醒，再按 [DOWNLOAD.md 第 5 节](DOWNLOAD.md#5-首次配置) 填 Key。

> 不想手动下载：把仓库拉到本地后执行 `scripts\install-meeting-copilot.ps1`，脚本会自动下载、核对 SHA256、静默安装；双击 `scripts\install-meeting-copilot.cmd` 效果一样。细节见「安装」。

![在转写里选中一句话，查意思，再生成卡片](docs/assets/demo.gif)

> Real-time meeting glossary for Windows. Select a phrase in the live transcript and get an explanation; local-first, nothing leaves the machine unless you click. Rust + Tauri 2.
>
> 仓库名 `meeting-glossary` 沿用了早期代号；产品名叫会议副驾（Meeting Copilot）。

## 为什么做这个

开会最难受的不是听不懂，是听不懂还得装作听懂了。轮到自己说话只能含糊带过，散会再去搜，搜出来的东西又跟会上那句话对不上。

现有的会议 AI 大多做会后总结，或者要你把内容贴进一个聊天框。这个工具换个位置：它就在屏幕边上，一边听一边记，需要的时候再解释，不需要的时候保持安静。

## 和现成方案有什么不同

| | 会议副驾 | 会后总结类工具 | 通用对话模型 |
|---|---|---|---|
| 用的时候 | 会中，你卡住的那几十秒 | 会后 | 会后 |
| 触发方式 | 你选中哪句就解释哪句 | 全量自动总结 | 手动粘贴 |
| 默认外发 | 只在本机转写，点一下才发最小片段 | 音频与文本上传云端 | 内容上传 |
| 交付形态 | 装完即用的 Windows 程序 | 网页或客户端，通常要账号 | 网页 |

它不替代这些工具：会后要纪要、待办、分享，那些产品更合适。这里只解决会中那几十秒。

## 它是怎么工作的

![从采集到卡片的四段](docs/assets/flow.png)

采集有三条路：系统音频环回接本地 vosk 识别、会议窗口里的字幕元素、手动粘贴一段文本。三种都接了，但主流会议客户端的窗口里读不到字幕文本，实际跑起来靠的是第一条和第三条。

转写默认只进转写区，不出卡。一场会能冒出几百个术语，全弹出来等于没有。想让它自己出卡得在设置里显式打开，打开后还有两道限流：同一个词 90 秒内不重复，每分钟最多 8 张。投屏和紧急遮蔽状态下直接拒卡，不给开关留余地。

解释先问本机。这段话在会上出现过几次、相关的是哪几句，这些不需要联网。配了模型 Key 才会把选中的内容连同前后各一句发出去，20 秒超时，失败就退回本机解释，并且如实标明这次结论是从哪来的，不冒充模型答的。

## 功能

| 功能 | 说明 |
|---|---|
| 实时转写 | 系统音频环回 → 16 kHz 单声道 → vosk 流式识别；半句先显示，稳定后才进全文 |
| 透明悬浮字幕 | 转写旁「字幕」按钮开关独立悬浮窗：无边框透明、可置顶/拖动/调字号与背景；与工作框可独立开关，关掉工作框字幕仍继续 |
| 界面多语言 | 中/英界面一键切换，选择会保存，下次打开沿用 |
| 实时翻译 | 复用已配置的模型，支持中、英、日、韩、法、德、西、俄 8 种语言双向翻译；工作框与字幕在原文下显示译文 |
| 选中查义 | 选中不超过 200 字，点「查意思」；选的是整段话就自动切成概括模式 |
| 联网查证 | 博查、Tavily 两家预设，只发选中的 80 字以内，默认每小时 20 次 |
| 关键词卡片 | 关键词、类型、一句话结论、引用条数与置信度；点开只在本地展开 |
| 断网补齐 | 断网时卡片照出，网络恢复后 30 秒内把引用来源补上；重启后也能补 |
| 卡片留存 | 最近 200 张卡片存进本机加密库，重启还在，清空才消失 |
| AI 提醒 / 怎么回 | 看最近 12 句，给两条要留意的提醒和一两句能直接说出口的话 |
| 手动出卡 | 粘贴一段会议文本，走同一条链路 |
| DSH 插件 | 装进 DeepSeek Harness：六个工具读同一份转写与卡片库，左栏开关与齿轮设置；应用没跑时直接报「没有在运行」 |
| 隐私控制 | 投屏拒卡、紧急遮蔽、凭据进系统凭据管理器、业务载荷字段级加密 |

## 界面

![工作页](docs/assets/work-page.png)

工作页只放开会时要按的东西：开始转写、选中之后的几个按钮、卡片区、粘贴入口。状态灯默认只亮颜色，鼠标移上去才出名字和细节，省得满屏都是字；嫌看着不直观，可以在设置里改成常显（截图里是常显）。

模型、检索、限额、显示方式这些配置全在设置页。开会的时候不该有人在设置里翻菜单。

## 安装

Windows 10/11，WebView2 一般系统自带。安装包在 [Releases](https://github.com/AiLunSin/meeting-glossary/releases)，按要不要实时转写挑：

| 安装包 | 下载体积 | 装完占用 | 能直接转写 | 还要自己装 |
|---|---|---|---|---|
| `MeetingCopilot-vX.Y.Z-full-x64-setup.exe` | 约 60 MB | 约 145 MB | 能 | 无 |
| `MeetingCopilot-vX.Y.Z-lite-x64-setup.exe` | 约 4.9 MB | 约 12 MB | 不能 | Python 3、`pip install vosk`、识别模型 |

完整版的 145 MB 里，程序约 11 MB、内嵌 Python 约 69 MB、识别模型约 65 MB。安装包对这两块做了压缩，所以下载 60 MB、装完 145 MB；换来的是装完直接能听，不用再下一次。

两个版本界面和功能完全一样，差别只在转写的依赖：完整版把 vosk 模型和一份内嵌 Python 打进包，装完就能听；精简版只带程序本体，模型和解释器自己准备。只想开会时选词查意思、或者用粘贴生成卡片，精简版就够。

安装包没有代码签名，首次运行 Windows 会拦一下，点「更多信息 → 仍要运行」。完整性可以用 Release 里的 `SHA256SUMS.txt` 核对。

不想手动下载再点安装程序的话，用仓库里的脚本，它会下载、比对 SHA256、静默安装。脚本不在 PATH 里，先切到仓库根目录：

```powershell
cd <你 clone 或解压出来的仓库目录>
powershell -ExecutionPolicy Bypass -File scripts\install-meeting-copilot.ps1             # 默认装完整版
powershell -ExecutionPolicy Bypass -File scripts\install-meeting-copilot.ps1 -Variant lite
powershell -ExecutionPolicy Bypass -File scripts\install-meeting-copilot.ps1 -DryRun     # 只下载校验，不装
```

也可以直接在资源管理器里双击 `scripts\install-meeting-copilot.cmd`。要换目录加 `-InstallDir 'D:\Apps\MeetingCopilot'`；已经有安装包时用 `-SetupPath <路径>` 跳过下载。校验对不上会直接停，不会装。

退出码 2 有两种来源，脚本都会处理：一是安装包放在 `.tmp` 这类带「低完整性」标签的目录里——这种标签会让安装器降权运行、写不进安装目录，脚本会自动复制到普通目录再装；二是机器上已装旧版时静默卸载不顺，脚本会先卸旧版再装，仍不行就弹图形向导让你点「安装」。设置和卡片库在 `%APPDATA%\com.meetingcopilot.desktop`，卸载重装不影响。

`v0.1.6` 起安装包里带 `scripts\minutes-to-docx.py`（把纪要 Markdown 转成 Word，只用标准库，用安装目录自带的解释器就能跑），落在 `<安装目录>\scripts\`。`v0.1.7` 给它加了输入检查：文件不存在、把目录当文件传、输出目录不存在、不是 UTF-8，都会直接说清楚，不再抛 Python 堆栈。用法见 [docs/meeting-minutes.md](docs/meeting-minutes.md)。

从源码构建（改代码时用）：

```bash
cargo build --workspace

cd app
npm ci
npm run build

cd ..
cargo build -p meeting-copilot-desktop --features llm-https
```

`llm-https` 不是默认特性。不带它也能转写和出卡，但「查意思」只会给本机上下文，联网查和 AI 提醒会直接报「未启用传输」，不静默失败。

识别模型不入库，放在 `app/src-tauri/asr/`；完整的准备工作（五样基础工具、模型下载地址、首次配置）见 [DOWNLOAD.md](DOWNLOAD.md)。

## DSH 插件

`plugins/meeting-copilot-dsh/` 能装进 [DeepSeek Harness](https://github.com/deepseek-ai/dsh)。转写、卡片库、凭据、限额还是桌面应用那一份，插件不另写一份会议内容，只把 DSH 的工具调用转成对应用的本机请求：

| 工具 | 作用 |
|---|---|
| `meeting_lookup` | 解释选中的词或短语；没配模型 Key 时只用本机上下文，结果里写明来源 |
| `meeting_cards` | 列出最近卡片，或按 id 打开详情 |
| `meeting_save_card` | 把一条解释存成卡片，进本机加密库 |
| `meeting_transcript` | 读取实时转写，或开始 / 停止转写、查看状态 |
| `meeting_web_search` | 用应用里配的博查 / Tavily 检索，受应用的小时限额管着 |
| `meeting_assist` | 看最近转写，给提醒和能直接说出口的话；要配模型 Key |

应用没在跑的时候，工具会直接报「会议副驾没有在运行」。左侧栏底部、Settings 上方有个开关，关掉后六个工具一起从会话里消失，状态重启后保持；开关右侧的齿轮可调模型和检索 Key，跟桌面设置共用同一份配置，Key 只写不读。工具结果会进入 DSH 会话，发送给 DSH 配置的模型并写入会话记录。

桥只开在 `127.0.0.1` 的临时端口上，令牌每次启动重新生成、写进应用配置目录，正常退出时删除。带 `Origin` 的请求一律拒绝，请求体最多 64 KiB。插件自己只连本机回环；但工具结果会进入 DSH 会话，发送给 DSH 配置的模型并写入会话记录，这部分不受会议副驾的模型/检索 Key 控制。端点清单、内容去向和验证记录见 [docs/dsh-plugin.md](docs/dsh-plugin.md)。

**安装**：Release 里的 `meeting-copilot-dsh-0.3.1.zip` 解压后就是插件目录，在 DSH 的 Plugins 里选 Add plugin 指向它；也可以直接用仓库里的 `plugins/meeting-copilot-dsh/`。桌面端要 `v0.1.4` 或更新：`v0.1.3` 及更早的安装包没有插件桥，装了也连不上。

机器上没有图形界面时，可以让应用只跑运行态和插件桥：

```powershell
$env:MEETING_COPILOT_HEADLESS = '1'
cargo run -p meeting-copilot-desktop --features llm-https
```

## 隐私

这东西一直在听会议，所以边界写死一点：

- 凭据只写入 Windows 凭据管理器，模型、博查、Tavily 三个目标分开存，配置文件里只有服务名和限额
- 日志只允许白名单字段，原文、完整地址、查询内容都不落盘；识别文本只写计数，不写内容
- 数据库打开需要密钥引用和实际派生密钥，业务表按字段做 AES-256-GCM；需要连 FTS 索引一起加密时切到 `sqlcipher`
- 桌面应用自身的出网只有三处，全部由点击触发：查意思（≤200 字 + 前后各一句）、联网查（≤80 字）、AI 提醒（最近 12 句，≤900 字）。断网时点击照样出卡，联网后补发的是同一条检索请求。另装 DSH 插件后，工具结果会进入 DSH 会话，由 DSH 的模型配置决定是否外发并写入会话记录；见 [docs/dsh-plugin.md](docs/dsh-plugin.md)
- 审计只追加，在线保留 180 天，归档保留 5 年

## 已知限制

- 只支持 Windows。macOS 没有做，也没有设备验证。
- 字幕通道基本用不上：腾讯会议、飞书的窗口里读不到字幕文本，实际靠系统音频识别；OCR 兜底默认关闭，也没在真实字幕上验证过。
- 投屏检测和紧急遮蔽目前只能通过开发期环境变量注入触发，Windows 上没有自动侦测。
- 大规模的会中表现还没统计过：真机性能、误触发率、二十场以上的稳定性都还缺数据；联网查的召回质量取决于你配的那家检索服务。
- 只做会中，不做会后纪要导出。转写全文留在内存里，退出即清空（卡片单独留存，见「功能」）。
- 安装包没有代码签名，首次运行会被 SmartScreen 拦；自签证书解决不了，要 OV/EV 证书或 Azure Trusted Signing。

<details>
<summary><strong>技术栈、开发与发版（改代码才需要）</strong></summary>

## 技术栈

Rust + Tauri 2 桌面壳，React 19 + TypeScript + Vite 前端，SQLite 存储，31 个 IPC 命令。

分层是单向的：`domain` 放模型和端口，`application` 做采集、理解、门控编排，`infrastructure` 管存储、加密、审计和传输，`platform-win` 接 WASAPI、UIA、OCR，`ui-bridge` 出 IPC 的 DTO。依赖方向由 `scripts/check-layering.sh` 守着，越界会失败。

## 开发

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all -- --check

(cd app && npm run lint && npm run typecheck && npm run build)

bash scripts/check-layering.sh
bash scripts/scan-secrets.sh
```

CI 分六组：web、rust（Windows 加两个 Darwin 交叉编译）、用例名差集、特性覆盖、合规（许可证 / SBOM / 密钥扫描 / 分层）、sqlcipher。

发版：把版本号同步到三处——`Cargo.toml` 的 `[workspace.package] version`、`app/src-tauri/tauri.conf.json`、`app/package.json`——再跑一次 `cargo metadata` 更新 `Cargo.lock`；各 `crates/*/Cargo.toml` 里的内部依赖也带着版本号，漏改会直接解析失败。然后 `git tag vX.Y.Z && git push origin vX.Y.Z`。工作流会用 tag 名覆盖安装包版本，所以包名和 exe 的文件属性（详细信息里的产品版本）都是 tag 那个号。`release` 工作流在 Windows 机器上编译精简版与完整版两个安装包、生成 SHA256 清单，并建一个**草稿** Release，看过安装包再手动发布。模型在构建时从 vosk 官方直链下载；仓库如果配了 secret `ASR_MODEL_URL`，会优先用它（换镜像或内网源时用）。

README 里的动图和截图不是手工截的：`bash scripts/readme-capture/render-demo-gif.sh` 会用真实前端加一份假 IPC 重新渲染，改界面之后重跑即可。

改动前请确认能力状态与 `docs/progress/` 里的记录一致。没做完的写没做完，别在文档里提前宣布。

</details>

## 文档

完整索引见 [docs/README.md](docs/README.md)，常用的几个：

| 文档 | 内容 |
|---|---|
| [DOWNLOAD.md](DOWNLOAD.md) | 下载、编译、首次配置；[常见问题](DOWNLOAD.md#7-常见问题)也在这里 |
| [docs/ABOUT.md](docs/ABOUT.md) | 项目简介与能力边界 |
| [docs/dsh-plugin.md](docs/dsh-plugin.md) | DSH 本地插件桥：端点、安全边界与验证记录 |
| [docs/meeting-minutes.md](docs/meeting-minutes.md) | 用 DSH 把会议转写整理成纪要：口令、骨架、能力边界 |
| [docs/sdd/](docs/sdd/) | 需求规格、技术方案、任务清单 |
| [docs/progress/](docs/progress/) | 现役台账：`b4-status.md`（事实源）与 `open-items.md`（未完成事项） |
| [docs/progress/archive/](docs/progress/archive/) | 已完结批次的台账，只存档不再更新 |
| [docs/compliance/](docs/compliance/) | 许可证复核与归档保留期意见 |

## 许可证

MIT，见 [LICENSE](LICENSE)。

除非另有说明，提交进本项目的贡献按上述双许可授权。
