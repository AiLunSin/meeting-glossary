# 会议副驾 × DeepSeek Harness 本地插件桥

## 它是什么

桌面应用里已经有会中那几件事：选中查义、卡片、转写、联网检索、AI 提醒。DSH 插件不重写它们，只把 DSH 的工具调用翻成一个本机 HTTP 请求，交给应用去做。

所以转写、卡片库、凭据、限额仍然只有一份，插件自身不另写文件。

但工具结果会作为 DSH 会话消息进入模型上下文：发送给 DSH 配置的模型，并写入 DSH 的会话记录。这部分外发与落盘由 DSH 决定，不受会议副驾的模型/检索 Key 控制；即使会议副驾没配 Key，`meeting_cards`、`meeting_transcript` 读出的内容也会走这条路径。桌面应用自身的出网仍只有查义、检索、提醒三处，按应用配置走。

## 内容去向

- 插件自身只读描述符、只连 `127.0.0.1`，不另写会议内容。
- 工具返回值会成为 DSH 会话的一部分：发送给 DSH 当前模型，并写入 `~/.dsh/sessions/` 的会话记录。即使会议副驾没配模型 Key，`meeting_cards`、`meeting_transcript` 读出的内容仍会走这条路径。
- 不想让模型看到时，用左栏开关把六个工具关掉；关闭后工具不注册，模型无法调用。
- 设置弹窗里的模型/检索 Key 只经宿主路由写进会议副驾的凭据存储，不进入 DSH 会话、不写入会话记录；GET 只返回 `hasKey` 和脱敏提示。
- `meeting_transcript` 的 `start` 会让会议副驾开始采集系统音频；`meeting_save_card` 会写本机卡片库，满 200 张时逐出最旧的一张。

## 结构

```
app/src-tauri/src/plugin_bridge/
  mod.rs    启停、描述符、真实能力（直接调 ipc 层的 *_impl）
  http.rs   回环 HTTP 解析、鉴权、路由（API 可替换，便于单测）
plugins/meeting-copilot-dsh/
  index.js   宿主侧：六个工具、开关状态、/meeting-copilot/tools 路由
  client.js  浏览器侧：左侧栏底部开关与齿轮设置弹窗
  test/smoke.mjs  假桥冒烟（不随插件发布）
```

插件不额外安装 DSH 宿主包，也不带 Rust 二进制；浏览器半侧通过宿主提供的 sidebar slot 注入。Rust 侧只多了 `plugin_bridge` 一个模块。

## 分发

