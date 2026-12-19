# 实施记录

## 阶段 0 基线与盘点

- 核对 `package.json` 版本为 0.8.1，确认 GitHub 工作树基于公开 `main` 的 0.8.1 发布后提交。
- 本地工作分支为 `codex/ui-refactor`，没有推送。
- 完成 npm 测试、lint、构建基线，并启动 Electron 主窗口采集页面和设置分类截图。
- 盘点导航、设置分类、任务状态源及展台 DOM。
- 发现空闲任务页暴露完整工作目录的 UI-001，进入阶段 2 的首个小修复。

## 阶段 1 与阶段 2 首项修复

- `src/lib/task-display.js` 新增纯函数 `shouldShowTaskWorkspace()`，只在运行或刚完成任务且路径存在时允许显示工作区。
- `src/lib/pages.js` 的 `renderTasksPage()` 和异步工作区读取完成回调使用该判断，空闲状态清空、移除 title 并隐藏 `#task-workspace`。
- `tests/unit/task-display.test.mjs` 覆盖空闲、运行、完成和无工作区四种情况。
- 任务页前后对照见 `screenshots/baseline/tasks.png` 和 `screenshots/baseline/tasks-after-fix.png`。角色编辑中的 `persona-studio.png` 展示的是展开后的区域。

## Windows 发布准备

- `src/main/auto-updater.cjs` 管理更新状态，`main.js` 启动时注册安全 IPC，`preload.js` 暴露更新接口。
- `src/main.js` 与 `src/index.html` 在「关于」提供检查及重启入口。更新状态文案已写入中、英、日语言资源。
- `package.json` 配置公开 GitHub 更新源与 Windows 产物命名。`.github/workflows/build.yml` 上传更新清单和差分文件，`scripts/verify-update-assets.mjs` 验证版本、文件名、大小和 SHA-512。
- 本地准备版本为 0.8.2。没有推送、创建标签、发布或更换桌面上的安装版。
- 全量测试 76 个文件、1171 项通过，lint 检查 201 个文件，构建和打包自检通过。详情见 [回归矩阵](06-regression-matrix.md)。

## 后续阶段

各页面的视觉和信息架构重设计、真实模型及双窗口同步的完整验收仍待完成。
