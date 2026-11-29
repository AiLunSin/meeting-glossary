# 会后纪要：用 DSH 把会议转写整理成文档

这里说的「纪要」是**摘要文档**，不是转写全文。全文仍只留在会议副驾进程内存里，退出即清空；落到磁盘上的只有模型整理后的结论。

## 存到哪儿

默认写进 Obsidian vault，而不是随便找个文件夹：

```
C://Users//11403//Desktop//minddata//会议纪要//
```

这是本机的 vault，`Obsidian.lnk` 指向 `D://ob//Obsidian//Obsidian.exe`。注意 `.lnk` 不在 vault 里，
它只是启动器；vault 就是 `Desktop\minddata` 这个目录本身。

vault 已经有 `会议纪要/会议纪要总览.md`，里面用 Dataview 汇总了所有纪要、按月的场数、以及没做完的待办。
新纪要按同一套 frontmatter 写进去，总览页会自动收录，不用手工维护目录。

## 前提

- 会议副驾桌面应用在运行，插件桥已起（`%APPDATA%\com.meetingcopilot.desktop\plugin-bridge.json` 存在）
- DSH 里装了 `meeting-copilot-dsh`，左栏开关是开的（关掉后六个工具不注册，模型调不到）
- 转写还在内存里：**应用没退出**。这是最容易踩的一点——关掉应用，转写就没了，纪要也做不成

## 直接粘贴的口令

```
读会议副驾的转写，整理成这次会议的纪要，写进我的 Obsidian。

1. 先调 meeting_transcript，action=read，limit=200，拿到 index、text、atMs
2. 如果 hasMore 是 true，说明还有更早的句子：用这次返回的 from 当 before 再读一次，
   重复到 hasMore 为 false。所有分页的句子按 index 拼起来，这才是整场会议
3. 只写转写里出现过的内容。转写里没有的项目写「未涉及」，不要用常识补齐，也不要推测谁说了什么
4. 写到 C://Users//11403//Desktop//minddata//会议纪要//YYYY-MM-DD 主题.md
   frontmatter 照下面这份，时间用首句和末句的 atMs 换算成本地时间，lines 填读到的句数
5. 术语写 **加粗**；只有当 vault 里确实有同名笔记时才用 [[双链]]，不要为了好看造空链接
6. 最后调 meeting_save_card，把 3~5 个关键术语各存一张卡（word + 一句话结论）；这步失败不影响纪要
```

frontmatter：

```yaml
---
tags: [会议纪要, YYYY-MM]
date: YYYY-MM-DD
start: YYYY-MM-DD HH:mm
end: YYYY-MM-DD HH:mm
lines: N
source: 会议副驾
---
```

写完在 Obsidian 里直接就能看到，`会议纪要总览.md` 的 Dataview 会自动收进去——它是按目录和
`date` 字段查的，不需要改索引。

要 Word 的话再补一步，输出**放在 vault 外面**，别把二进制塞进笔记库。

从 **v0.1.6** 起这个脚本随安装包分发，装好就在 `<安装目录>\scripts\minutes-to-docx.py`，不用再去找仓库：

```powershell
$app = "$env:LOCALAPPDATA\Meeting Copilot"
$md  = "$env:USERPROFILE\Desktop\minddata\会议纪要\2026-11-29 周会.md"   # ← 换成你自己的文件
& "$app\asr\python\python.exe" "$app\scripts\minutes-to-docx.py" "$md" "$env:USERPROFILE\Documents\周会.docx"
```

两个容易踩的点：

- **路径带空格必须加引号**，否则 PowerShell 会把它拆成多个参数。所以上面用变量装路径，变量在引号里展开最省事
- **只写文件名时，脚本在「当前目录」找它**，不是在建表所在目录找。写全路径，或者先 `cd` 过去

跑完它会打印最终文件路径。路径写错时给的是中文提示，不是原始报错堆栈——比如把占位符「会议纪要.md」照抄进去，会直接告诉你「找不到输入的 Markdown」并提示加引号。

仓库里的 `scripts/minutes-to-docx.py` 是同一份源文件，改完会在下次构建时打进包。它用标准库拼 OOXML，
不依赖 python-docx，所以会议副驾自带的解释器就能跑。它会跳过文件开头的 YAML frontmatter（那是给 Obsidian
的元数据，不该进正文），`>` 引用块渲染成缩进斜体，`- [ ]` / `- [x]` 渲染成 ☐ / ☑。

