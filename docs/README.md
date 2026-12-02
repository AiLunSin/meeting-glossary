# 文档总索引

这个仓库的文档分四类：**对外说明**（用户/新同事看）、**内部台账**（做的人看）、**规格与依据**（判定用）、**合规**（法务与审计看）。找不到东西时从下面几张表进。

## 对外说明

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [../README.md](../README.md) | 项目是什么、三步装好、能做什么 | 第一次接触 |
| [../DOWNLOAD.md](../DOWNLOAD.md) | 下载、从源码构建、首次配置、安装报错排查 | 要装或要编译 |
| [ABOUT.md](ABOUT.md) | 项目简介与能力边界（说清楚了什么不做） | 想确认「能不能做到某件事」 |
| [dsh-plugin.md](dsh-plugin.md) | DSH 本地插件桥：端点、鉴权、安全边界、验证记录 | 接插件或排查连不上 |
| [meeting-minutes.md](meeting-minutes.md) | 转写 → 纪要 → Word 的完整流程与口令 | 要把会议整理成文档 |

## 内部台账

| 文档 | 内容 |
|---|---|
| [progress/b4-status.md](progress/b4-status.md) | **事实源**。B4 批次时间线，按 §编号追加，历史章节不改写 |
| [progress/open-items.md](progress/open-items.md) | **未完成事项总表**，按项追到底 |
| [progress/archive/](progress/archive/) | 已完结批次的台账（b0~b3、交接、CI 就绪性），只做存档，不再更新 |
| [progress/test-names-before.txt](progress/test-names-before.txt) | 测试名基线，CI 用它做差分；**不是文档，别挪** |

## 规格与依据

| 文档 | 内容 |
|---|---|
| [sdd/spec.md](sdd/spec.md) | 产品级需求规格（含平台处置条款，`check-mac-scope.sh` 会核对）。**不含** `AC-B4-xx`，验收条款见下面的 `.codeartsdoer` 两条 |
| [../.codeartsdoer/specs/b4_gate/spec.md](../.codeartsdoer/specs/b4_gate/spec.md) | **B4 验收条款**：`AC-B4-01~130` 的定义与判据，台账里那些编号都指这里 |
| [../.codeartsdoer/specs/b4_gate/requirements.md](../.codeartsdoer/specs/b4_gate/requirements.md) | B4 需求矩阵：条款与实现落点的对照 |
| [sdd/design.md](sdd/design.md) | 技术方案 |
| [sdd/tasks.md](sdd/tasks.md) | 任务清单与逐项进度 |
| [sdd/tasks-b2-offline-closure.md](sdd/tasks-b2-offline-closure.md) | B2 离线闭合的任务级记录 |
| [baseline/asr.md](baseline/asr.md) | 语音识别基线（模型、延迟、准确率口径） |

## 合规

| 文档 | 内容 |
|---|---|
| [compliance/license-review.md](compliance/license-review.md) | 依赖许可证复核 |
| [compliance/retention-review.md](compliance/retention-review.md) | 录音与转写的归档保留期意见 |

## 素材

`assets/` 下是 README 引用的截图与演示动图（`work-page.png`、`flow.png`、`demo.gif`）。

---

## 约定

- **只写一份**：同一件事不要在两处各写一套，宁可一处写、另一处指过去
- **台账按时间追加**：`b4-status.md` 已发布的章节不改写，更正写在新的 §号里（§号不重排）
- **完成即归档**：批次结束后把该批的 status 移进 `progress/archive/`，别让它跟现役台账混在一起
- **新增的裸产物不入 docs**：脚本输出、测试基线这类东西放 `scripts/` 或 `.tmp/`，`docs/` 只放要给人读的。唯一例外是 `progress/test-names-before.txt`——它是 CI 的输入（`ci.yml` 断言存在、`test-name-inventory.sh --diff` 拿它比对），挪动要同步改流水线，所以留在原地
