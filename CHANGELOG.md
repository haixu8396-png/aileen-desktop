# 更新日志

本项目所有重要改动都会记录在此，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.8.2] - 2026-12-20

### Overview

This is a user-interface release. It adds a Surface style setting with five looks, including an optional local background image for the glass presets, refreshes navigation, chat actions, settings, character editor, memory and task views and the narrow-window layout, and stops the Tasks page from showing the full workspace path while idle. The Windows installer build also gains in-app update checks, and a production dependency advisory is cleared.

### Appearance

- New Surface style presets under Settings → Appearance: Classic warm paper (the previous look), Warm paper, Art style, Clear glass and Soft glass. The glass presets blur panels so a background image shows through the content.
- Background image: pick a PNG, JPEG, WebP or AVIF up to 8 MB; it is stored locally as part of the settings and is never uploaded. A Clear button removes it. Available with the glass presets.
- Glass opacity slider (18%–92%) controls how translucent the glass panels are in both light and dark themes.
- Selected navigation and settings entries use an accent bar and stay readable in both themes; screen readers get `aria-current`, and the character editor keeps the Characters entry highlighted.
- Chat header actions now show labels (Desktop Stage, Voice Call, Computer Access) beside their icons.
- Panels, cards, settings sections, the character editor, memory and task blocks have lighter surfaces and consistent radii; narrow windows reflow the settings navigation, setting rows and the composer instead of clipping.
- The desktop stage "…" panel has a title and clearer section names (Model Controls, Actions and Expressions).

### Tasks

- The workspace path is only shown while a task is running or right after it has finished; it is cleared and hidden while idle.

### Updates (Windows installer build)

- Installed builds check GitHub Releases shortly after startup and every six hours, download updates in the background, and offer "Restart to install update" in About; a "Check for updates" button was added. The portable build must be updated manually.
- Upgrading from 0.8.1 requires installing 0.8.2 manually once; releases from 0.8.2 on ship `latest.yml` and blockmap metadata for the built-in updater.
- Release artifacts keep stable names (`AILEEN.Setup.<version>.exe` and `AILEEN.<version>.exe`), the pipeline verifies `latest.yml` against the built files, and the renderer dependencies now include `electron-updater`.

### Security

- DOMPurify updated to 3.5.1, clearing the high-severity advisory in the production dependency audit (eight moderate findings remain).

### Verification

- 76 test files / 1171 tests passing (new: task-display and auto-updater suites); lint over 201 files; production build and packaged self-test passing on both the installer and portable builds.

## [0.8.1] - 2026-11-23

### Overview

The workspace is no longer a hard boundary. The Agent can now read, write, copy and move files in ordinary directories outside it (Desktop, Documents, other drives) after an explicit authorization, while credential and system locations stay off limits.

### File System Access

