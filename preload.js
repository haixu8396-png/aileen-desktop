// AILEEN — 预加载脚本（contextBridge 暴露安全 API）
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  appInfo: () => ipcRenderer.invoke('app:info'),
  getUpdateStatus: () => ipcRenderer.invoke('updates:status'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  onUpdateStatus: (cb) => {
    const fn = (_e, status) => cb(status);
    ipcRenderer.on('updates:changed', fn);
    return () => ipcRenderer.removeListener('updates:changed', fn);
  },
  writeClipboard: (text) => ipcRenderer.invoke('clipboard:write', text),
  setWindowChrome: (payload) => ipcRenderer.invoke('window:chrome', payload),
  listModels: () => ipcRenderer.invoke('models:list'),
  addModelFolder: () => ipcRenderer.invoke('models:addFolder'),
  // 直接从 zip 导入模型（下载到的 Live2D 模型基本都是 zip）
  importModelZip: () => ipcRenderer.invoke('models:importZip'),
  addModelUrl: (payload) => ipcRenderer.invoke('models:addUrl', payload),
  removeModelUrl: (url) => ipcRenderer.invoke('models:removeUrl', url),
  deleteModel: (target) => ipcRenderer.invoke('models:delete', target),
  captureScreen: () => ipcRenderer.invoke('screen:capture'),
  listCharacters: () => ipcRenderer.invoke('characters:list'),
  writeCharacter: (file, data, mode) => ipcRenderer.invoke('characters:write', { file, data, mode }),
  deleteCharacter: (file) => ipcRenderer.invoke('characters:delete', file),
  chooseAvatar: () => ipcRenderer.invoke('characters:chooseAvatar'),
  exportCharacter: (data) => ipcRenderer.invoke('characters:export', data),
  importCharacter: () => ipcRenderer.invoke('characters:import'),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  readChat: (file) => ipcRenderer.invoke('chat:read', file),
  saveChat: (file, messages) => ipcRenderer.invoke('chat:write', { file, messages }),
  clearChat: (file) => ipcRenderer.invoke('chat:clear', file),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (settings) => ipcRenderer.invoke('settings:set', settings),
  // 清除密钥的哨兵值：表单留空 = 保持原样，要清除必须显式送这个
  SECRET_CLEAR: '__AILEEN_CLEAR_SECRET__',

  // ---- AI 网络请求（都由主进程发出，API Key 不经过渲染层）----
  llmStream: (payload) => ipcRenderer.invoke('llm:stream', payload),
  llmAbort: (requestId) => ipcRenderer.invoke('llm:abort', requestId),
  llmListModels: (payload) => ipcRenderer.invoke('llm:listModels', payload),
  llmTest: (payload) => ipcRenderer.invoke('llm:test', payload),
  ttsFetchAudio: (payload) => ipcRenderer.invoke('tts:fetchAudio', payload),
  ttsListVoices: (payload) => ipcRenderer.invoke('tts:listVoices', payload),
  sttTranscribe: (payload) => ipcRenderer.invoke('stt:transcribe', payload),
  sttListModels: (payload) => ipcRenderer.invoke('stt:listModels', payload),

  // ---- 嵌入模型（长期记忆 / 知识库的语义检索，与对话用的 Key 分开）----
  embeddingListModels: (payload) => ipcRenderer.invoke('embedding:listModels', payload),
  embeddingTest: (payload) => ipcRenderer.invoke('embedding:test', payload),
  // 渲染层只送文本、拿回向量 —— 嵌入模型的 Key 不出主进程
  embeddingEmbed: (payload) => ipcRenderer.invoke('embedding:embed', payload),

  // ---- 记忆库 / 知识库的存储通道（主进程只放行 memory/ 与 knowledge/ 两个目录）----
  storeRoots: () => ipcRenderer.invoke('store:roots'),
  storeFs: (payload) => ipcRenderer.invoke('store:fs', payload),
  onLlmChunk: (cb) => {
    const fn = (_e, msg) => cb(msg);
    ipcRenderer.on('llm:chunk', fn);
    return () => ipcRenderer.removeListener('llm:chunk', fn);
  },

  // ---- Agent（Coding Agent）----
  // 工具能力全部在主进程执行，渲染层只说「要做什么」；
  // 目录项以 { name, isDirectory } 返回（Dirent 的方法跨 IPC 会丢）。
  agentWorkspace: () => ipcRenderer.invoke('agent:workspace'),
  // 弹系统对话框挑工作目录（返回 { workspace } 或 null）
  agentChooseWorkspace: () => ipcRenderer.invoke('agent:chooseWorkspace'),
  agentCursor: () => ipcRenderer.invoke('agent:cursor'),
  agentWindow: (payload) => ipcRenderer.invoke('agent:window', payload),
  // UIA 控件树 / 按控件执行语义动作
  agentUia: (payload) => ipcRenderer.invoke('agent:uia', payload),
  // 应用进程：列出有窗口的进程 / 请求优雅退出
  agentApp: (payload) => ipcRenderer.invoke('agent:app', payload),
  agentOpen: (payload) => ipcRenderer.invoke('agent:open', payload),
  agentInput: (payload) => ipcRenderer.invoke('agent:input', payload),
  // 授权凭证：界面上批准之后，来主进程换一张「这一次、这个参数」的一次性票。
  // 主进程会按设置重新判定；HIGH / CRITICAL 还会由主进程自己弹原生确认框。
  agentGrant: (payload) => ipcRenderer.invoke('agent:grant', payload),
  // 任务结束清空未使用的凭证（「本任务全部批准」必须随任务结束失效）
  agentRevokeGrants: () => ipcRenderer.invoke('agent:grantsRevoke'),
  agentFs: (payload) => ipcRenderer.invoke('agent:fs', payload),
  agentExec: (payload) => ipcRenderer.invoke('agent:exec', payload),
  agentGit: (payload) => ipcRenderer.invoke('agent:git', payload),
  agentScreenshot: (payload) => ipcRenderer.invoke('agent:screenshot', payload),
  // 联网（R6）：抓网页 / 读能力 / 真探针。Key 只在主进程用。
  webFetch: (payload) => ipcRenderer.invoke('web:fetch', payload),
  webCapabilities: () => ipcRenderer.invoke('web:capabilities'),
  webProbe: () => ipcRenderer.invoke('web:probe'),

  // ---- 无边框悬浮展台 ----
  overlayStatus: () => ipcRenderer.invoke('overlay:status'),
  overlayToggle: () => ipcRenderer.invoke('overlay:toggle'),
  overlayHide: () => ipcRenderer.invoke('overlay:hide'),
  overlaySetModel: (model) => ipcRenderer.invoke('overlay:setModel', model),
  overlaySetHitArea: (rect) => ipcRenderer.invoke('overlay:hitArea', rect),
  overlaySetIgnore: (ignore) => ipcRenderer.invoke('overlay:setIgnore', ignore),
  overlaySetInteractive: (on) => ipcRenderer.invoke('overlay:interactive', on),
  overlayResize: (payload) => ipcRenderer.invoke('overlay:resize', payload),
  overlayGetState: () => ipcRenderer.invoke('overlay:getState'),
  // 展台热键/部件状态：落盘在主进程设置文件里（不依赖 localStorage 的退出时落盘）
  live2dGetState: (payload) => ipcRenderer.invoke('live2d:getState', payload),
  live2dSetState: (payload) => ipcRenderer.invoke('live2d:setState', payload),
  // 展台「上次用多大」（打开时按它恢复，不自动适配）
  live2dGetLayout: (payload) => ipcRenderer.invoke('live2d:getLayout', payload),
  live2dSetLayout: (payload) => ipcRenderer.invoke('live2d:setLayout', payload),
  // 展台显示区域（Viewport）：每个模型独立的四边裁切，与缩放/位置分开存
  overlayGetViewport: (payload) => ipcRenderer.invoke('overlay:getViewport', payload),
  overlaySetViewport: (payload) => ipcRenderer.invoke('overlay:setViewport', payload),
  overlayDragStart: () => ipcRenderer.invoke('overlay:dragStart'),
  overlayDragMove: () => ipcRenderer.invoke('overlay:dragMove'),
  overlayDragEnd: () => ipcRenderer.invoke('overlay:dragEnd'),
  // ---- 双窗口会话同步（0.8）----
  // 主窗口 → 展台：广播会话（消息 / 状态 / 角色）
  overlaySendSession: (payload) => ipcRenderer.invoke('overlay:session', payload),
  // 展台 → 主窗口：用户的输入与操作请求
  overlayRequest: (payload) => ipcRenderer.invoke('overlay:request', payload),
  overlayOpenMain: () => ipcRenderer.invoke('overlay:openMain'),
  // Agent 检查点（断点续跑）：{ op: 'save'|'load'|'clear', data? }
  agentCheckpoint: (payload) => ipcRenderer.invoke('agent:checkpoint', payload),
  overlayReset: () => ipcRenderer.invoke('overlay:reset'),
  // 拖右下角把手改展台大小（绝对宽高，主进程再钳一次）
  overlayResizeTo: (payload) => ipcRenderer.invoke('overlay:resizeTo', payload),
  // 设置里的「展台大小」：{ width, height }（主进程还会再钳一次，撑不满屏幕）
  overlaySetSize: (size) => ipcRenderer.invoke('overlay:setSize', size),
  // 展台工具条面板里的模型微调倍率（落盘到 live2d.zoom）
  overlaySetZoom: (zoom) => ipcRenderer.invoke('overlay:setZoom', { zoom }),
  // 主窗口 → 展台：TTS 音量包络（0..1），驱动口型
  overlayMouth: (level) => ipcRenderer.invoke('overlay:mouth', { level }),
  onMenuAction: (cb) => ipcRenderer.on('menu:action', (_e, action) => cb(action)),
  // ---- Minecraft 伙伴 ----
  mcConnect: (opts) => ipcRenderer.invoke('mc:connect', opts),
  mcDisconnect: () => ipcRenderer.invoke('mc:disconnect'),
  mcStatus: () => ipcRenderer.invoke('mc:status'),
  mcSay: (text) => ipcRenderer.invoke('mc:say', text),
  mcFollow: (name) => ipcRenderer.invoke('mc:follow', name),
  mcStopFollow: () => ipcRenderer.invoke('mc:stopFollow'),
  mcStep: (payload) => ipcRenderer.invoke('mc:step', payload),
  mcJump: () => ipcRenderer.invoke('mc:jump'),
  onMcEvent: (cb) => ipcRenderer.on('mc:event', (_e, ev) => cb(ev)),

  onOverlayState: (cb) => ipcRenderer.on('overlay:state', (_e, st) => cb(st)),
  onOverlayModel: (cb) => ipcRenderer.on('overlay:model', (_e, m) => cb(m)),
  onOverlaySession: (cb) => ipcRenderer.on('overlay:session', (_e, s) => cb(s)),
  onOverlayRequest: (cb) => ipcRenderer.on('overlay:request', (_e, r) => cb(r)),
  // 精细控制改动（设置页保存后广播）/ 口型包络 / 视线跟随的光标位置
  onOverlayLive2D: (cb) => ipcRenderer.on('overlay:live2d', (_e, cfg) => cb(cfg)),
  onOverlayMouth: (cb) => ipcRenderer.on('overlay:mouth', (_e, level) => cb(level)),
  onOverlayGaze: (cb) => ipcRenderer.on('overlay:gaze', (_e, pt) => cb(pt)),
});