## 骨架

固定用这一份，好处是同一场会议前后几次生成的文档能对齐着看：

```markdown
---
tags: [会议纪要, 2026-11]
date: 2026-11-29
start: 2026-11-29 15:02
end: 2026-11-29 15:47
lines: 186
source: 会议副驾
---

# <主题> 会议纪要

- 时间：<首句> ~ <末句>（共 N 句）
- 参会人：转写不含说话人，未识别

## 一句话结论

## 讨论要点
1.
2.

## 已达成的决定
- （没定人、没定时间的，标出来）

## 待办

- [ ] 事项（负责人，2026-12-05）
- [ ] 事项（未定人）

## 未解决的分歧

## 提到的数字与专有名词
```

待办用 `- [ ]` 任务语法，不要用表格：Obsidian 的任务面板和总览页的 `TASK` 查询只认复选框，
表格里的待办在 Obsidian 这边是死数据。依据（转写原句）写在任务行的缩进里，不占主行。

## 三条硬约束

**1. 一次最多 200 句，可以往前翻页；内存里总共只留 600 句**

两层限制叠在一起：

- `/v1/transcript?limit=N` 单次上限 200，取的是尾巴
- `TranscriptLog` 的 `MAX_LINES = 600`，超过就丢最旧的

分页靠 `before`：它是不含的上界，按 `index` 往前取。返回里带 `from`、`to`、`hasMore`，
把上一页的 `from` 当下一次的 `before`，直到 `hasMore` 为 false 就翻完了。

```
GET /v1/transcript?limit=200            → from=401 to=600 hasMore=true
GET /v1/transcript?limit=200&before=401 → from=201 to=400 hasMore=true
GET /v1/transcript?limit=200&before=201 → from=1   to=200 hasMore=false
```

按一句 5~15 秒估：600 句大约 50~150 分钟。所以现状是——

| 会议长度 | 能不能整场整理 |
| --- | --- |
| ≤ 600 句（约 50~150 分钟） | 能，翻几页就齐了 |
| > 600 句 | 不能，更早的已经被丢掉，任何手段都取不回 |

`atMs` 是 epoch 毫秒（`now_ms()`），所以纪要里的时间可以直接换算成本地时间，不用猜基准。

超过 600 句要整场覆盖，只能调大 `MAX_LINES`（`ipc/transcript.rs`），那要一并考虑内存占用和
「转写只在本机内存」这条取向，不是纯技术改动。

**2. 转写没有说话人**

`TranscriptLineDto` 只有 `index` / `text` / `atMs`，没有 speaker 字段。所以「谁说的」拿不到，骨架里「负责人」只能从转写原话里读（比如「张三你来跟」），读不到就留空，不能猜。要做说话人分离，得先在采集侧做声纹或 UIA 侧抓发言人，工作量大得多。

**3. 内容会离开本机**

`meeting_transcript` 读出的内容会作为工具结果进入 DSH 会话，发给 DSH 当前配置的模型，并写进 `~/.dsh/sessions/`。这一步不受会议副驾的模型 Key、检索 Key 和隐私门控管——桌面端原本「转写只在本机」的承诺，在走 DSH 这条路径时只对**全文**成立，对**被读进会话的那部分**不成立。

不想要这条路径，就把左栏开关关掉；那样六个工具都不注册，模型调不到任何会议内容。

## 还没做的

| 缺口 | 影响 | 要改哪里 |
| --- | --- | --- |
| 内存只留 600 句 | 超长会（>600 句）前半段会被丢掉 | `ipc/transcript.rs` 的 `MAX_LINES`，调大要一并考虑内存和隐私面 |
| 没有说话人 | 纪要里的「负责人」只能靠原话推断 | 采集侧（WASAPI 单声道，无分离）或 UIA 侧抓发言人 |
| 有序列表是手打的序号 | Word 里不是自动编号，改内容要自己调号 | `scripts/minutes-to-docx.py` 里改用 `w:numPr` |

前两条要改桌面端或采集侧，第三条是脚本增强。

分页已经在 `v0.1.5` 里（`/v1/transcript` 的 `before` 参数）；Word 转换靠 `scripts/minutes-to-docx.py`，
`v0.1.6` 起随安装包分发到 `<安装目录>\scripts\`。