插件单独出包，不跟桌面安装包走同一条流水线。Release [`dsh-plugin-v0.3.0`](https://github.com/AiLunSin/meeting-glossary/releases/tag/dsh-plugin-v0.3.0) 里的 `meeting-copilot-dsh-0.3.0.zip` 解压即插件目录（顶层 `meeting-copilot-dsh/`），按 `package.json` 的 `files` 白名单打包，`test/` 不进包；装法见插件自己的 README。

版本得配套：`v0.1.4` 起的桌面包才带 `plugin_bridge`。`v0.1.3` 及更早的安装包没有，插件装了连不上，要么升级到 `v0.1.4`，要么从源码构建。

## 启动与发现

1. 应用启动完成时（`setup` 末尾）在 `127.0.0.1:0` 上开一个临时端口。
2. 生成 32 字节 SHA-256 摘要令牌（64 位十六进制），把端口、令牌、pid、协议版本、应用版本写进
   `%APPDATA%\com.meetingcopilot.desktop\plugin-bridge.json`（先写临时文件再替换）。
   环境变量 `MEETING_COPILOT_BRIDGE_FILE` 可以把这份文件指到别处（插件读同一个变量），
   无窗口验收和便携运行靠它。
3. 插件每次调用前重读该文件，所以应用重启、端口和令牌变了也不用重装插件。
4. 正常退出时（`RunEvent::Exit`）只删本进程写的那份，别的实例写的不动。无窗口模式没有正常退出入口，强杀会留下旧描述符；下次启动会覆盖，插件读到旧端口时会提示应用可能已退出。

描述符示例：

```json
{
  "protocol": 1,
  "port": 51234,
  "token": "…64 位十六进制…",
  "pid": 12345,
  "appVersion": "0.1.4",
  "startedAtMs": 1760000000000
}
```

## 左侧开关

插件的浏览器半侧在 `sidebar.footer.action` 注册开关和齿轮设置入口，位置在左侧栏底部、Settings 上方。展开时带「会议副驾」文字，收成 56px 轨道时只剩开关和齿轮。

- 关闭时宿主注销六个工具，模型看不到；打开时重新注册。
- 状态写在 `~/.dsh/meeting-copilot/tools.json`（`{ "enabled": boolean }`），DSH 重启后保持。
- 开关只调宿主插件的 `/meeting-copilot/tools`：`GET` 读状态，`POST { enabled }` 改状态。请求要带 `x-meeting-copilot: 1`，跨站表单伪造不出来，跨源 `fetch` 会先倒在预检上。
- 工具关掉不影响开关本身。浏览器半侧独立于工具注册，随时能点开。

## 设置弹窗

左栏开关右侧的齿轮打开，不依赖 DSH 设置页。

- 模型：从应用注入的模型候选里选，显示当前模型和服务地址；API Key 留空沿用已存 Key。
- 检索：选博查或 Tavily，两家 Key 分开填（留空不改），可改「本机出卡自动补来源」和每小时限额（0 为不限额）。
- 保存 / 清除走宿主 `/meeting-copilot/settings`，再转给桥的 `/v1/settings/*`；与桌面设置读写同一份配置。
- Key 只写不读：GET 只返回 `hasKey`/`keyDisplay`，不回传明文；设置请求不经过 DSH 模型，也不写入会话记录。

## HTTP 约定

- 只走 `HTTP/1.1`，一个连接一个请求，`Connection: close`
- `Host` 只认 `127.0.0.1:<port>` 和 `localhost:<port>`
- 每个请求都要带 `Authorization: Bearer <token>`
- 带 `Origin` 头的一律 403，挡的是浏览器和 DNS 重绑定
- 请求体上限 64 KiB，请求头 16 KiB，读超时 5 s，写超时 65 s
- 出错统一返回 `{ code, message, retryable }`，跟桌面 IPC 的 `IpcErrorDto` 同构

### 端点

| 方法 | 路径 | 请求 | 说明 |
|---|---|---|---|
| GET | `/v1/status` | — | 协议、版本、pid、转写运行状态（不含转写文本）、卡片数、隐私态 |
| POST | `/v1/explain` | `{ text, context? }` | 选中查义。没配模型 Key 时本机回退，`source` 为 `local` |
| GET | `/v1/cards?limit=` | — | 卡片快照，默认 30，最多 100 |
| POST | `/v1/cards/detail` | `{ cardId }` | 卡片详情，跟桌面端点开一张卡的行为一致 |
| POST | `/v1/cards/save` | `{ word, explanation, sources? }` | 存一张卡片，返回 `{ added }` |
| GET | `/v1/transcript?limit=&before=` | — | 转写尾部，默认 50，最多 200；`before` 是按 `index` 不含的上界，用于往前翻页 |
| POST | `/v1/search` | `{ query }` | 博查 / Tavily，受应用的小时限额管着 |
| POST | `/v1/assist` | `{ focus? }` | 提醒与回应，要配模型 Key |
| GET | `/v1/asr/status` | — | 是否在转写、最近错误、是否自动出卡 |
| POST | `/v1/asr/start` / `/v1/asr/stop` | — | 开始 / 停止转写 |
| GET | `/v1/settings` | — | 模型/检索的脱敏设置与候选列表；不含明文 Key |
| POST | `/v1/settings/llm` | `{ key, modelIndex, endpointIndex, timeoutMs? }` | 保存模型/Key；`key` 留空沿用 |
| POST | `/v1/settings/llm/clear` | `{ confirm }` | 清除模型 Key 与配置 |
| POST | `/v1/settings/search` | `{ provider, key?, auto, hourlyLimit, keyBocha?, keyTavily?, clearKey*? }` | 保存检索配置/Key |
| POST | `/v1/settings/search/clear` | — | 清除当前检索服务 Key |

除 `plugin_bridge` 之外，DSH 宿主插件自己还挂了一个只给左栏开关用的路由：

| 方法 | 路径 | 请求 | 说明 |
|---|---|---|---|
| GET / POST | `/meeting-copilot/tools` | `{ enabled }`（POST） | 读 / 切换六个工具是否注册；要带 `x-meeting-copilot: 1` |
| GET / POST | `/meeting-copilot/settings` | `{ target, input }`（POST） | 设置弹窗的读写；GET 脱敏，POST 分 `llm` / `llm-clear` / `search` / `search-clear` 四种 |

协议版本在 `plugin_bridge::PROTOCOL_VERSION` 和插件 `PROTOCOL` 两处，必须同步。不兼容的改动要递增，插件读到对不上的版本会拒绝并提示升级。

## DSH 工具映射

| 工具 | 端点 |
|---|---|
| `meeting_lookup` | `/v1/explain` |
| `meeting_cards`（list / detail） | `/v1/cards`、`/v1/cards/detail` |
| `meeting_save_card` | `/v1/cards/save` |
| `meeting_transcript`（read / start / stop / status） | `/v1/transcript`（read 支持 `before` 翻页）、`/v1/asr/*` |
| `meeting_web_search` | `/v1/search` |
| `meeting_assist` | `/v1/assist` |

输出只留模型要用的字段（这些字段会进入 DSH 会话）：卡片压成 `{id,title,conclusion,confidence,clickable,badgeCount}`，详情保留引用和对齐状态，转写按时间正序。

拿这些工具做会后纪要的流程、骨架和三条硬约束（200 句上限、转写无说话人、内容会离开本机）见 [meeting-minutes.md](meeting-minutes.md)。

## 无窗口模式

`MEETING_COPILOT_HEADLESS=1` 时清掉窗口配置，只留运行态和插件桥，自动化验收或后台常驻用。正常启动还是原来的单窗口应用。

## 验证

- Rust 单测 24 项，`plugin_bridge` 覆盖鉴权、Host/Origin 拒绝、路由、方法、请求体上限、错误码、Content-Length、描述符读写和设置端点。
- 插件冒烟：`node plugins/meeting-copilot-dsh/test/smoke.mjs`，用假桥跑六个工具，并检查设置路由的 GET/POST/403/400；查请求路径、输入输出映射、错误文案和存卡 0 文案，共 20 条断言。
- 2026-11-29 复测：Rust 24 项通过；无窗口模式启动真实桥，`/v1/status`、`/v1/cards`、`/v1/transcript`、`/v1/asr/status`、`/v1/settings` 200，401/403/404/405/413 符合；插件 20 条冒烟通过；设置弹窗用 React 静态渲染检查过结构。开关与设置弹窗真实 DSH 渲染仍未验证。
- 真机（无窗口启动，描述符指到工作区）：`/v1/status`、`/v1/cards`、`/v1/transcript`、`/v1/asr/status` 都拿到桌面端的真实运行态；不带令牌和带错令牌都是 401。
- 装进 DSH 实测：六个工具出现在当前会话；`meeting_cards`（list / detail）读到本机真实卡片，`meeting_transcript`（status / read）给出空转写提示；把应用停掉后 `meeting_lookup` 报「会议副驾没有在运行」。
- 左栏开关：`GET /meeting-copilot/tools` 返回 `{enabled:true}`，不带自定义头是 403，请求体写错是 400，方法不对是 405；`POST {enabled:false}` 后状态落盘、`meeting_cards` 变成 unknown tool，`POST {enabled:true}` 后六个工具回来。浏览器半侧的开关与设置弹窗只在静态渲染和模拟加载器里验过，真实 DSH 渲染还没看过——环境里没有浏览器控制，这条算未验证。
- 没覆盖：`meeting_lookup`、`meeting_web_search`、`meeting_assist` 的成功路径没在真实网络上跑（会烧用户自己的模型 Key 和检索额度），由 Rust 方法和假桥测试兜着。

## 已知限制

- 插件不负责启动应用。应用没跑就是「未连接」。
- 两个应用实例会互相覆盖描述符，后启动的赢。先启动实例的桥还能直连，但插件只认最新那份。
- `/v1/cards/detail` 只对当前快照里的草案卡开放，跟桌面端点开卡片的行为一样。
- 描述符靠用户配置目录的默认 ACL 保护。同一用户下的别的进程能读到令牌，这跟项目一直以来的本机单用户前提一致。
- 用沙箱里的自动化进程拉起应用时，应用可能没权限写 `%APPDATA%`；把 `MEETING_COPILOT_BRIDGE_FILE` 指到可写目录就能验，正常启动不受影响。
- 设置弹窗的 Key 不回显；DSH 会话/模型看不到 Key。
- 设置弹窗真实 DSH 渲染尚未实测；React 静态渲染与路由冒烟已过。
