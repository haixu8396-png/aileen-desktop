# 导航映射

本阶段保留源码现有六个一级入口，不迁移或删除入口。下表记录用户可达页面、子区域和数据职责。

| 现有入口 | 页面与子区域 | 对应实现 | 结果 |
|---|---|---|---|
| 对话 | 会话、当前角色、附件、语音、电脑操作、展台 | `#page-chat`、`bindComposer()`、`bindChatEvents()`、`chat.js` | 保留 |
| 角色 | 角色列表、创建、导入、导出、编辑、Persona Studio | `#page-characters`、`#page-char-edit`、`characters-ui.js`、`persona-studio.js` | 保留，生成室继续作为编辑流程的一部分 |
| 记忆与知识库 | 长期记忆、知识来源、导入及检索 | `#page-memory`、`pages.js`、`knowledge-ui.js` | 保留，数据概念分开 |
| 任务 | 当前状态、步骤、审批状态、运行期间历史 | `#page-tasks`、`pages.js`、`agent-ui.js` | 保留。历史当前仅在本次进程内 |
| 设备与扩展 | 电脑控制、Minecraft、国际象棋 | `#page-devices`、`minecraft.js`、`chess.js` | 保留，按真实集成命名 |
| 设置 | 九个用户设置分类 | `#page-settings`、`#settings-nav`、`#set-*` | 保留为侧栏底部固定入口 |
| Live2D 展台 | 独立透明窗口、聊天、麦克风、模型控制、Viewport 等 | `overlay.html`、`overlay.js`、`stage.js`、主进程窗口与 IPC | 继续保持独立窗口和共享会话 |

本阶段没有执行导航合并，因此没有孤儿功能。后续每次移动控件时都需更新本表并确认原数据和 IPC 行为未变。
