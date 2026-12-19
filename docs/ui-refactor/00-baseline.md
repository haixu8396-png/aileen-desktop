# 基线记录

## 代码来源

- 产品版本为 `0.8.1`，来自 `package.json`。
- GitHub 仓库为 `haixu8396-png/aileen-desktop`。
- 工作基线是公开仓库 `main` 在检查时的提交 `f69167e`。本地分支为 `codex/ui-refactor`。
- 用户提供的 `AILEEN-v0.8.1-full-source.zip` 中 242 个受版本控制文件与 GitHub `v0.8.1` 标签逐文件 SHA-256 相同。远端 `main` 在该标签之后还有两项提交，工作树以远端 `main` 为准。
- ZIP 解压目录没有可用提交历史。工程修改在保留历史的 Git 检出中进行。

## 环境与命令

- Windows，Node.js `v24.19.0`，npm `11.17.0`。
- `npm ci` 完成。依赖审计报告 29 项漏洞，其中 20 项 moderate、7 项 high、2 项 critical。此阶段没有运行自动升级，以免无关升级改变应用行为。
- 基线 `npm test` 通过 74 个测试文件、1162 项测试。
- 基线 `npm run lint` 通过，检查 196 个文件。
- 基线 `npm run build` 通过。Vite 输出 Live2D Core 脚本无法打包、浏览器兼容外部化和无效动态导入警告，详见本地命令输出。
- 早期一次测试传入了相对路径，应用回退到默认用户目录并触发了已有的密钥迁移。最终打包自检使用新的绝对路径，通过 `app:info` 确认与预期一致。见 [兼容性与回滚](07-migration-and-rollback.md)。

## 启动与截图

- `npm start` 会执行 build 并启动 Electron。基线实际以 Electron 可执行文件直接启动，启用本地 DevTools 协议抓取页面截图。
- 主窗口运行成功，标题为 AILEEN。主窗口与各页面截图在 `screenshots/baseline/`。
- 主页面和设置分类截图的网页视口为 1852×1020。该尺寸来自当时窗口，尚未覆盖任务书要求的多种尺寸、缩放比例和主题矩阵。
- 主窗口运行验证已完成初步取证。Live2D 展台、语音、加载失败和任务审批等状态仍待验证。
- GitHub 最新 Release 的版本为 `v0.8.1`，发布于 2026-11-23。该 Release 资产没有 `latest.yml` 或 blockmap，现有安装程序没有自动更新 feed。

## 版本控制说明

修改保存在 `codex/ui-refactor` 本地分支。没有推送分支、创建 Pull Request 或发布 Release。用户曾选择先准备发布内容并暂不推送。
