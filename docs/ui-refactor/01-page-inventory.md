# 页面与入口盘点

此清单对应 `src/index.html`、`src/main.js`、`src/lib/shell.js`、`src/lib/pages.js` 和 `src/overlay.html` 中已经核对的 DOM 与装配点。页面数据在渲染层、Agent 状态、设置存储及主进程之间分层维护。

| 页面或区域 | DOM 入口 | 事件或渲染模块 | 主要状态来源 |
|---|---|---|---|
| 对话 | `#page-chat`、`#btn-new-chat`、`#btn-agent-mode`、`#btn-mic`、`#btn-realtime`、`#btn-float-stage` | `src/main.js` 的 `bindComposer()`、`bindChatEvents()`，`src/lib/chat.js`、`src/lib/agent-ui.js` | `src/lib/state.js`、`src/lib/agent-state.js`、会话协调器 |
| 角色列表 | `#page-characters`、`#btn-new-card`、`#btn-persona-studio` | `src/lib/pages.js` 的 `renderCharactersPage()`，`src/lib/characters-ui.js` | 角色卡及当前选中角色 |
| 角色编辑 | `#page-char-edit`、`#persona-v2-wrap`、`#persona-wrap` | `src/main.js` 的 `bindCharEditor()`，`src/lib/characters-ui.js`、`src/lib/persona-studio.js` | 角色编辑表单和角色卡 |
| 记忆与知识 | `#page-memory`、`#memory-*`、`#knowledge-*` | `src/lib/pages.js` 的 `initMemoryPage()`、`renderMemoryPage()`，`src/lib/knowledge-ui.js` | 主进程存储桥、记忆及知识模块 |
| 任务 | `#page-tasks`、`#task-state-badge`、`#task-goal`、`#task-workspace`、`#task-steps`、`#task-list` | `src/lib/pages.js` 的 `initTasksPage()`、`renderTasksPage()`，`src/lib/agent-ui.js` | Agent Runtime 事件经 `src/lib/agent-state.js` 汇总。历史列表是进程内 `taskHistory` |
| 设备与扩展 | `#page-devices`、`#btn-computer`、Minecraft 与国际象棋面板 | `src/lib/pages.js` 的 `syncDevicesPage()`，`src/lib/minecraft.js`、`src/lib/chess.js` | 设置、设备 IPC 和集成状态 |
| 设置中心 | `#page-settings`、`#settings-nav`、`#settings-body`、`#set-*` | `src/main.js` 的 `bindSettingsNav()`，`src/lib/shell.js` 的 `setSettingsSection()`，`src/lib/modals.js` | 主进程设置存储及渲染层缓存 |
| 主窗口菜单 | `#btn-char-actions`、弹窗与菜单 DOM | `src/main.js` 菜单绑定、`src/lib/shell.js` 弹层逻辑 | 当前角色、对话和设置 |
| Live2D 展台 | `src/overlay.html` 的 `#ov-tools`、`#ov-chat`、`#ov-more`、`#ov-viewport` | `src/overlay.js`、`src/lib/stage.js`，主进程 `BrowserWindow` 与 preload IPC | 主窗口会话协调器、展台模型及窗口设置 |

## 已确认的设置分类

`#settings-nav` 包含 `appearance`、`companion`、`models`、`voice`、`stage`、`memory`、`agent`、`devices`、`advanced` 九个分类。对应 section 为 `#set-appearance` 至 `#set-advanced`。

## 截图索引

- 主页面 `screenshots/baseline/chat.png`、`characters.png`、`memory.png`、`tasks.png`、`devices.png`、`settings.png`
- 设置分类 `screenshots/baseline/settings/` 下的九张 PNG
- 角色编辑与 Persona 编辑区域 `character-editor.png`、`persona-studio.png`
- `main-chat.png` 是首次直接捕获的主窗口图，窗口外框略大于后续 DevTools 页面截图
- `screenshots/after/overlay-more-no-model.png` 是打包版自检截取的独立展台更多面板。未加载实际模型。