- Path handling now has a single implementation (`shared/fs-paths.cjs`) shared by the renderer and the main process: Windows absolute paths, paths relative to the workspace, `~` expansion (an explicit error when the home directory is unknown), case-insensitive comparison, `..` normalization, and explicit rejection of drive-relative paths (`C:foo`), device namespaces (`\\?\`) and NTFS alternate data streams (`file.txt:stream`).
- Symlinks, junctions and reparse points are resolved with `realpath` in the main process (nearest existing ancestor for paths that do not exist yet) and re-validated, so a link inside the workspace cannot be used to reach the rest of the machine silently.
- External access is its own capability (`fs.external`, HIGH). A one-time grant is bound to the exact operation and paths, so approving "read Desktop\A" cannot be reused for Desktop\B. There is no authorization layer configured: external paths fail closed.
- Sensitive locations (credentials, keys, browser profiles, system directories, AILEEN's own `settings.json`) are always refused, including with full access.
- The workspace root is canonicalized through `realpath` before any comparison: 8.3 short names such as `C:\Users\ADMINI~1\...` used to be misclassified as external.

### Move and copy

- `move_path` / `copy_path` no longer call `fs.rename` directly. Same-volume moves still use rename; cross-volume moves copy, verify (sha256 for files, entry/byte fingerprints for directories), and only then delete the source. Overwrites move the existing target aside first and restore it if anything fails, so "overwrite" can never silently lose a file.
- Errors are now distinguishable instead of collapsing into one message: outside-the-workspace-needs-authorization, sensitive path, file in use, target exists, verification failed, source preserved.
- The Agent verifies results itself: after a move it lists the target, reads it back and confirms the source is gone; a success string from the tool is not treated as proof.

### Agent

- The seven file tools now describe the workspace as the default working directory, accept absolute paths and `~/...`, and state that `to` is the full destination path (not "into this directory").
- The Agent system prompt gained a file-system section with the machine's real home/Desktop/Documents paths, the external-authorization flow, and the rule that failures must be reported by their actual cause.

### Fixes

- Desktop and Start Menu icons: the shortcut pointed at `%LOCALAPPDATA%\Programs\AILEEN\aileen.ico` which was missing, so the icon rendered blank. The icon is copied back and the shortcuts are re-pointed; `sync-installed.mjs` now verifies the copy instead of only logging "updated".
- `themeModeOk` self-test false red when the appearance mode is "follow system" and the OS is dark (the restored theme is legitimately `dark`, not `light`).

### Verification

- 74 test files / 1162 tests passing (48 new: 22 path resolution, 11 move/copy, 15 end-to-end external access including junction escapes and expired/revoked authorization).
- Lint over 196 files and production build passing.
- Installed-build self-test: every main-window and stage gate green, `errors=[]`.
- Real Windows cross-drive verification on the installed app: a file was moved from `D:\AileenData\data` to `C:\Users\<user>\Desktop` with `strategy=copy+delete`, sha256 verification, the source deleted, the content read back, then moved back and cleaned up. The `agentFsOk` gate performs the same round trip.

## [0.8.0] - 2026-11-22

### Overview

Two independent upgrades: Agent Runtime stability (no more silent stalls in the middle of a task) and a Live2D Viewport system (crop the visible area without touching model scale).

This minor release also ships the 0.7.12 batch, which was finished locally but never published.

### Agent Runtime

- Approval waits now time out (default 300s). On timeout the action is treated as rejected and returned to the model as a normal tool failure, so the run continues instead of hanging forever in `waiting_approval`.
- Added watchdogs for each stage: model request (240s), tool execution (180s), approval (300s), plus a progress heartbeat that detects a stalled run (default 90s without any progress) and pauses it with a checkpoint and an explicit notice.
- Fixed a pause/approval race where approving an action unconditionally set the run back to `running` even if the user had paused it.
- Added repeated-call detection: the same tool with the same arguments returning the same result three times is reported, and the hint is fed back to the model so it changes approach instead of looping.
- Execution budget can now extend itself: when a segment is exhausted and the round produced real progress, another segment is granted (hard cap 200 rounds). Without progress the run still pauses with a clear "possibly looping" explanation.
- Added finer runtime phases (executing / observing / verifying / recovering) so the activity card can show what is actually happening; the legacy `using_tool` status is still emitted.
- Permission model unchanged: no risk level was relaxed, approval timeouts reject rather than auto-approve, and irreversible/high-risk actions still require explicit confirmation.

### Live2D Viewport

- New independent display-area crop: the visible region can be limited without scaling or moving the model. The crop is implemented as a CSS `clip-path: inset(...)` on the canvas element - a Pixi `container.mask` looked correct in code (`mask` was set, the rectangle was computed) but this Live2D engine kept drawing the whole model, so it was silently useless and has been removed.
- Toolbar button opens a panel with an enable switch and top/bottom/left/right percentages (0-90%), applied live; "reset" clears the per-model record.
- Crop rectangle is derived only from the stage size and the four percentages, so zooming the model (hotkeys, sliders, drag) never changes it. Rendering the model for content-box measurement is unaffected because the crop happens at compositing time, not inside the renderer.
- Per-model persistence in `settings.live2dViewport.byModel`, keyed by the stable relative model path; switching models loads their own configuration, and existing model files/settings are untouched.
- Fixed two persistence bugs found on a real machine: "reset" left the saved record behind (`writeSettings` deep-merges, so removing a key from the patch is a no-op - it now writes `undefined`), and a pending debounced save could land after the reset.

### Verification

- 71 test files / 1114 tests passing (27 new: 10 runtime-recovery, 17 viewport geometry + clip mapping + record-deletion semantics).
- Lint over 191 files and production build passing.
- Real-machine probe with a real model: top crop 12% produced `y = 61.44` on a 512px-high stage, and the rectangle stayed identical while the model was scaled x1.5 and x0.5 (`rectUnchangedWhileZooming = true`).
- Crop is verified on composited pixels, not on geometry: with the toolbar hidden, an installed-build screenshot (CDP, transparent background) had 56265 opaque pixels above the cut line before cropping and **0** after; clearing the crop restored the content. This is now a CI gate (`viewportClipOk`).

## [0.7.11] - 2026-11-20

### Overview

Patch release on top of 0.7.10. Makes the maximum output-token setting self-explanatory: the settings page now states the effective value, so "unlimited" can be confirmed at a glance instead of inferring it from an empty box.

### Added

- Live status line under the maximum output-token field: it reads "Current: unlimited" when the field is empty, and "Current: N tokens" when a number is entered. It updates while typing and again after saving.

### Fixed

- Clarified the empty-field state. The previous patch already stored an empty field as "no limit", but the UI gave no confirmation, which made a successful save look identical to a failed one.
- After saving, the status line is refreshed from the persisted settings rather than from the text field, so a rejected or reverted value becomes visible immediately.

### Verification

- 69 test files / 1087 tests passing (unit and integration).
- Syntax and boundary checks over 187 files passing; production build passing.
- Installed build synced; the empty-field path was reproduced end to end against a copy of real user settings: clearing the field writes an empty value to `settings.json` and re-opening the page shows an empty field with "unlimited".

## [0.7.10] - 2026-11-20

### Overview

Patch release for 0.7.9. Fixes the output-token limit that capped every model at 8192 and silently restored that value after the user raised it. Output length is now controlled by the user: leave the field empty for no limit.

### Fixed

- Removed the client-side ceiling on maximum output tokens. Both the settings normalizer and the settings input previously hard-coded 8192, so any larger value was rewritten on the next save.
- Leaving the token field empty now means "no limit": the value is stored as empty and the request omits `max_tokens`, letting the model use its own output ceiling.
- When a number is entered, it is sent as-is. The client no longer truncates or rewrites it; values above a model's capability are rejected by the provider and the error is shown verbatim.
- Removed the `max` restriction from the token input; placeholder and helper text now read "empty = unlimited".
- Persona generation follows the same setting: an explicit value is reused as the starting budget (no doubling when it is already large), while an empty value starts at 4096.
- With no output budget configured, an empty-reply error no longer reports "budget 0".

### Verification

- 69 test files / 1087 tests passing (unit and integration).
- Syntax and boundary checks over 187 files passing; production build passing.
- Installed build synced and its packaged artifacts verified.

## [0.7.9] - 2026-11-20

### 概述

0.7.9 以「安全边界、桌面能力、人格结构化」为主线：

- Agent 的授权判定下沉到主进程，工具调用在出口处统一复核；
- 桌面操作从坐标模拟升级为 UI Automation 语义操作，并在动作后验证状态；
- 人格由单段文本升级为结构化数据，新增口头禅、情绪映射与 Prompt 编译；
- 新增 AI 人设草稿、AI 知识库生成与模型原生联网能力检测。

### 安全与权限

- 命令执行策略统一到单一实现，渲染层与主进程分别校验；非白名单程序、`-e/--exec` 类参数与 `git push` 一律拒绝，仅在显式开启完整权限时放行。
- 新增主进程授权中心：按能力（文件、命令、Git、窗口、应用、输入、UI Automation、联网）与风险等级判定；设置要求批准的操作必须携带一次性凭证，凭证绑定目标参数、有效期 120 秒、单次有效。
- 高风险与不可恢复操作由主进程弹出系统确认框，渲染层不能代替用户放行。
- 新增 CRITICAL 风险等级：格式化磁盘、清空数据、修改安全设置等操作，即使开启完整权限仍需单独确认。
- 任务结束时自动作废未使用的授权凭证。
- 新增本地审计日志：记录能力、风险、判定结果、目标摘要与时间，不记录文件内容、按键文本、剪贴板内容或密钥。

### 桌面自动化

- 屏幕信息改为真实分辨率与系统缩放，鼠标与点击坐标统一使用逻辑像素。
- 窗口列表提供窗口句柄、进程名与窗口矩形；新增窗口激活、最小化、最大化、还原与关闭。
- 新增 UI Automation 支持：可读取控件树（控件类型、名称、AutomationId、位置、可用状态、支持的操作），并按控件执行 invoke、setValue、select、toggle、expand、collapse、focus 等语义操作；无法语义操作时回退为点击控件中心。
- 鼠标：修复双击无效的问题；带坐标点击时移动与点击合并为单次调用；新增滚动与拖拽。
- 键盘：保留 SendKeys 元字符转义与长文本剪贴板回退策略。
- 文件：新增复制、移动与重命名；删除统一移入回收站，可恢复。
- 应用：新增运行中应用列表与优雅关闭。
- 验证：点击、输入、启动应用后读取前台窗口状态，与预期不符时交由模型重新判断，避免把「发送点击」当作「任务完成」。

### Agent 与对话

- 审批模式调整为四种：手动批准、批量批准、本任务全部批准（任务结束即失效）、完全信任（跨任务、有期限、可撤销）。
- 审批卡片显示当前授权范围，并提供就地撤销入口。
- Agent 能力说明补充「先观察、再操作、操作后验证」的流程约束。

### 人格（Persona）

- 角色卡升级为 aileen-card-v2，人格改为结构化字段：身份与世界观、性格、说话方式、称呼规则、口头禅、情绪映射、背景、关系、习惯与互动方式。
- 旧角色卡自动迁移，原有文字内容完整保留。
- 新增 Prompt 编译器：由结构化字段生成人格段落，角色编辑页提供预览。
- 新增口头禅系统：支持场景标签、权重、轮数与时间冷却、启用状态与优先级；每轮最多触发一条；代码、命令、路径与结构化输出中不会插入。
- 新增情绪与表情映射，模型可通过既有标记驱动 Live2D 表情。

### AI 人设生成

- 生成结果改为结构化草稿，附带事实分级（已确认、二手来源、推断、未知）与来源记录。
- 草稿需用户确认后才写入编辑器，不覆盖现有人设。
- 支持字段级重新生成。
- 新增版权检查：识别过长引用并提示；提示词要求不复述原作台词。

### AI 知识库生成

- 新增「先生成大纲、确认后生成正文」的流程，章节数量、读者与深度可配置。
- 每章生成独立 Markdown 文件，并生成索引、术语表、来源登记与清单文件。
- 发布前校验空章节、内容过短、缺少标题、重复标题、断链与引用缺失。
- 更新前保存历史快照并显示差异，不覆盖用户手工编辑。
- 生成内容自动加入本地检索。

### 联网

- 新增模型原生联网能力检测：按提供方官方接口发送最小请求，结果标记为支持、不支持或未知；密钥错误与网络错误不判定为不支持。
- 新增网页抓取：仅允许 HTTP/HTTPS 与 80/443 端口，解析域名并拒绝内网地址，限制重定向次数、响应体积与超时时间。
- 新增联网工具，返回标题、网址、抓取时间与正文摘要，并标记为不可信来源。
- 不引入第三方搜索服务或额外密钥。

### 兼容性与数据

- 角色卡 v1 → v2 自动迁移且幂等，原有字段保留。
- 授权配置新增范围字段（路径、应用、命令），仅用于收窄范围，不放宽风险等级。
- 既有设置、聊天记录、记忆与知识库路径不变。
- 新增数据目录下的 Agent 审计文件与 `knowledge/kol/` 知识库目录。

### 验证

- 单元与集成测试 69 个文件 / 1081 项通过。
- 语法与边界规则检查 187 个文件通过。
- 构建通过。
- 无模型自检通过：版本号 0.7.9，无异常与拒绝记录，Agent、文件、仪表盘、开关、横向滚动、复制等门禁全部通过。
- 开发版与安装版均完成自检。

## [0.7.8] - 2026-11-18

> 这一轮全按用户反馈改：Agent「完整权限」打开了还在弹审批、**文件工具四条路全废（渲染层 `node:path`）**、往记事本敲代码被花括号炸掉、以及「打开 Agent 时应该让模型自己判断需不需要动手」。

### 🪪 完整权限（`fullAccess`）：真的不再弹审批

- 用户反馈：**「完整权限没用」**。实测确认：老实现里 `trust + allowHighRisk` 只放开「非不可逆 + 非危险命令 + 工作区内」，所以 `delete_path`、非白名单命令（`powershell` 之类）、工作区之外的路径**照样 ask**。
- 现在多了独立的 `agent.authorization.fullAccess`（设置 → Agent 与安全 → 完整权限；输入区 Agent 弹层里的「完整权限」开关也写它）。打开后逐次审批全部取消：删除 / 跑命令 / 装包 / 工作区外的绝对路径都直接执行。
- 唯一保留的硬拒绝：**敏感目标**（凭据、密钥、`settings.json`）直接 deny，不弹窗 —— 弹窗正是用户要求取消的东西。
- 撤销 / 过期优先于完整权限；关掉开关或点「恢复最安全模式」会一起清掉它。
- 新门禁 `agentAuthOk`：删除放行、工作区外写入放行、敏感文件 deny、只开「信任 + HIGH」时删除仍要问、`fullAccess` 能存进设置文件、活动卡按需才挂。

### 🧨 「让它写个小游戏放桌面」为什么全失败（真原因）

1. **文件工具本身是坏的 —— `nodePath.resolve is not a function`**（最硬的一条）：`src/agent/executor.js` 顶部写着 `import nodePath from 'node:path'`，而渲染层是浏览器 bundle，Vite 把 `node:path` 换成 stub → `write_file` / `apply_patch` / `list_files` / `read_file` **全部**在 `resolveInsideWorkspace()` 里抛同一个内部错误。单测跑在 Node 上，`node:path` 正常，所以一直是绿的、抓不到。现在换成自己写的纯 JS 路径工具 `shared/path-util.cjs`（`resolve / join / relative / dirname / basename / isInside`，Windows 大小写不敏感与 `..` 归一化都有单测），并加了两道**真的会红**的保护：单测 `renderer-node-imports.test.mjs` 禁止 `src/` 里再出现 `from 'node:...'`（4 个既有例外登记在案），自检门禁 `agentFsOk` 走真实 bundle + 真实 IPC 桥跑一遍「写 → 读 → 列目录 → 打补丁」。
2. **键盘输入把代码敲炸**：`typeScript()` 把文字直接丢给 SendKeys，而 `{ } ( ) [ ] ^ % + ~` 在 SendKeys 里是**语法字符**，HTML/JS 的花括号被当成按键组。现在短文本逐字符转义（`{`→`{{}`、`}`→`{}}`…），长文本/带换行/带元字符的一律走**剪贴板 + Ctrl+V**；原文仍 base64 传、不进 PowerShell。
3. **Agent 可能根本没跑**：对话只在 `computerUse`（电脑控制）打开时才走 Agent；关着的时候是普通聊天，模型手里没有任何工具（它却会编出「文件工具报错」这类话）。系统提示词现在写死：只有工具返回成功才算做成，工具报错要说原文。
4. **工作区会把桌面挡在外面**：默认工作区是 `D:\AileenData\data`；越界报错以前只有一句「路径越界」，现在带上**当前工作区 + 三种出路**（相对路径 / 改工作目录 / 打开完整权限）。
5. **`run_command` 的 `-e/--exec` 护栏保持不动**：`node -e`、`python -c` 这类「把代码当参数传进去」的参数在严格模式下继续拒绝（用户自己也说这条护栏不绕）；只有用户显式打开完整权限才会放行。

### 🧠 模型自主判断需不需要 Agent

- 活动卡改成**按需挂载**：只是回答问题的那种回合不再冒出一张 Agent 任务卡；第一次真的调工具（或要审批、有 warn 级提示）时才挂。
- Agent 的系统提示词新增两条硬规矩：①「只是聊天/解释/给建议就不要调用任何工具」；②「只有工具返回成功才算做成，工具报错要说出报错原文，不许把没试过说成试过但坏了」；③ 写文件一律用 `write_file`，不要用键盘模拟往记事本里敲代码。

### 🔧 顺手修的

- `agent:workspace` 的 IPC 校验规则**被注释在同一行**（`// ---- Agent ----  'agent:workspace': v.NO_ARGS,`），等于这条通道一直没走参数校验；已恢复成独立一行。
- `settings.agentDesc` 三语文案跟着更新（说明默认仍逐次确认、只有完整权限才全部取消）。
- 新增单测：`desktop-input.test.mjs`（SendKeys 转义 / 剪贴板路径）、`path-util.test.mjs`（12 项路径运算）、`renderer-node-imports.test.mjs`（禁止渲染层 import Node 内置模块）、`authorization.test.mjs` 的「完整权限」一组、`agent-executor.test.mjs` 的 fullAccess 一组、`util.test.mjs` 的 `fullAccess` 存盘。
- 验证：`npm test` **61 文件 / 930 项全过**、lint 166 文件、build 通过；真机自检（`AILEEN_SELFTEST_QUIET=1`）`agentFsOk=true`（工作区 `D:\AileenData\data`：写/读/列目录/打补丁全过、`..` 越界拦住）、`agentAuthOk=true`（`deleteAllow:allow · outsideAllow:allow · sensitiveDeny:deny · trustOnlyDelete:ask · persistFullAccess:true · card 0→0→1→0`）、`agentOk`/`dashOk`/`toggleOk` 全 true、`errors=[]`；安装版同步后同样 `agentFsOk=true` / `agentAuthOk=true`。
- 自检门禁的一处纠偏：`dashOk` 以前只量角色卡上的 `personality` 字段长度（>20），换个「人格字段很短但用内置提示词拼装」的角色就假红；现在改成「人格字段够长 **或** 内置提示词拼出来有实质内容（`promptChars > 200`）且人格仍在第一段」。

## [0.7.7] - 2026-10-26

> 这一轮全按用户反馈改：Live2D 热键「记不住」的真根因、鼠标拖边框改展台大小、模型类型的「（无）」选项、时间感知开关、人设生成室入口。

### 🖼 打开展台时**不再自动重新适配**

- 用户反馈：「别让 live2d 打开自动适配」。以前每次打开都会重新量一遍内容盒、按占比重算比例 —— 你上次调好的大小被冲掉。
- 现在：**布局（比例 + 相对位置）按模型存进设置文件**（`settings.live2dLayout.byModel`），打开时先按存档恢复（**不测量、不重算**）；只有三种情况才会重新量：① 第一次用这个模型（还没有存档）② 你点「按当前姿势适配」③ 你自己改占比 / 大小滑块 / 精细控制。
- 窗口尺寸变了也按存档比例缩放，不再重新适配。
- 新门禁 `layoutRestoreOk`：模拟一次打开，要求比例回到存档值、且**测量次数为 0**（这条才是「没有自动适配」的硬证据）。开发版与安装版都实测过：重启后 `scale` 与存档一致、`restored:true`。

### 🧠 Live2D 热键 / 部件状态「下次打开记不住」

- **两个真根因**（都不是界面问题）：
  1. 存档键里带着模型 URL，而 URL 里有本地静态服务的**随机端口**（`listen(0)`，实测 55048 / 50614 / 49276…）—— 每开一次应用就是一份新存档，所以「有时候又好像是好的」；
  2. `file://` 下的 localStorage **只在正常退出时才落盘**，强杀 / 崩溃 / 直接关机就全丢（实测：优雅退出能恢复，强杀后一条不剩）。
- 修法：状态改由**主进程写设置文件**（`settings.live2dState.byModel`，按模型分开、原子写、有数量上限），键用「相对 models/ 的稳定路径」；localStorage 退化成缓存，并会自动把带随机端口的老存档**迁移**过来（迁移完删老键）。
- 新门禁 `persistOk`：① 存档键里不能有端口 ② 模拟重开（清空内存重新 load）后状态要回来 ③ 把存档改成「带假端口的老键」也要迁移回来。开发版与安装版都过。

### 🖱 用鼠标拖边框改展台大小（保留「按当前姿势适配」）

- 工具条右下角加了一个**拖角把手**（斜线纹、`nwse-resize` 光标）：按住拖动就改窗口大小，高频移动 rAF 合并、同一时刻只发一个 IPC。
- 走的还是同一个入口 `clampOverlaySize()`，所以照样钳在「72% 屏宽 / 92% 屏高（≤1200×1280）」里、也照样不挡任务栏；原生 `resizable` 仍然关闭（会和鼠标穿透抢焦点）。
- 新门禁 `resizeHandleOk`：先把窗口缩到 420×600，拖 +110/+90，要求宽高都真的变大、且 IPC 只有 1 次（合并生效）。

### 🚫 除 LLM 外的模型类型都加「（无）」，并且默认就是它

- 语音合成（TTS）/ 语音识别（STT）/ 嵌入模型三个下拉的第一项都是 **「（无）」**，新装默认值也是它；对话 LLM 不受影响（必须有模型）。
- 选「（无）」时的行为：TTS 不出声、STT 不抢麦克风（提示「还没有选语音识别引擎」）、嵌入模型等价于关掉语义检索（退化成关键词匹配）。
- **不会动你已保存的配置**（老用户原样保留，想关就在设置里选「（无）」）。

### 🕒 设置 → 外观与常规：时间感知开关（默认开）

- 打开后会把「现在是 YYYY-MM-DD 星期X HH:MM（时段）」接在**人格之后**（仍然只是 system 第 0 段的附加内容，人格本身不动），中 / 日 / 英三种语言各一套说法。
- 关掉就完全不出现时间。
- 单测覆盖：时段按时段、三种语言、坏时间不抛错；上下文引擎层另有一条「开了要出现、关掉不能出现、人格仍是第一段」。

### 🎭 人设生成室入口修回来（就是「自动生成特定动漫角色提示词」那个）

- 功能一直在代码里（`persona-studio.js`），但**界面上没有入口**：它塞在角色编辑页一个折叠块里，内容块还带着 `hidden`，只有 `openPersonaStudio()` 能把它显示出来 —— 而那个函数只挂在已删掉的旧设置行和自检钩子上。用户看到的就是「点开什么都没有」。
- 现在：① 角色页顶部新增 **「人设生成室」** 按钮；② 编辑页里展开那个折叠块就会自动显示并渲染内容（不再需要隐藏的入口）。
- 有「已有角色（动画 / 游戏 / 小说）」模式：填角色名 + 作品 + 还原程度就能生成提示词（一直是这个功能）。


## [0.7.6] - 2026-10-25

> 这一版把展台的 Live2D 渲染层整体换掉了，补上「角色能更大、能说话动嘴、画质可调」，并把「按钮亮了模型不动」这个老问题挖到根子修掉（按 id 写参数写进的是幻影表）。下载：Setup / 便携版 / 完整源码见 Release 页。

### 🧭 这一版的重点（一句话版）

- **展台换引擎**：`oh-my-live2d` → `untitled-pixi-live2d-engine`（PixiJS v8），口型、LOD、平行动作、真实像素适配全都来了。
- **VTS 热键 / 部件真修通**：以前「按钮亮了模型不动」的根因是引擎按字符串 id 写参数会写进幻影表 —— 现在全部按下标写，`School Uniform` 实测 69 个 drawable 变化。
- **道具出框改成手动适配**：拿大道具不再自动缩放，被裁时提示一句，点「按当前姿势适配」才重算。

### 🎭 渲染引擎：oh-my-live2d → untitled-pixi-live2d-engine（PixiJS v8）

- **换引擎的动机**：旧底座是 PIXI v7 时代的 `pixi-live2d-display` 封装 —— 没有音频口型、没有平行动作、没有纹理 LOD，模型缩放还是「绝对 PIXI scale」，之前「模型占满窗口 / 手出边界 / 大小怎么调都不对」有一半是从那儿来的。
- **现在**：MIT 的 `untitled-pixi-live2d-engine`（PixiJS 8 + Cubism 2/3/4/5）——原生渲染管线、实时口型、平行动作、末帧冻结、纹理 LOD、自动高精度遮罩。
- **Cubism Core 换成官方可再分发的那份**（`src/public/cubism/live2dcubismcore.min.js`，SDK 5-r.1，`RedistributableFiles.txt` 里明确允许随应用分发）。
  ⚠️ 踩坑：SDK 5-r.5 带的是 **Core 6.0.1**，和新引擎不兼容 —— 表现是 `doDrawModel` 里每帧抛 `Cannot read properties of undefined (reading '0')`，模型完全不画。所以这里钉在 5-r.1。
- **角色按「真实像素」适配**：这个模型的画布是 6000×7501，但引擎算出来的 drawable bounds 是 18168×13724（有些网格顶点跑到很远），按包围盒适配只会把角色缩成窗口里的小点。现在先缩到整只都在窗口里，再读一帧 alpha 像素求包围盒，按包围盒放大到目标占比并居中（`measureFitBox()` + `measureRenderedBox()`）。

### 🎛 设置里新增「Live2D 精细控制」
- 角色占比（0.5~1.15）、垂直偏移、口型同步开关与幅度、自动待机动作与间隔、视线跟随、物理效果、渲染倍率（auto/1x/1.5x/2x）、帧率上限（30/60）、纹理精度、遮罩精度，一键恢复默认。
- 落盘在 `settings.live2d`（`shared/util.cjs` 做白名单与范围收敛），改完由主进程推给展台（`overlay:live2d`）**立刻生效**；只有渲染倍率/纹理精度/帧率会重建一次渲染器。
- **口型同步真的接上了**：TTS 播放链路里挂了 `AnalyserNode`，按 25Hz 把音量包络经 `overlay:mouth` 送到展台，展台在 `afterMotionUpdate` 之后覆盖 `ParamMouthOpenY`（不会被动作/表情每帧盖回去）。系统语音（`speechSynthesis`）拿不到音频流，用程序化包络兜底。
- **视线跟随**：展台窗口平时是鼠标穿透的，收不到 pointermove —— 改由主进程在穿透监控那一拍把光标坐标喂进去（`overlay:gaze`），角色眼睛跟着真实鼠标走。
- **待机动作**：按模型自己的 `Idle` 组随机播，间隔可调。

### 🔍 展台能更大了（用户反馈「显示最大值还是太小」）

- 窗口上限：40% 屏宽 / 80% 屏高（≤720×900）→ **72% / 92%（≤1200×1280）**，并且仍然整个钳进工作区、底边留 28px 不压任务栏。
- 档位从三档变四档：小 320×520 / 中 400×640 / 大 560×820 / **超大 760×1050**（都会被屏幕再钳一次）。
- 角色本身由「角色占比 × 展台面板里的微调倍率」决定（1.0 = 刚好铺满，>1 允许略微出血），默认 0.95。
- 自检新增 `overlaySizeBiggerOk`（上限确实比历史值大）与 `fitFillsOk`（按真实像素量，角色至少占一个方向 85%）。

### 🎚 VTube Studio 热键面板（不装 VTS 也能用）

- **读模型自带的 VTS 配置**：`<模型名>.vtube.json` 里的热键表（这个模型 37 个：36 个 ToggleExpression + 1 个 RemoveAllExpressions）。展台「⋯」面板里按原样列出来，**可以同时开多个**（按各自的 Blend 叠加：`Add` 在中间值上继续加，`Overwrite` 后开的赢，和 VTS 一致），`RemoveAllExpressions` 就是「全部清除」。
- 每个热键对应的 `.exp3.json` 参数在 `beforeModelUpdate` 里统一写进模型（引擎紧接着 `model.update()` 就会按它画这一帧），所以「换形态 / 换道具 / 换姿势 / 换表情」立刻生效；关掉热键时把参数还原成**关闭前记录的基线**（不是盲写 0，否则会把模型自己的姿势参数一起打平）。
- 开关状态按模型记在 `localStorage`，下次开窗口还是那套；模型目录里没有 `.vtube.json` 时整块面板隐藏。
- 实测（**引擎级**，看的是引擎画出来的东西，不是按钮亮不亮）：`School Uniform` 打开 → 69 个 drawable 的不透明度变化（校服换上了），清除 → 回到 0 个变化。

### 🧠 Live2D 兼容层重构（这才是「按钮亮了模型不动」的真根因）

> 上一节的热键/部件功能原来**只是看起来能用**：按钮会亮、参数读回来也对，但引擎根本没把那个值画出来。这次把根因挖到底并重写了整层。

- **根因一（致命）：引擎的「按 id 读写参数」写进的是幻影表。** Cubism 框架的 `getParameterIndex(parameterId)` 拿**字符串**去和内部的 CubismId 句柄比，永远不相等，于是每次 `setParameterValueById('SchoolUniform', 1)` 都落到 `_notExistParameterValues` 这张模型根本不读的表里 —— 写进去、读得回、画面永远不动。真机实测：`SchoolUniform` 按 id 写→读回 0（无效）、按下标写→1（生效）；`ParamAngleX` 按 id 写→0、按下标写→30。**部件为什么一直好使**：部件本来就只有 `setPartOpacityByIndex`。
- **根因二：参数值不能当「生效」的证据。** 引擎每帧的顺序是「动作 → `saveParameters()` → 表情/眨眼/呼吸/口型 → 物理 → 姿势 →`beforeModelUpdate` → `model.update()` → `loadParameters()`」。`loadParameters()` 会把参数**恢复成动作前那份基线**，所以在帧外读参数永远读到基线值（以前「参数 = 1 就算成功」正是被这条骗了）。真正的证据只有 `update()` 之后的 drawable 不透明度 / 部件不透明度 / 顶点。
- **修法**：新增 `src/lib/live2d/driver.js`（纯逻辑）—— 加载时建「id → 下标」表，之后**所有读写都走 `*ByIndex`**，id 不在表里就明确报 missing，绝不假装成功。
- **新增 `src/lib/live2d/vts-format.js`**（纯逻辑）：`.exp3.json` 解析（支持 `Overwrite` / `Add` / `Multiply`，未知 Blend 记警示）、多表达式按激活顺序叠加、`.vtube.json` 热键表（只有 `ToggleExpression` / `RemoveAllExpressions` 支持，其它动作**列出来并注明「暂不支持」**，不再悄悄消失）、`.cdi3.json` 部件表（去占位名、重名加序号）、表达式路径校验（拒绝绝对路径 / 盘符 / `..` 穿越）。
- **新增 `src/lib/live2d/controller.js`**（唯一状态源）：热键/部件/每帧应用/存档恢复都在这里。部件隐藏前**记下原始不透明度**，恢复时写回原值（以前一律写 1，会把本来就半透明的部件变实）；表达式关掉时把参数还原成**我们记录的基线**而不是盲写 0；状态按模型存（键 `aileen.live2d.v2.<模型URL>`，旧键自动迁移一次），换模型整块清空（缓存/激活/隐藏/基线），读配置期间若换了模型这次结果作废（异步竞态）。
- **`src/overlay.js`** 相应瘦身：只负责 UI 与钩子，参数读写全部交给 controller；4 个临时诊断钩子（`__AILEEN_L2D_DIAG` / `_SHAPE` / `_CORE_IDS` / `_IDTEST`）删除。
- **新增引擎级自检门禁**（都在真机上跑过，装过的版本也跑过）：`paramWriteOk`（按名字写 → 按下标读回新值，且确认 ById 那条路是坏的）、`expressionApplyOk`（表达式激活 → 参数变，关闭 → 回基线）、`expressionMissingOk`（引用不存在的参数必须报 missing）、`partRestoreOk`（隐藏 → 0，恢复 → **原值**）、`live2dStateOk`（存档往返一致）、`live2dLoadOk`（「加载失败」不许和「这个模型没有配置」长一个样）、`hotkeyToggleOk`（改成比对 drawable/部件指纹：开 → 至少 1 个绘制变化，清除 → 回到 0 个变化）。
- **单元测试**：`tests/unit/live2d-driver.test.mjs`（21 项）、`live2d-vts-format.test.mjs`（22 项）、`live2d-controller.test.mjs`（21 项）—— 覆盖 Blend 三种语义与叠加、missing 报错、路径穿越、重名部件、存档迁移/往返、换模型不串味、加载竞态。
- **顺手修掉的面板两个真问题**：
  - 「⋯」面板叠在工具条上面，而工具条有 268px 高 —— 以前只按 `100vh - 96px` 限高，面板会顶出窗口上沿，**上面那截永远看不到**。现在 `#ov-ui` 钳住总高、`#ov-more` 用 flex 收缩 + 内部滚动，新门禁 `panelInsideOk` 要求面板整个落在窗口里（实测 `rect=[308,16,332,444]` / 窗口 `656×752`，可滚动 1381px）。
  - 热键按钮读表达式文件是异步的，以前点完到生效之间没有任何反馈（点第二下还会重复发）。现在读文件期间按钮进 `is-loading`（禁用 + `cursor: progress` + 提示「正在读取…」），失败/不支持的按钮标 `is-bad` / `is-off` 并把原因放 `title`。

### 🧩 部件开关（换装 / 去装饰的另一条路）

- 展台「⋯」面板里新增 **「部件」** 一栏：读模型目录里的 `<模型名>.cdi3.json`，把部件的中文名（`衣服`、`校服`、`道具`、`权杖`、`头饰`…）列成开关，点一下就把该部件的不透明度压成 0（关）/ 恢复（开）。
- **这条路是真的有效**：隐藏两个「衣服」部件之后，裙子和上衣当场消失（截图核对过）。所以「换装 / 去装饰」不依赖模型的热键绑定，靠部件就能做。
- 重名部件自动加序号（这个模型有两个「衣服」→ `衣服 (1)` / `衣服 (2)`）；开关状态按模型存 `localStorage`（键 `aileen.live2d.v2.<模型URL>`，和热键共用一份存档）；右上角「全部显示」一键还原（写回每个部件**记录下来的原始不透明度**，不是一律写 1）。
- 现实限制：`校服` / `道具` / `权杖` 这些部件「显示」不出效果（它们的网格在这份模型里是空壳/被盖住），所以这个模型的换装只能靠「隐藏默认衣服」实现，没法真的换上校服。

### 🧰 道具超出画面时**手动**适配（不自动缩放）

- 用户反馈：「拿着一个超出板框的道具就会显示不完全」。实测确认：`Overhead Staff Raise` 的内容盒是 597×733、`Item Behind Back` 是 492×713，而窗口只有 656×752 —— 顶到窗口边就被裁掉。
- **根因**：角色比例是**按加载时那一个姿势**算的（`fill` 相对当时的内容盒），换姿势/拿道具之后内容盒变大，还按旧比例画就必然出血被裁。
- **更隐蔽的一层**：内容被裁的时候，像素包围盒会**等于窗口本身**（看起来「刚好铺满」），所以「量一次就知道有没有裁」这条路根本量不出来 —— 量之前必须先把模型临时缩小（`measureContentBox()` 缩到一半大小再量）。
- **最终形态（按用户要求改成手动）**：拿道具/换姿势**不会**自动改角色大小，只做两件事：
  1. 悄悄量一次有没有出框，出框了就在状态条提示一句、并把「⋯」面板 → 大小 → **「按当前姿势适配」** 按钮描成虚线强调；
  2. 用户点那个按钮才按当前姿势重算比例（180ms 过渡，`data-reduce-motion` 时直接跳），点完提示收起。
- 纯数学抽成 `src/lib/live2d/fit.js`（`fitTransform` / `overflowRatio` / `clampFill`）+ 单测 12 项。
- 门禁 `propFitOk`：逐个试道具类热键，**先证明「不点按钮真的会出框」**（`regressionProven`），**再证明打开道具时比例没被自动改**（`autoResized === false`），最后证明点了「按当前姿势适配」之后内容完整落在窗口里。开发版与安装版实测：`Overhead Staff Raise` 出框 `[58.5,0,597.5,733]` → 点按钮后 `[16.5,43.5,622.5,665.5]` 完整。


- 曾经做过「自动识别并隐藏模型自带水印」，**已按用户要求整段删除**（`src/overlay.js` 里不再有任何水印识别/压部件/压参数的代码，设置里也没有那一项）。
- 保留结论，省得以后再走一遍：这个模型的 `Part49`（`水印.psd`）/`Part50`（`水印`）是黑底，**白字画在主体人物图层 `Part20`（初音0924.psd）里**，模型层的公开 API 只能按部件隐藏 —— 黑底能去掉、字去不掉；`Watermark` 参数设 0/1 都不影响画面。

### ✅ 自检与门禁

- 新增：`overlayEngineOk`（真的跑在新引擎上、`internalModel` 挂上了）、`lipsyncOk`（灌包络 → 嘴部参数被驱动，看峰值）、`mouthIpcOk`（`overlay:mouth` 通道通）、`fineCtrlOk`（改设置 → 展台 fps/fit 跟上）、`fitFillsOk`、`overlaySizeBiggerOk`、`hotkeyListOk`（读得出热键）、`hotkeyToggleOk`（开着画面必须变、清掉必须回到 0 变化，比的是 drawable/部件指纹）。
- Live2D 兼容层门禁（见上一节）：`paramWriteOk` / `expressionApplyOk` / `expressionMissingOk` / `partRestoreOk` / `live2dStateOk` / `live2dLoadOk`；「模型没装」时一律记 `skipped:*`，CI 不会把它们当失败也不会当通过。
- `dragNoResizeOk` 的语义修正：Windows 在切换鼠标穿透时会补发一次**同尺寸**的 resize（窗口样式重建），以前按「事件数 === 0」判会假红；现在按「宽高有没有变」判。
- 删掉 `overlayMqOk`（那条断言是给 oh-my-live2d 的 matchMedia 误判打补丁的，换引擎后不再成立）。

## [0.7.5] - 2026-10-22

> 这一版没有加新的大功能，全是在 0.7.1 之后按你的反馈打磨出来的：**Agent 回到对话里**（去掉侧边控制台）、**复制好找**、**展台拖动/大小/遮挡**、**模型可以直接导 ZIP**。

### 🪟 窗口与图标

- **自绘标题栏**：主窗口改用 `titleBarStyle: 'hidden' + titleBarOverlay`，保留系统的最小化/最大化/关闭按钮，只把那条系统栏换成本应用的暖纸色（暗色主题下同步换成暖暗色）。标题栏里放应用图标、AILEEN 字样与侧栏折叠按钮，整条可拖动。
- **应用图标**：换成真实图标（窗口/任务栏图标、`build/icon.ico` 供安装包使用、桌面与开始菜单快捷方式图标由 `sync-installed.mjs` 一并更新）。图标资源放在 `src/public/`（Vite 的 `root` 是 `src`，`public` 必须跟着走，否则不会进 `dist`）。

### 🤖 Agent 回到对话里（去掉侧边控制台）

- **删掉右侧任务抽屉**（`#agent-drawer` / `#drawer-scrim` 整套）：Agent 干活的每一步直接长在对话那条消息上 —— 一张「活动卡」里显示任务、状态、轮数、执行步骤；需要确认的操作就在卡片里给风险等级、要做什么和允许/拒绝按钮；跑完之后过程自动收起，只留一行结果。
- **输入区的 Agent 按钮变成入口**：点开是从输入框上方弹出的「Agent 权限」面板 —— 启用 Agent 主开关、工作目录（选择文件夹 / 打开文件夹）、审批口径（风险操作逐个确认）、完整权限、跳过写入确认、最近的决定。主开关与设备页的「电脑控制」仍然是**同一个**函数（点一下只切一次），按钮的高亮状态两处同步。
- **任务记录看「任务」页**：顶栏的 Agent 图标与「任务进行中」提示条现在都跳到任务页；任务页展示当前任务的步骤流水与本次运行的历史任务（目标、状态、步数、时间），不再依赖某个面板的 DOM。
- **Live2D 表现接上了**：对话路径启动 run 时把状态总线交给 `agent-stage.js`，角色在干活时会做动作/表情（以前只有手动任务面板那条路接）。
- **同一份状态**：新增 `src/lib/agent-state.js` 作为 Agent 界面状态的唯一来源（纯数据、可单测），活动卡、任务页、权限面板都从它订阅；删掉了重复维护状态的 `agent-dashboard.js`。
- 自检门禁改为 `agentOk`（弹层能开能收、控件齐、活动卡与审批可见）、`panelReopenOk`（收起后还能再开）、`dashOk`（活动卡由状态驱动 + 人格保留）、`toggleOk`（开关 → 输入区按钮同步、无侧边控制台），全部加进 CI。

### 🧱 排版修复

- **设置页/设备页不再出现横向滚动条**：`.page-body`、`.settings-body` 显式 `overflow-x: hidden`；Minecraft 的端口列（数字输入框的固有宽度会把 96px 的网格列撑破）加了 `min-width: 0`。新增自检 `hScrollOk`：9 个设置分类 + 角色/记忆/任务/设备/对话页，在**宽窗口与窄窗口**各量一遍「有没有元素伸出可视区」，并加进 CI。

### 🖼 展台大小：不再「占领整个屏幕」

- **脚不再踩在任务栏上**：只把窗口钳进工作区还不够 —— 窗口底边正好贴着任务栏，角色的脚看起来就站在任务栏上。现在位置钳制额外保留 **28px 底边缝**（`OVERLAY_BOTTOM_GAP`），自检 `overlayTaskbarGapOk` 要求至少 20px。
- **改尺寸不会再重置模型**：以前窗口 `resize` 一律 `renderStage(currentModel)` —— 等于每改一次尺寸、每次跨屏 DPI 变化都把角色重新加载一遍，动作、表情、口型全断（用户报「每次移动位置模型都会重置」）。现在 `resize` 只重新对画布尺寸 + 模型位置/缩放（`syncStageSize(true)`），**模型实例不重建**；只有「手机布局 ↔ 桌面布局」这个结构分支真的变了才重建。自检 `modelKeepsStateOk` 钉住「改尺寸前后渲染次数不变」。
- **不会压到任务栏了**：窗口位置被钳进「离光标最近那块屏的工作区」，整个窗口必须落在工作区里（`clampOverlayPosition()`），保存的位置、拖动落点、改尺寸后的位置都会重新钳一次。
- **拖动时只动提示框**：以前拖一下就要让整个窗口连同 Live2D 画布跟着重绘，又卡又闪。现在按下把手会弹出一个**透明的小提示框**（虚线轮廓 + 「拖动中 · 松手放下」），只有它在跟手；展台窗口（和模型）原地不动，松手才一次性落位。提示框是 click-through 的，不会挡鼠标。
- 自检新增 `dragNoLiveMoveOk`（拖动中窗口必须原地不动）、`dragGhostOk`（提示框跟手、可见、松手后消失）与 `overlayInWorkAreaOk`（窗口不越出工作区）。
- **窗口尺寸有上限了**：之前上限是 1400×1600，在 1536×864 的屏上等于「铺满桌面」（用户报过「直接占领了整个屏幕」）。现在硬钳在 **屏宽 40% / 屏高 80%**（另有 720×900 的绝对上限），`overlayBounds()`、`resizeOverlayBy()`、`applyOverlayBounds()` 都走同一个 `clampOverlaySize()`。
- **设置里有「展台大小」了**：小 320×520 / 中 400×640 / 大 520×780 三档（新 IPC `overlay:setSize`），「重置」也改成**大小 + 位置一起回默认**（以前只挪位置）。
- **角色大小默认值回调**：库里的 `scale` 是绝对 PIXI 缩放（默认 0.1），0.45 会让模型比窗口大好几倍 —— 溢出窗口的部分被裁掉，就是「手出了边界看不见」。默认改成 0.15。
- **模型自动适配窗口**：新增 `applyModelSize()` —— 先按用户给的比例，再按模型**当前实际渲染尺寸**算一个「装得下」的上限，只缩小不放大（留 4% 余量）。模型挂上舞台的时机不固定，所以用轮询等到能测出来为止（最多 20 秒），避免冷启动时适配落空。
- **有模型就默认显示**：以前启动后下拉停在「不要使用模型」，展台一片空白（像坏了）。现在有模型就自动选第一个。

### 📦 Live2D 模型导入：直接吃 ZIP

- **「从 ZIP 导入」**：设置 →「Live2D 与展台」里新增按钮，选一个 `.zip` 就能装好模型 —— 解到 `models/<名字>/`、自动识别 `model3.json` / `model.json`（zip 里带一层同名外壳目录也行）、导入后直接选中。以前必须先把压缩包手动解压再去「选文件夹」，多一步且容易选错目录。
- 解压是用零依赖的 `shared/zip.cjs` 做的（只支持 store / deflate，遇到 ZIP64、加密、多卷直接报错而不是瞎解），并且带防穿越与防 zip bomb：条目路径不许绝对路径 / 出现 `..` / 带盘符，符号链接与 `__MACOSX`、`.DS_Store` 跳过，条目数与解压总大小有上限，失败时临时目录会被删干净、不在 `models/` 留半成品。
- 坏包也验过：没有 Live2D 配置的 zip 会被拒绝并给出原因；`model3.json` 内容不是 JSON 或没有 Cubism 特征字段同样拒绝。
- 旧入口保留（从文件夹导入 / 从 URL 加载），文案同步说明三种方式。

### 🖐 展台拖动修复

- **拖动时的尺寸失控 / 闪烁**：根因是拖动的三条路径互相干扰 ——
  1. `pointermove` 的监听器是在 `pointerdown` 里 `addEventListener` 的，**每拖一次就多一份**，拖到第三次鼠标一动就是 3 个 IPC；
  2. 每个 `pointermove` 直接发一个 `overlayDragMove`，不限并发，队列越拖越长（卡顿、松手后窗口还在飘）；
  3. 尺寸守卫把「跨屏 DPI 变化」误判成「窗口被改大」，于是 `setBounds` 拽回去，系统再改回来 —— 两边反复纠正，就是闪 + 尺寸乱跳。
- 现在：监听器只绑一次、`pointermove` 用 `requestAnimationFrame` 合并、**同一时刻只有一个拖动 IPC 在途**（在途期间只记「还有新的」这一个标记，永远只发最新位置）；主进程对重复坐标不再调 `setPosition`；尺寸守卫在拖动期间改为**登记**新尺寸（吸收 DPI 变化）而不是拽回；落盘仍存「请求尺寸」，不会逐次变胖。
- 拖动生命周期补全：`pointerup` / `pointercancel` / `lostpointercapture` 都能结束，结束即作废待发帧与排队标记，`dragEnd` 只调一次；4 秒超时兜底改成「先问渲染层还按着吗」再收尾，避免拖到一半被当成丢事件而中断。
- 回归门禁（全部进 CI）：`dragCoalesceOk`（40 个事件 → ≤4 次 IPC）、`dragPositionOk`（窗口精确跟到最新光标位置）、`dragSizeStableOk`（拖动期间宽高不动）、`dragNoResizeOk`（拖动期间 0 次 resize）、`dragEndOk`（只结束一次、无残留帧/在途请求）、`dragNoResidualOk`（松手后不再移动）、`dragListenerOnceOk`（第二次拖动 IPC 不翻倍）、`dragIgnoreRestored`（结束后恢复穿透）、`dragPersistOk`（落盘位置正确、尺寸不变胖）。自检通过注入假光标 + 渲染层真实 `PointerEvent` 驱动，可确定性复现。

### 🖱 交互修复

- **复制按钮的样式跟其他按钮统一**：不再单独高亮成一颗带文字的胶囊，而是和朗读 / 重新生成 / 删除同一套小图标按钮（常驻在消息下面，悬停更清楚）。
- **复制按钮终于好找了**：以前每条消息的操作条浮在右上角、只在悬停时淡出来（用户反馈「复制图标不在对话下面，有的时候不好找」）。现在操作条常驻在消息**下面**；代码块右上角另给一个「复制这段代码」（长回复里想复制的常常只是那段）。自检 `copyUiOk`（存在、在正文下面、常驻可见、`elementFromPoint` 点得到）。
- **电脑控制开关能关掉了**：原来右侧抽屉的遮罩是整页 `display:block` 的透明层，抽屉一打开就盖住设备页，点开关实际点在遮罩上（看起来「打开了就关不掉」）。抽屉与遮罩已整体移除，自检直接断言「页面里没有侧边控制台」+ 开关点得动。
- **强调色即时生效**：选颜色时先同步本地缓存再落盘，选中环与主色当帧就变（之前要等一次 IPC，看起来慢一拍）。
- **复制不再失败**：改走主进程的 `clipboard:write`（渲染层 `navigator.clipboard` 在 `file://` / 无焦点时会直接拒绝），并保留浏览器 API 与 `execCommand` 两级兜底。
- 自检新增 `colorInstantOk`、`copyOk`、`toggleDetail.btnClickable` 并加进 CI 门禁。

## [0.7.1] - 2026-10-21

> 目标：用户交代任务后，Agent 能在**授权范围内**自主规划、持续执行、检查结果并恢复失败，只在需要决策或高风险操作时请求确认；同时把「陪伴」和「助手」两条线统一到同一个产品里 —— **Agent 干活时 Live2D 展台不再被替换**。
>
> 后半程按《AILEEN UI 彻底重构任务书》推倒重做了界面：主窗口不再常驻 Live2D 右栏，改成「左侧导航 + 单页内容 + 设置中心」，角色只活在独立的透明展台窗口里。

### 🎛 UI 彻底重构：新的信息架构

- **主窗口 = 左侧导航（244px，可折叠成 72px）+ 单页内容**：对话 / 角色 / 记忆与知识库 / 任务 / 设备与扩展，底部固定「设置」；顶部主操作从「新建角色」改成「新建对话」。侧栏只列最近使用的 6 个角色，完整角色库在「角色」页。
- **主窗口不再渲染 Live2D**：删除右侧常驻展台、舞台折叠把手、切换模型的舞台条。角色只显示在独立透明展台窗口里，`src/lib/stage.js` 退化为「模型数据 + 模型管理 + 给展台下命令」，真正渲染仍在 `overlay`。
- **设置中心是有分类的页面**，不再是十来个互相割裂的大弹窗：外观与常规 / 角色与陪伴 / 模型与连接 / 语音与实时交流 / Live2D 与展台 / 记忆与知识库 / Agent 与安全 / 设备与扩展 / 高级与诊断。旧表单字段 id 全部保留，保存语义与密钥规则不变；保存后留在原地并显示「已保存」。
- **角色编辑变成独立视图**：顶部返回 + 导出/删除/取消/保存，左侧预览（头像、模型与声音摘要、一句灵感 + 生成），右侧分段表单（基本资料 / 个性与背景 / 模型与声音 / 高级提示词）。人设生成室作为编辑页里的可折叠工具，生成的是草稿，不直接覆盖已写内容。
- **对话页**：顶栏只留「实时语音 / 悬浮展台 / 更多」；朗读、重新生成、复制整段、清空收进「更多」菜单；停止只在生成期间出现在输入区。消息区最大阅读宽度 860px，助手消息是正文排版（不再整块深色气泡），用户消息是浅玫瑰底色；连续多条回复只在第一条显示头像。
- **任务中心**：当前任务卡（目标、状态、工作区、步骤）+ 本次运行的历史任务；任务详情仍是覆盖式抽屉，不挤压对话，也不碰展台。
- **设备与扩展页**：电脑控制开关、Minecraft（连接/跟随/手动方向/聊天）、国际象棋（棋盘、难度、执手、悔棋、认输、翻转）都在页面里，不再各自弹窗；设置页只做入口说明，避免同一个开关出现两处。

### 🎨 设计系统（一套令牌，浅色默认）

- 新建 `src/styles/tokens.css / base.css / layout.css / pages.css`，`styles.css` 只做入口 `@import`。清掉了旧版重复的 `:root`、`#app`、侧栏与聊天覆盖规则 —— 要改组件就去它那一层改，不再文件末尾追加覆盖块。
- 视觉：暖纸底 `#F6F3F0` + 玫瑰强调 `#C87898` + 灰紫中性 + 鼠尾草绿状态色；**默认浅色**，另有暖暗色（`#211E23` 系）与跟随系统。主色只用于主按钮、选中态与焦点环，不再出现粉紫渐变主按钮、霓虹蓝、纯黑底或厚重玻璃拟态。
- 强调色四选一（玫瑰 / 鼠尾草 / 薰衣草 / 琥珀）+ 自定义两个颜色；减少动效开关会同时关掉位移动画并尊重 `prefers-reduced-motion`。
- 排版：14–15px 正文、1.72 行高、22–26px 页面标题；圆角 8/12/16 三档；阴影只保留两级柔和投影；按钮、输入框、分段控件、开关、徽章统一到 base 层的一套组件。
- 图标：`src/lib/icons.js` 扩到 60+ 个线性图标（新增 `arrowLeft` / `panelLeft` 等），导航、设置、按钮、消息操作、设备页全部用图标，不再有 Emoji 当正式图标。

### 🪟 展台（独立窗口）重做

- 新的暖色半透明胶囊工具条：小聊天 / 语音 / 动作表情 / 缩小 / 放大 / 鼠标交互 / 打开主窗口 / 拖动 / 隐藏；状态提示移到窗口下缘（不再压在角色脸上），无模型时只显示一句居中的导入提示。
- 小聊天面板沿用同一段会话（主窗口是唯一所有者），最多 340×360，靠边显示；「在主窗口中继续」按钮在面板底部。
- 展台跟随主窗口的**主题模式与减少动效**（主进程在 `overlay:getState` 里带上 `appearance`），不再是永远的黑玻璃。
- 主窗口可以把动作 / 表情 / 缩放推给展台（`overlay:session` 新增 `motion` / `expression` / `scale` 三种消息），角色回复里的动作标记仍然生效。
- 设置 →「Live2D 与展台」新增「动作与表情」：按当前模型 `model3.json / model.json` 里**真实定义**的 Motions / Expressions 生成可点列表，点一下即在展台上试演；模型没定义时给明确说明，不摆空按钮。

### 🧪 测试与门禁（同步重构）

- `npm test` **50 文件 / 774 项**、`lint` 146 文件、build 通过。
- 自检重写为「新界面」语义：设置分类切换、主题模式切换与取消还原、设备页 Minecraft / 棋盘、主导航（`pageNavOk`）、主窗口无展台容器（`mainWindowHasNoStage`）、抽屉滑入/滑出、电脑控制开关与「关掉后抽屉收起」、角色编辑页打开与回填、侧栏折叠、角色页搜索过滤。
- 自检不再把用户的主题/语言偏好改掉：主题与语言测试结束后会**切回原来的设置**。
- 新增 `AILEEN_SELFTEST_SHOT` 可截页面：`settings / characters / memory / tasks / devices / char / persona / agent / llm / tts / stt / embed / theme / model / perform`。
- CI 门禁更新：新增 `themeModeOk` / `pageNavOk` / `mainWindowHasNoStage`，旧的「展台让位」「Agent 模式转蓝」断言按新设计删除或改写。

### 🤖 Agent：授权模式（逐项 / 批量 / 完全信任）

- 新增 `src/agent/authorization.js`（纯函数，36 项单测）：三种模式 + **范围**（工作区 / 工具白名单）+ **有效期**（信任 30 分钟，上限 8 小时；默认只对当前任务生效）+ **撤销**。
- **风险等级不会被降级**：信任模式默认只去掉 MEDIUM 的逐次打断，HIGH 仍需显式打开 `allowHighRisk` 才自动执行。
- **永远单独确认**：不可逆工具（delete_path / git_push / package_install / shell）、危险命令参数（复用 executor 的 `checkCommand`）、敏感目标（凭据 / 浏览器数据 / settings.json）、超出授权范围的调用。
- **批量确认**：一轮里多个待批准调用汇总成一张清单（工具、内容、目标、风险、是否不可逆），支持整批批准 / 拒绝与逐项勾选；批准绑定**操作指纹**（工具+参数+风险），参数或目标变了必须重新批准。
- 界面：主窗口右侧抽屉里的审批模式选择、当前模式徽章（撤销/过期会显示）、一键「恢复最安全模式」、批量清单与「继续」。

### 🤖 Agent：任务预算、检查点与断点续跑

- 「单次段轮数」与「任务总预算」彻底分离（`maxRounds` / `roundBudget`，默认 20 / 60，硬上限 400）。
- 预算用尽**既不是失败也不是完成**：写检查点 → `paused`（`pauseReason: 'budget'`）→ 抽屉上出现「继续」，用检查点**重开一次 run** 续跑（同一个 run 里硬续会把对话一直挂住，用户就没法再说话了）。已完成的调用按指纹跳过，不重复执行。
- 检查点记录：任务目标、已完成步骤、错误、下一步计划、已花预算与段数；续跑时以一条普通 user 消息注入摘要（**不碰 system**，人格仍是第一段）。

### 🤖 Agent：失败恢复、步骤校验与只读并行

- 只读工具失败有限次自动重试（0~3，默认 1；写操作不重试，避免重复副作用），每次重试发 `tool_retry` 事件。
- 写文件 / 打补丁后**读回校验**：读不到刚写的内容就记 `STEP_UNVERIFIED` 并在工具结果里提示模型，但不判整体失败。
- 同轮连续的「只读 + 已放行」调用受控并行（上限 3），回填给模型的 tool 消息**顺序不变**。

### 🖥 UI：Agent 抽屉，展台不再被替换

- Agent 任务面板从「弹窗 + 抢展台的 Dashboard」合并成主窗口右侧的可收起**抽屉**；用户手动打开时会被钉住，不会被模式同步又收回去。
- `applyPanelVisibility` 只切抽屉，**绝不碰展台**；自检断言从「展台必须让位」反转为「展台必须可见」。

### 🪟 UI：展台可独立交互

- 展台新增小聊天面板（最近消息 + 输入 + 发送）、语音开关、动作/表情/模型/尺寸面板、「打开主窗口」，以及顶部状态提示（聆听/思考/执行/等待确认/完成/出错）。
- 双窗口共享同一段会话：主窗口是唯一所有者，`src/lib/session-coordinator.js` 负责广播与转交；发送统一走 `send()`，`state.busy` 天然拦重复请求。
- 热区改为整个悬浮 UI 容器：收起时只有工具条那么大，打开面板才会变大。

### 🎨 设计令牌

- `styles.css` 补齐颜色分级、间距、字号、圆角、阴影、动效与 `prefers-reduced-motion`；抽屉/徽章/批量清单/展台面板统一引用令牌。

### 🎨 设置中心与界面细节

- 设置入口整理成**统一设置中心**（8 组：角色与陪伴 / 展台与外观 / 模型与智能 / 语音与实时交流 / 记忆与知识库 / Agent 与权限 / 设备与扩展 / 通用）。每一行打开的还是原来那个设置页 —— **没有删任何选项**，只是把入口收拢并按组显示当前值（角色名 / 审批模式 / 电脑控制状态）。
- 对话区排版与通用细节：消息间距/圆角/行高、Markdown（引用/表格/代码/列表）、细滚动条、`focus-visible` 键盘焦点环、消息入场动效（尊重减少动态效果）、禁用态与空状态。
- 新增 `src/lib/icons.js`：一组线性内联 SVG 图标（1.6 描边、继承 currentColor、零图片资源）。
  这一版把它铺满了整个界面 —— 设置中心的每一行、每个设置页标题、取模型/测连通/导入/刷新/复制/导出这类
  按钮、对话消息的朗读/复制/重新生成/删除、角色卡徽章、模型列表、联机状态（生命/饥饿）、
  以及整个展台工具条与悬浮面板。**菜单和设置页里的 Emoji 点缀全部清掉了**：不同系统上 Emoji 的
  字形/基线/颜色都不一致，看起来像随手拼的。
- 人设生成室的原型卡不再用 30 个 Emoji 当图标，改成**本地化名字首字的圆形徽章**（「傲」/「ツ」/「T」）——
  三种语言下都成立，也不用为 30 个原型维护 30 个风格不一的图形。
- 顺手补掉了两处写死的中文：展台闲置气泡（`stage.tip1..3`）与 URL 模型的「移除」按钮（`model.removeUrl`），
  联机状态里的「坐标」也改走 `mc.pos` —— 三语现在都能翻。
- 电脑控制的开关改成**先切本地缓存再落盘**：点下去界面立刻变，不用等 IPC 往返；落盘失败会回滚并提示。
- **Agent 检查点落盘**：`src/main/storage/checkpoint-store.cjs` + IPC `agent:checkpoint` → `<userData>/agent/checkpoint.json`（原子写、只留最近一次、坏文件当没有）。预算用尽时写盘，正常完成时清掉，启动时读回 —— 关掉应用之后也能继续上次的任务。

### 🧪 测试

- 新增 `tests/unit/agent/authorization.test.mjs`（36 项）、`tests/integration/agent-authorization.test.mjs`（10 项）、`tests/unit/checkpoint-store.test.mjs`（8 项）：批量审批、逐项拒绝、参数变化重新审批、信任模式启停与撤销、不可逆/高危命令仍要问、只读并行、失败重试、步骤校验、检查点落盘往返。
- 运行 `runtime` 的轮数用例改成「预算用尽 → 暂停 → 用检查点续跑」。
- 合计 **774 项 / 50 文件**；新增自检开关 `AILEEN_SELFTEST_QUIET=1`（不抢前台）、`AILEEN_SELFTEST_OVERLAY_PANEL=chat|more`（截图核对悬浮面板）；新增门禁 `checkpointOk`（检查点真机往返）。
- 新增 `tests/unit/icons.test.mjs`（8 项）：HTML 里写下的每个 `data-icon` 都必须在图标集里有真图形（名字写错不会报错，只会静默画出一个空按钮），并钉住「只替换纯图标占位、不吞可读文字」这条规则。

## [0.7.0] - 2026-10-06

> 这一版是「让它真的能动手」，外加一轮彻底的工程收尾。**协议也从 MIT 换成了 PolyForm Noncommercial 1.0.0** —— 原因写在最下面。

### 🤖 Agent：Chat 是入口，Agent 只是能力

- 侧栏多了 **🖥 电脑控制** 开关。打开之后，**你还是在普通聊天框里跟角色说话**，没有另开一个「控制电脑聊天窗」。
- 流程是：`普通对话 → Agent 判断 → 工具调用 → 权限确认 → 执行 → 结果 → 继续对话`。
- 它现在能：读写文件、跑白名单命令、查 git、读屏幕、动鼠标、敲键盘、开程序、切窗口。
- 干完活之后，**用它自己的语气**回来汇报，不是「Task completed successfully.」。为此专门有一条硬性检查：系统提示词的第一段**永远是角色卡**，人格不在第一段就直接中止本次运行 —— 不允许它在拿到工具之后悄悄变成通用编程助手。

### 🖥 Agent Control Dashboard

- 它干活时，右侧 Live2D 展台**让位**给控制仪表板：任务、当前操作、带时间戳的操作日志、每一次工具调用、截图、以及批准按钮。
- 打开开关的**那一刻**界面就会转蓝并切到仪表板，不用等发消息；关掉立刻还原。正在干活时关开关不会把面板抽走（不然你就看不到进度了）。
- **工具日志不进聊天气泡** —— 聊天负责「你和它说话」，仪表板负责「它到底在干嘛」。

### 🔐 电脑控制的安全边界

- 三档风险：看窗口/截图是 LOW（自动放行）；写文件/打补丁/commit 是 MEDIUM（默认问一次）；**动鼠标、敲键盘、跑命令、开程序一律 HIGH，每次都问，而且这个「必须问」在设置里关不掉**。
- 命令走白名单 + 参数黑名单，**绝不经过 shell 解析**；坐标收敛、按键白名单、文本走 base64 传参。
- 敏感文件（`~/.ssh`、浏览器数据、`.npmrc`、settings.json 等）即使在工作区内也读不了 —— 否则它就能读到你的 API Key。

### 🧹 工程收尾（P2）

- **所有 Renderer → Main 的 IPC 都做参数校验**（`shared/ipc-validate.cjs` + `shared/ipc-schemas.cjs`）。发送方鉴权解决「是谁在调」，这一层解决「调的时候给了什么」。没登记规则的通道会被**显式拒绝**，不会默认放行。
  - 顺手修掉两个真问题：`agent:input` 的按键只校验了长度（能塞进 `rm -rf /`）；多传参数被静默忽略（`overlay:dragStart` 多塞一个 payload 照样执行）。
- **自检从生产代码里搬走**：`main.js` 里那 781 行断言移到 `src/main/self-test.cjs`，依赖注入。`main.js` **2058 → 1267 行**。
- 本地静态文件服务抽成 `src/main/server/static-server.cjs`，顺手补上 HEAD 请求支持。
- `tests/` 按「测什么」分类：`unit/`（纯逻辑）、`integration/`（要临时目录/子进程）、`e2e/`（由真机自检承担）、`fixtures/`。

### 🧠 长期记忆与知识库

- 角色开始**记得你**：聊过的事会被抽成记忆存进 `<数据目录>/memory`，下次对话按「相关性 + 重要度 + 新鲜度」自动带回来，不用你重复交代。记忆可以按角色分开存，也可以所有角色共用一份。
- **知识库**：把 txt / md / html / json / pdf 丢进去，它分块存好，回答时把最相关的几段带进上下文。解析是零依赖的（没有引任何 PDF 库）。
- 两者共用同一套**向量数学**（`shared/embeddings.cjs`）：分词、本地 512 维哈希向量、余弦、关键词分，全部本地算。**没有嵌入模型也能用**，检索退化成关键词匹配。
- 数据仍是你的：记忆与知识库只落在本机数据目录里，走 `store:fs` 这条 IPC，**只允许写 `<数据目录>/memory` 和 `/knowledge` 两个根**，写入是「先写临时文件再改名」的原子写，断电不会留下半个 JSON。

### 🔎 Context Engine：一套统一的上下文层

- 系统提示词、角色卡、对话历史、长期记忆、知识库、Agent 状态、工具结果**同层装配**，按 token 预算裁剪；角色卡在**第 0 段**，是硬校验（`assertPersonaPreserved` / `assertPersonaFirst`）。
- 工具结果只能以 `tool` 消息的形式进来 —— 结构上就**不可能**覆盖人格。
- 普通聊天和电脑控制走的是**同一个** `createContextEngine()` 实例，不是两套提示词。

### 🧬 嵌入模型设置

- 设置菜单新增 **🧠 记忆与知识库**：供应商（OpenAI / 硅基流动 / 阿里云百炼 / 智谱 / Ollama / 自定义）、自定义地址、模型名、一键「⚡ 获取模型」、「🔌 测试」，以及记忆是否按角色分开、记忆 / 知识库的 token 预算。
- Key 与 LLM 那套待遇完全一致：**渲染层永远只看到空字符串 + `apiKeySet` 标记**，真正的向量请求由主进程代发（`embedding:embed`）。关掉嵌入不会关掉记忆。

### 🐛 顺手修掉的真问题

- **设置被写进源码目录、打包后根本存不住**：`settingsStore` 在模块加载期就把 `settingsFile` 按值存了下来，而数据路径要到窗口就绪才赋值 —— 打包后那是 app.asar 里的路径，保存设置必然失败；开发时则把带 API Key 的设置悄悄写进了仓库目录。现在数据路径在模块加载期就钉死。
- **悬浮展台不再鼠标穿透**：热区上报发的是 `{x, y, w, h}`，而新加的 IPC 校验规则写成了 `{x, y, width, height}` —— 每条上报都被拒，热区永远是 null，展台会挡住整个桌面，界面却一声不响。
- **渲染层白屏**：`src/memory/` 与 `src/knowledge/` 里用了 `createRequire` 引 CommonJS，Vite 会把它换成浏览器 stub，整个 bundle 在**加载期**就抛错（单测、lint、build 全绿，只有真机自检才看得见）。
- **渲染层的远端嵌入永远走不到**：`createEmbedder` 要求 `cfg.apiKey`，而渲染层拿不到密钥（密钥只在主进程）—— 于是「嵌入模型设置」看着一切正常，检索却静默退化成本地词频向量。
- **打包白名单漏了 `src/main/**/*`**：main.js 要 require 自检 / 静态服务 / 设置存储三份 `.cjs`，打包版一启动就失败。
- 记忆库首次运行被误判成「损坏」（IPC 桥的「文件不存在」没带 `ENOENT` 语义）；`node -e` / `--exec=` 没进命令黑名单；Agent 按键只校验了长度；多传的 IPC 参数被静默忽略。

### 🧪 测试

- 单测 **710 项 / 46 文件**（含 `src/memory/` 90 项、`src/context/` 25 项、Agent 全链路、IPC 载荷契约、宿主代发嵌入）。
- 新增 **Agent 全链路测试**：状态机、权限三档、工具契约、workspace 越界、executor 超时取消、整轮循环、审批、取消、电脑控制的脚本生成与白名单。
- 真机自检（跑真实 Electron，不是 jsdom）的门禁扩展到：Agent 面板、控制仪表板与**人格保留**、电脑控制开关的即时行为、悬浮展台热区与穿透、**记忆库真机往返**（写盘 → 换一个全新引擎读回 → 检索命中 → 删除）、嵌入设置页排版、以及「设置必须落在数据目录而不是源码目录」。

### 📄 协议变更：MIT → PolyForm Noncommercial 1.0.0

- 个人使用、学习、爱好项目、学校、公益组织 —— 这些**照旧**，想怎么用怎么用。
- **不能拿它去卖，也不能在上面做商业产品**。想做的话先来谈。
- 换协议之前已经拿到副本的人，那份副本仍然按 MIT 算 —— 协议不追溯。
- 第三方依赖各自照旧：mineflayer、js-chess-engine、oh-my-live2d、DOMPurify 等仍是它们的原协议（多为 MIT），这一点没有变。

## [0.6.6] - 2026-10-01

> 本来想叫 0.6.5.1，但四段版本号不是合法 semver，electron-builder 会直接拒绝（`Invalid version`），所以按语义化发成 0.6.6。

### 修掉「聊天界面不能上下滚动」
- 消息一多，整个聊天区会被撑到窗口外面，然后被 `body { overflow: hidden }` 裁掉 —— **既没有滚动条，也滚不动**。
- 根因是两条 CSS 叠在一起：`#app` 是 grid 却没有约束行高（默认 `auto`，会被内容撑高），而 flex 子项默认 `min-height: auto`（不肯缩到内容以下）。现在行高钉成 `minmax(0, 1fr)`，并给 `#chat-panel` / `.messages` / `.char-list` / `#sidebar` / `#stage-panel` 明确的 `min-height: 0`。侧栏的角色列表和舞台面板本来就是同一个毛病，一起修了。
- 新增门禁：**消息区必须真的能滚** —— 内容撑高后 `clientHeight` 仍要小于窗口高度，并且 `scrollTop` 真的能上下移动。只检查有没有写 `overflow-y: auto` 是不够的。

### 模型删除改成「移到回收站」
- 之前用的是 `fs.rmSync`，**彻底删除**，删错了就真找不回来。现在走系统回收站，反悔了可以从回收站捞回来。
- 校验也更严：必须正好是「当前模型列表里某个模型的顶层目录」才算数，不再是「看起来像模型」就可以删。
- 新增门禁：删除相关的测试跑完之后，**用户自己的模型必须一个不少**（这条是刻意加的回归断言）。
## [0.6.5] - 2026-10-01

> 这一版把两次**没有公开发布**的工作一起发了（当时用的版本号是 0.7.0 / 0.8.0，都只在本机验证过）。所以下面这一整段都属于 0.6.5。

### 展台：模型终于画得出来了
- 真机截图确认：桌面悬浮展台以前是**一片空白**，只有右下角工具条。三个原因叠在一起，少修一个都不行：
  1. **被当成手机**。oh-my-live2d 判断设备用的是 `matchMedia("screen and (max-width: 768px)")` —— 那是**窗口宽度**，不是屏幕宽度。展台窗口天生只有 400~600px，于是永远走「手机分支」；而手机分支下 `mobileDisplay` 默认 false，会**直接跳过整个模型加载**（`stageChildren` 一直是 0）。
  2. **舞台样式被滑入动画抹掉**。库在「滑入」动画里重写舞台元素的内联样式，把定位和尺寸整个清掉，舞台元素塌成 20 来像素高。
  3. **画布绘制缓冲是 0×0**。库创建 Pixi 应用时舞台元素还没插进文档，量到的是 0；而且它之后只在 window resize 时才重新量。
- 修法：展台和主界面一律声明 `mobileDisplay: true` 并同时给 `mobileStageStyle`；用 CSS `!important` 把舞台钉在容器里（内联样式盖不过它）；挂载完成后主动让渲染器重新量一次尺寸。
- 顺带保护主界面：**窗口被拖窄到 768px 以下时模型同样会消失**，现在不会了。
- 新增断言：**直接读 Pixi 的帧缓冲**，确认真有像素被画出来（`stageChildren > 0` 且帧缓冲非空）。只看 canvas 存不存在是不够的 —— 这正是之前一直漏掉它的原因。

### README：把「灵感 / 致敬」写反了
- 之前写的是「致敬 Neuro-sama，灵感来自 Airi」——正好反了。现在是**灵感来自 Neuro-sama，致敬 moeru-ai/Airi**，三语同步，致谢段落的措辞也跟着理顺了。

### F11 全屏
- 视图菜单里本来就有「全屏」，但 Electron 的 `togglefullscreen` 角色**默认不绑快捷键**，所以按 F11 没反应。现在显式绑上，并在「关于」里注明。
- 新增断言：菜单里必须真的挂着 F11，且窗口全屏开关本身有效。

### 人设生成室（设置 → ✨ 人设生成）
- 自动生成不再只藏在角色编辑器里：设置菜单多了独立一页，**先选原型、再锁定**。
- 原型库：**10 种性格原型**（傲娇 / 冷淡寡言 / 温柔 / 元气 / 毒舌 / 知性 / 神秘 / 腹黑 / 忠犬 / 天然呆）+ **10 种身份原型**（学生 / 学姐 / 老师 / 侦探 / 骑士 / 图书管理员 / 咖啡店员 / 偶像 / 工程师 / 精灵妖怪）。每条都带一句**怎么演**的具体约束 —— 说话方式、距离感、典型矛盾 —— 而且三语各自成篇，不是互相直译。
- **锁定不是个摆设**：锁上走硬约束口径（「每一句台词都要经得起对照，写成通用的助手就算失败」），不锁走参考口径（「可以借鉴，也可以另走一路」）。两套话术完全不同，单测锁死。
- 还能指定名字 / 性别 / 年龄 / 其它要求，这些都是硬性指定。
- 真机验证：锁定「傲娇 + 图书管理员」，出来的人句句在原型上（关心一律伪装成嫌弃、绝不承认）；锁定「冷淡 + 侦探」并指定名字，名字被严格遵守。
- 新增断言：设置入口能开、原型能选、**锁定真的改变了发给模型的提示词**（而不只是界面上有个勾）。

### 已有角色：说出名字，它替你写卡
- 人设生成室多了「**已有角色**」模式：填上角色名（和作品名，用来区分同名角色），它会把你确实知道的性格、经历、说话方式、口头禅、称呼习惯整理成一张能直接用的角色卡 —— 不用你自己去描述 TA 是什么人。
- 这不是「换个说法让它编」：两种模式用的是**两份完全不同的提示词**。第一版我偷懒共用了「创造一个角色」的底稿，结果输入「凉宫春日」，它给我编了一个退休潜水员出来 —— 底稿里写着「创造」，模型就照字面执行。现在已有角色模式从头到尾是「回忆 + 整理」的口径。
- **不认识就说不认识**：提示词明确要求，如果它其实不了解这个角色，只回 `{"unknown": true}`，界面上会提示「加上作品名或原名写法再试，或者切回原创角色」。宁可失败，也不要一张只是名字相同的通用卡 —— 那比失败更糟。
- 还有「忠实度」：严格照搬原作 / 以原作为准但可以适度演绎。
- 真机验证：输入「凉宫春日」，出来的卡认得 SOS 团，认得阿虚 / 实玖琉 / 古泉 / 长门，还把「曾经以为自己是特别的人」那段经历写了进去；输入一个不存在的角色名，它老实回了不认识。

### 对话者的身份（你是 TA 的谁）
- 生成角色卡时可以指定**你和 TA 的关系** —— 朋友 / 挚友 / 恋人 / 伴侣 / 家人 / 对手 / 师父 / 搭档 / 刚认识的人 —— 还能写上希望 TA 怎么称呼你。
- 这层关系是**硬约束**，而且每种关系都带自己的语气约束（恋人会撒娇也会吃醋、师父会挑毛病但不会放手、对手嘴上不认输），不是换个标签了事。
- 真机验证：同样是「凉宫春日」，「朋友」和「恋人 + 称呼『阿虚』」出来的是两张不同的卡 —— 后者把「使唤阿虚使唤得最顺手、嘴上从不承认在意他」写进了性格，开场白第一句就是「阿虚，你迟到了整整七分钟！」。
- 关系会写进角色卡本体，所以之后聊天、Minecraft、下棋沿用同一层设定，不会各说各的。
### 提示词改成 500~1000 字的完整设定
- 生成的 `personality` 不再是三五句话，而是**一段 500~1000 字的角色扮演提示词**，分段写清：身份与处境 / 性格与思维方式 / 说话方式（句子长短、口癖、常用词、绝对不会说的话）/ 称呼与距离感 / 喜欢与讨厌与雷区 / 行为准则 / 情绪反应模式。
- 字段上限跟着从 1200 放到 2500，生成额度起步从 2048 提到 4096 —— 不然好不容易写出来的东西会被我们自己截断，那其实是「乱写」的另一种形态。
- 真机实测：原创（傲娇 + 图书管理员 + 恋人）956 字；已有角色（凉宫春日）967 字，而且分段是它自己组织的。

### 可以删掉 Live2D 模型了
- 设置 → 🎀 Live2D 模型设置 里多了**磁盘上的模型列表**，每一项都能整个删掉（以前只能移除 URL 模型，本地模型删不掉）。
- 这是唯一会真删用户文件的接口，所以路径校验写得很死：只接受 `models/` 底下第一层目录名，`..` / `../characters` / 绝对路径一律拒绝，而且必须确认那个文件夹里真的有模型文件才动手；界面上还会再确认一次，并告诉你现在有几张角色卡在用它。
- 这条路径校验本身也进了门禁：越界路径必须全部被拒，临时模型目录必须真的被删掉，角色卡目录必须原封不动。

### 可以选择不使用模型
- 模型下拉框多了**「不使用模型」**这一档 —— 它不是「还没选」，是明确的一档：选它舞台就真的空掉，桌面展台也一起清空，只留一个会说会看的伙伴。
- 顺手修掉一个「切回来就失效」的 bug：从「不使用模型」切回某个模型时舞台上什么都不发生 —— 因为那条路上 oml2d 实例已经是 null，只调 `loadModelByIndex` 不会重建舞台。这个 bug 是写自检断言时撞出来的。
### 生成失败不再只会说「再试一次」
- 真机跑出来的两种失败，其实都只是**额度不够**：思考吃光预算（一个字没写），或者写太多导致 **JSON 被截断**（括号没闭合，解析必然失败）。
- 现在两种都会自动加大额度重来一次（封顶 8192），用户看到的仍然只是「一次生成」。只有解析不出来又**不是**截断的（模型真在说废话）才直接报错。
- 两个入口（编辑器里的快捷生成、设置里的人设生成室）共用同一条生成通道，逻辑只有一份，不会各修各的。
### 人设生成与推理模型修复（最早做的那一批）

> 这段原本是 0.7.0，当时没有公开发布；本版所有内容都建在它上面。

### 自动生成人设
- 新建角色时多了一行**种子**输入框和一颗 **✨ 生成**：随手写几个词（「冷淡的图书馆管理员，说话很短」），让模型把这几个词长成一张完整的角色卡 —— 名字、简介、性格、开场白、对话示例一次填好。
- **生成的是草稿，不是成品。** 结果直接落在原有的输入框里，每个字都可以接着改；生成不会覆盖你已经手写过的内容（会先问一句），也不会替你点保存。写人设这件事，最后一下永远在你手里。
- 种子留空也能生成 —— 那就不给方向，让它自由发挥，适合「随便来一个」的时候。
- 解析是**容错**的，不是「JSON 必须完美」：模型爱在 JSON 外面包一层 ``` 代码块、爱在前后写「好的，这是为你设计的角色：」、爱在字符串里带大括号，这些都能正确取出对象（花括号配对扫描会跳过字符串和转义符）；字段多给、类型不对、长度超标的一律丢掉或截断，坏一条不会带坏整张卡。
- 生成失败会明确告诉你失败在哪（没配密钥会直接把你带到设置页），不会静默什么都不发生。

### 修掉「空气泡」：推理模型 × max_tokens
- 起因是实测自动生成人设时发现的：用推理模型（`deepseek-reasoner` / `deepseek-v4-flash` 这类）时，**`max_tokens` 是「思考 + 回答」的总预算**。思考把预算吃光时，`finish_reason` 是 `length` 而正文一个字都没有 —— 老代码会安静地返回空串，界面留一个空气泡，用户完全不知道出了什么事。
- 现在**一个字都没写出来就报错**，而且把原因和怎么改说清楚（「模型把这次的输出额度全用在思考上了……去把最大输出 Token 调大一点」）。流里带 error、模型什么都没返回，也各有各的说法，不再是一句笼统的失败。**有正文的截断不算失败** —— 只在什么都没写出来时才报。
- 顺带把**思考过程接住**了：推理模型会先想几秒才开口，这段时间以前界面完全不动，看着像卡死；现在会显示「正在思考」。思考增量单独走，绝不会混进正文。
- 自动生成人设多做两件事：**起步额度单独放宽到 2048**（只影响这一次生成，不动用户自己设的聊天上限），万一还是被思考吃光，就**翻倍重试一次**（封顶 8192）。用户看到的仍然只是「一次生成」，不需要自己去搞明白 max_tokens 是什么。
- 为什么非得这样：同一句提示词，模型有时想 600 字就动笔，有时想 2600 字还没开口（真机反复实测）。固定额度就是赌运气，重试阶梯才是稳的。
- 新增 5 项 SSE 单测（思考增量不进正文、思考吃光额度必须抛错并带上 code、有正文的截断不算失败、流内 error、空响应）+ 6 项额度阶梯单测；并在 CI 之前先用真机跑通了「中文种子 / 留空随机灵感」两条完整链路。

### 自检
- 新增断言：**人设解析器 + 回填**必须真的可用 —— 用一段带代码块包装、带前后话术、带多余字段和超长值的假响应喂进解析器，再验证六个输入框被逐字填对。解析或回填任一环坏掉，CI 直接红。
## [0.6.0] - 2026-09-24

### 对话内核
- **上下文不再被截断丢弃**：以前是 `state.messages.slice(-12)`，更早的内容直接扔掉，角色会突然「失忆」。现在保留最近 8 轮原文，更早的部分压成一条摘要放在上下文最前面；同一段前缀只总结一次（有缓存，不会每轮都多花一次调用）。
- **给用户消息加时间锚点**：用户消息前面带 `[2026-09-24 10:31] `，模型对「多久以前」有概念。**只给用户加，不给助手加** —— 给助手也加的话模型会照着学，回复开头会自己带上时间戳。
- **新增流式标记解析器**（`src/lib/marker-parser.js`）：模型可以在回复里写 `<|motion:动作名|>` / `<|expr:表情名|>` 来控制自己的形象，标记会从正文里摘掉，用户看不到。
  - 正确处理**标记被切在两个 chunk 中间**的情况（`'好的<|mo'` + `'tion:Tap|>'`）—— 这是这类解析器最容易翻车的地方，已用逐字符喂入的测试锁死。
  - 不闭合的标记当正文吐出来，绝不吞字；普通的小于号（`1 < 2 > 0`）不会被误判。
  - 标记支持两种写法：规范写法 `<|motion:Tap|>`，以及**推荐模型使用**的线上写法 `<{'|'}motion:Tap{'|'}>`。让模型把 `|` 包进 `{'|'}` 里，token 流中就不会出现裸的 `<|`，不会撞上分词器的保留特殊 token（`<|endoftext|>` 这类）。
  - 可用的动作/表情名会**动态**从当前加载的模型读取后写进系统提示词，模型才知道自己能写什么。

### 表演设置（可调，不是一刀切）
- 设置菜单新增 **🎭 表演**，两个档位各自独立可调：
  - **括号里的动作与心理活动**：不写 / 极少 / 自然 / 较多 —— 控制角色写（停顿了一下）、（其实有点高兴，但没说）这类补充的频率。
  - **回复节奏**：不用 / 极少 / 自然 —— 控制回复能否带着停顿拆成多条发出。
- 四档 / 三档都是**各自不同的提示词**，不是简单开关：`natural` 档也会明确说「可以写，但别每条都写」，只有 `off` 档才写「不要」—— 这样模型才会收敛到你想要的位置，而不是滑到某个极端。
- 菜单副标题实时显示当前档位；设置持久化，切换语言后指令也跟着换语言。
- 提示词组装抽成纯函数（`src/lib/style.js`），有 10 项单测锁住「改档位真的会换指令」。

### 回复节奏
- **角色可以拆成多条消息来回**，而不是永远一整段吐完。模型用 `<{'|'}delay:秒数{'|'}>` 表达停顿：当前这条先发出去 → 真的等一会儿 → 用新消息接着说完。
  - 典型效果：先飞快回一句，顿一下，再补一句；或者抖包袱前留一拍。
  - **只有停顿本身是表达的一部分时才该用** —— 提示词里写死了这一点：绝大多数回复应该是单独一条、不带任何 delay，最多一两处、单位是秒、而且**绝不能形成固定节奏**。每次都是同一个形状，比一次都不用更糟。
  - 秒数被夹在 0.2~8 秒之间，模型写离谱的值也不会把界面卡住。
  - 流式期间碰到 delay 会**真的暂停消费**（队列 + 异步消费，不阻塞 SSE 读取），长停顿（≥1.2s）会显示「正在思考」。
  - 每段单独成气泡、单独落库；**哪句说完就先读哪句**，不等整段回复写完。

### 展台（修「点都点不了」与尺寸失控）
- **修掉一个会把桌面点击全吃掉的 bug**：`setResizable()` 在 Windows 上会重建窗口样式，把 `setIgnoreMouseEvents` 的穿透状态一并重置。于是只要改过一次尺寸，展台就不再穿透 —— 而它又是始终置顶的，**底下的窗口包括主界面全都点不动**。现在每次程序化改完尺寸、以及兜底弹回之后，都会强制重申一遍穿透状态。
- **修掉拖拽卡死**：`overlayDrag` 一旦没收到 pointerup（中途改尺寸、指针捕获失效等）就永远是 set 状态，`overlayShouldCapture()` 会一直返回 true —— 同样表现为展台吃鼠标。现在加了 4 秒超时，拖拽中会不断续期。
- **「角色可点击」不再持久化**：那是使用时临时开的开关。若持久化，上次误开一次，之后每次启动展台都会挡住桌面。现在每次启动都是穿透状态。
- 原生菜单「展台」里新增**逃生阀**：*展台挡住了点击 —— 恢复鼠标穿透*。万一以后再卡住，一键恢复。
- 自检新增两个断言：**改过尺寸后、移动后必须仍然是穿透状态**；以及一个**「界面是否被隐形元素遮挡」探测器**（`elementFromPoint` 命中测试，命中元素必须落在 `#app` 内）。这个探测器当场就抓到表演弹窗没被正确关闭。

### 展台尺寸
- **尺寸只允许用工具条的 −/＋ 改**：窗口改为 `resizable: false`，用户不能拖边、拖角、贴边缩放。
  - 但 `resizable:false` 会让 Windows 忽略 `setBounds` 的尺寸变化，所以程序化改尺寸走「临时解禁 → setBounds → 立刻锁回」的流程；自检里断言改完尺寸后仍回到不可缩放状态。

### 工程
- 单测 39 → 70（新增 11 项标记解析 + 9 项上下文压缩 + 8 项节奏控制，以及两种标记写法的用例）。
- CI 新增门禁：标记解析器与节奏控制必须在打包产物里可用（自检里各跑一遍跨 chunk 的探针）；展台必须禁止用户缩放。
- 自检的语言断言改为「界面语言与设置一致」，不再受上一次自检残留状态影响。

## [0.5.0] - 2026-09-24

### 界面全面重做
- **侧栏**：加了角色搜索框；角色卡显示「已绑定模型 / 音色」徽章；选中项有左侧强调条；可整体折叠并记住状态。
- **聊天**：新增 API Key 状态点（一眼看出配没配）；新增「重新生成」；每条消息悬停可单独删除；清空对话前会先确认。
- **舞台**：模型下拉框直接搬到舞台上，不用再钻进设置弹窗换模型；新增导入 / 刷新按钮和**缩放滑杆**（缩放值持久化）；面板也可折叠。
- **样式系统**：统一了间距 / 圆角 / 阴影 / 滚动条 / 焦点环，补上 `prefers-reduced-motion` 适配。

### 操作逻辑
- 把图片**直接拖进聊天区**即可作为截图附件（≤8MB）。
- 角色卡**双击直接编辑**。
- 侧栏与舞台的折叠状态记忆到本地。

### 修复
- **展台尺寸会一轮轮变大**：无边框窗口带隐形边框，Windows 回读的尺寸比请求值大 1~6px；之前把这个回读值存进了设置，下次启动再拿更大的值去请求 —— 每轮增长一点，表现出来就是「窗口自己变大」。现在改为持久化「程序化设定的值」，连续启动三轮已验证尺寸恒定。
- 舞台空状态提示里文字和按钮挤在一行，已改为整块居中。
- 清空对话的提示文案漏翻（仍为硬编码中文），已接入 i18n。

### 工程
- 单测 39 项；CI 新增界面门禁：搜索框 / 折叠把手 / 重新生成 / 舞台换模型等元素齐备、侧栏折叠可用、角色搜索确实会过滤列表。
- README 的「质量门禁」一节改为用户视角的「可靠性」，GitHub 仓库简介重写。

## [0.4.1] - 2026-09-24

### 修复
- **展台拖动时会自己变大**：真正元凶是 frameless 窗口仍带 `WS_THICKFRAME`，拖到屏幕边缘会触发 Windows 的 Aero Snap（半屏 / 最大化）。
  - 试过 `thickFrame:false` 与 `resizable:false`，两者都会连带废掉 `setBounds`，−/＋ 按钮直接失效（实测 `programmaticResizeOk=false`），所以都否掉了。
  - 最终方案：保留缩放能力，用 `will-resize` 拦掉「用户发起的缩放」，再加一层尺寸兜底 —— `resize` 事件发现尺寸不是程序化设定的值就立刻弹回。自检里模拟「被系统放大 300×200」已验证会弹回。
  - 工具条再向内缩到 26px，交互热区离窗口边缘 ≥20px。
- **Minecraft / 象棋没有用角色卡的人格**：`minecraft.js` 之前只取了 `name` + `personality` 自己拼提示词，角色卡的**简介 / 场景 / 示例对话 / 自定义系统提示词全部被丢弃**，等于用软件自带的通用人格在玩。现在两者都直接复用主对话的 `buildSystemPrompt`，只额外叠加「正在玩 MC / 正在下棋」的上下文；MC 弹窗也会显示当前生效的人格是谁。
- **角色提示词写死中文**：`buildSystemPrompt` 原本永远告诉模型「进行一对一的中文对话」，切到英文 / 日文界面后角色仍被要求说中文。现在整段提示词跟随界面语言。
- **`i18n.js` 声明顺序错误**：`DICTS` 在 `EN` 之前引用它（TDZ），打包后被 rolldown 重排才侥幸能跑，直接加载源码必炸。已把 `EN` 提到最前。
- `applyI18n` 在无 DOM 环境（单元测试）会抛错，已加守卫。

### 工程
- 单测 33 → 39（新增 6 项人格提示词回归测试：必须带全角色卡字段、必须跟随语言、自定义 system_prompt 优先）。
- CI 新增门禁：悬浮展台被系统意外放大后必须弹回、−/＋ 程序化缩放必须有效。

## [0.4.0] - 2026-09-24

### 新增
- **三语界面：英文（默认）/ 日文 / 简体中文**。共 303 条文案全部翻译，零漏翻；`⚙ 设置 → 🌐 Language` 或原生菜单随时切换，**原生应用菜单本身也已翻译**（主进程单独一份词典）。
- **♟ 国际象棋**：对手是 **MIT** 许可的 [`js-chess-engine`](https://github.com/josefjadrny/js-chess-engine)（纯 JS、零依赖、自带 AI）。5 档难度、可选执白/执黑、翻转棋盘、悔棋、认输、走子记录；可让当前角色用你的 LLM 点评每一步。棋局（FEN 栈）持久化，关掉再打开能接着下。
- 舞台控制区新增「🖼 无边框展台」快捷按钮。

### 修复
- **展台拖动时窗口自己越拖越大**：根因是拖拽手柄贴在窗口右下角，正好压在 Windows 无边框窗口的系统缩放手柄上，按住拖动被系统当成缩放。现在工具条从边缘内缩 20px 彻底避开（而不是简单禁用缩放，否则 `setBounds` 会失效、`−/＋` 按钮就废了）。
- **展台尺寸/坐标未做边界钳制**：历史版本被拖大的尺寸、或换到更小的显示器，都会让窗口跑到屏幕外或撑爆；现在统一钳制到工作区内。
- **`#typing`（正在思考…）一直挂在聊天区**：CSS 里从来没有全局 `.hidden` 规则，各组件各写一份、唯独漏了 `.typing`。已补全局 `.hidden { display: none }`。
- 设置菜单在缺少副标题元素时会抛异常，连累「关闭子页回菜单」失效；改为防御性写法。

### 工程
- 单测 28 → 33（新增界面语言、象棋设置规范化）。
- CI 新增门禁：默认英文、零漏翻、语言切换真的生效、日文下无回退 key、棋盘渲染出 64 格、加载后 `#typing` 必须隐藏、悬浮展台热区必须离窗口边缘 ≥14px、打包产物能 require mineflayer。
- README 拆成**三份独立文件**（GitHub 惯例）：`README.md`（英文，默认）、`README.ja.md`（日文）、`README.zh-CN.md`（简体中文），每页顶部互相切换。

## [0.3.0] - 2026-09-24

### 新增
- **无边框 Live2D 悬浮展台**：把角色单独放进一个无边框透明窗口浮在桌面上。
  - **默认整窗鼠标穿透**，不挡住底下的任何操作；鼠标移到右下角手柄上才会「接管」鼠标
  - 右下角工具栏**用的时候才浮现，静止 2.6 秒自动隐藏**（`−` 缩小 / `＋` 放大 / `🖱` 切换是否可点击 / `⠿` 拖拽移动 / `✕` 收起）
  - 位置、尺寸、透明度、可点击开关全部持久化，下次启动自动恢复；`Ctrl+Shift+S` 随时开关
- **原生中文应用菜单**：按 Alt 呼出（AILEEN / 编辑 / 角色 / 设置 / 展台 / 视图 / 帮助），此前这里露出的是 Electron 默认英文菜单。
- 设置菜单改为**分组结构**，新增「无边框展台」「Minecraft 伙伴」「打开数据目录」「关于 AILEEN」。
- **🎮 Minecraft AI 伙伴**：基于 **MIT** 许可的 [`mineflayer`](https://github.com/PrismarineJS/mineflayer) 4.39.0 与 `mineflayer-pathfinder` 2.4.5（同为 MIT，已逐一核对 LICENSE 原文）。
  - 让角色以机器人身份进入 Java 版服务器（离线模式，本地/局域网即开即用）
  - 「跟着我走」用寻路插件真的跟在玩家身后；方向键手动操控前进/后退/左移/右移/跳
  - 聊天栏直接说话；开启「AI 自动回复」后，别人跟它搭话会用当前角色的人设 + 你的 LLM 现场接话
  - 连接信息（地址 / 端口 / 角色名 / 自动回复开关）持久化保存
  - 打包时排除 `minecraft-data` 里 331 MB 的 Bedrock 数据（mineflayer 只支持 Java 版），安装包体积可控

### 修复
- 设置菜单：从菜单进入子页面后，关闭时**退回设置菜单**，不再直接甩回聊天界面。
- 设置菜单：点进任一设置页现在会**正确回填当前设置**（此前只把弹窗显示出来，不加载已有值）。
- 外观调色：点「取消」/ Esc / 点遮罩后，**即时预览的配色会还原**（此前颜色被改掉却没保存，重启后又变回去）。
- 外观调色：打开时**高亮当前所用的预设**，点「恢复默认」也同步高亮。
- 角色卡菜单：贴窗口边缘弹出时不再越界。
- 数据迁移：`models/` 目录里只有 `README.txt` 时不再被误判为「已有模型」，从而挡住旧版本模型的迁移。

### 工程
- 单元测试 21 → 25（新增悬浮展台设置规范化 4 项）。
- CI 新增门禁断言：关闭设置子页应退回菜单、主题取消应还原配色；悬浮展台应能创建/可见/默认鼠标穿透/可移动/带工具栏与拖拽手柄。

## [0.2.0] - 2026-09-16

### 变更
- **项目改名为 AILEEN**（原 Elysia）：
  - 应用名、窗口标题、界面 Logo、安装包名改为 AILEEN
  - 数据目录改为 `D:/AileenData`（环境变量 `AILEEN_DATA_DIR`，兼容旧名 `ELYSIA_DATA_DIR`）
  - 内部标识统一：`__AILEEN_*` 自检钩子、`AILEEN_SELFTEST*` 环境变量、`aileen-card-v1` 角色卡 spec、localStorage 键前缀 `aileen.`
  - **旧数据自动迁移**：首次启动会依次从 `D:/ElysiaData`、`%APPDATA%\Elysia`、原应用目录查找并迁移设置、角色卡与模型，API Key 不会丢失
  - 安装目录、桌面与开始菜单快捷方式名称变为 AILEEN（旧版可手动卸载）

## [0.1.4] - 2026-09-15

### 重构
- **渲染层控制器拆分**：`src/main.js` 从 1325 行降到约 330 行，按职责拆分为 7 个模块：
  - `lib/state.js` 共享状态、TTS/STT 实例、跨模块回调（hooks）
  - `lib/dom.js` DOM 与交互工具
  - `lib/stage.js` Live2D 舞台与模型管理
  - `lib/chat.js` 消息渲染 / 流式对话 / 聊天记录
  - `lib/characters-ui.js` 角色卡列表、菜单、编辑器
  - `lib/modals.js` 设置弹窗 / 主题调色 / 屏幕视觉
  - `lib/voice.js` 实时语音对话
- 模块间通过 `hooks` 注入回调，消除循环依赖。

### 工程
- CI 流水线加入**单元测试**与**自检冒烟测试**双重门禁，任一失败即中止发布。

## [0.1.3] - 2026-09-15

### 安全
- `markdown.js` 输出统一经 **DOMPurify** 消毒（标签/属性白名单），链接仅放行 http(s) 并剔除可逃逸属性的字符。
- `shell:openPath` 收敛为仅允许打开用户数据目录/应用目录内的路径。
- `settings:set` 走白名单规范化：未知字段丢弃、类型与范围校验、非 http(s) 的 baseUrl 清空。

### 修复
- 角色卡同名不再静默覆盖，新建/导入/复制时自动追加 `-2`、`-3`。
- `sanitizeFileName` 支持 Unicode 字母，日文假名（アトリ）等不再被替换成下划线。
- 聊天记录改由主进程按角色存文件（不再 `slice(-60)` 截断、清缓存不丢），并自动迁移旧 localStorage 记录。
- 删除渲染层重复的默认配置，默认值只在主进程维护。
- 数据目录改为探测式解析：`ELYSIA_DATA_DIR` > D 盘（存在时）> 系统默认 userData。

### 新增
- TTS 语速贯通全部引擎（OpenAI `speed` / Fish `prosody.speed` / 系统语音 `rate`），并新增语速滑条。
- 单元测试 21 项（vitest）：deepMerge、sanitizeFileName、normalizeSettings、isInsidePath、SSE 解析、XSS 消毒。

### 其他
- 内部前缀 `AIRI_*` / `__AIRI_*` 统一改为 `ELYSIA_*`。

## [0.1.2] - 2026-09-15

### 新增
- GitHub Actions 自动构建：推送 `v*` 标签后自动打包 NSIS 安装包、便携版与完整源码 zip，并发布 Release。

### 修复
- 打包时禁用 electron-builder 的自动发布，交给 CI 上传 Release 附件（修复 tag 构建失败）。

## [0.1.1] - 2026-09-15

### 新增
- 一键安装：NSIS 安装包 + 免安装便携版。
- Windows 一键脚本：`install.bat`（安装依赖并启动）、`build-installer.bat`（本地打包）。

### 修复
- 用户数据目录固定到 `D:/ElysiaData` 并支持自动迁移。

## [0.1.0] - 2026-09-01

### 新增
- 首个公开版本。
- 多模型 LLM 对话（DeepSeek / OpenAI / Moonshot / 硅基流动 / Groq / 智谱 / 阿里百炼 / 小米 MiMo / OpenRouter / Ollama）。
- Live2D 看板娘：模型导入、动作、表情、朗读联动。
- TTS：系统语音 / OpenAI 兼容 / Fish Audio / 小米 MiMo，多语言（中/英/日/西）。
- STT：Whisper 兼容 / 小米 MiMo ASR / 浏览器识别。
- 实时语音对话、屏幕视觉、角色卡系统、外观调色。
- 数据本地化存储，API Key 与角色卡不出本机。
