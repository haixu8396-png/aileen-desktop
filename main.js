// ============================================================
// AILEEN — Electron 主进程
// 职责: 窗口管理 / 本地静态文件服务(模型与头像) / 角色卡与设置持久化
// ============================================================
const { app, BrowserWindow, ipcMain, dialog, shell, desktopCapturer, screen, Menu, safeStorage, clipboard } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const { sanitizeFileName, deepMerge, isInsidePath, normalizeSettings } = require('./shared/util.cjs');
const { makeSenderGuard } = require('./shared/ipc-guard.cjs');
const { streamChatCore, trimBase } = require('./shared/llm.cjs');
const { registerAiIpc } = require('./shared/ai-ipc.cjs');
const { registerAgentIpc } = require('./shared/agent-ipc.cjs');
const { xiaomiAsrLang } = require('./shared/ai-langs.cjs');
const mcBot = require('./mc-bot.cjs');
const { menuText } = require('./shared/menu-i18n.cjs');
const { extractZipBuffer } = require('./shared/zip.cjs');
// 自检逻辑单独一份（src/main/self-test.cjs）—— 生产代码里不留断言
const { attachSelfTest } = require('./src/main/self-test.cjs');
const { createAutoUpdater } = require('./src/main/auto-updater.cjs');
const { startStaticServer } = require('./src/main/server/static-server.cjs');
const { createSettingsStore } = require('./src/main/storage/settings-store.cjs');
const { createCheckpointStore } = require('./src/main/storage/checkpoint-store.cjs');
const { createAuditLog } = require('./src/main/storage/audit-log.cjs');
const { registerEmbeddingIpc } = require('./shared/embedding-ipc.cjs');
const { registerStoreIpc } = require('./shared/store-ipc.cjs');
const { registerWebIpc } = require('./shared/web-ipc.cjs');
// 授权策略与命令策略：主进程这一侧是**最终判定**，渲染层的判断只是提前给人话错误
const authz = require('./shared/authz.cjs');
// Live2D Viewport 的归一化规则（与渲染层同一份）
const viewportCfg = require('./shared/viewport.cjs');

const APP_ROOT = __dirname;
const DIST_INDEX = path.join(APP_ROOT, 'dist', 'index.html');

// 用户数据目录：使用 Electron userData，应用升级/重装/移动都不会丢失设置、角色卡、模型
app.setName('AILEEN');
const DEFAULT_USER_DATA = app.getPath('userData');

// 数据目录优先级：环境变量 AILEEN_DATA_DIR（旧名 ELYSIA_DATA_DIR 兼容）> D:/AileenData（仅当 D 盘存在）> 系统默认 userData（%APPDATA%\AILEEN）
function resolveUserDataDir() {
  const envDir = process.env.AILEEN_DATA_DIR || process.env.ELYSIA_DATA_DIR;
  if (typeof envDir === 'string' && envDir.trim()) return envDir.trim();
  try {
    if (fs.existsSync('D:\\')) return 'D:/AileenData';
  } catch { /* 忽略 */ }
  return DEFAULT_USER_DATA;
}
try { app.setPath('userData', resolveUserDataDir()); } catch { /* 忽略 */ }
let USER_DATA_DIR = null;
let MODELS_DIR = null;
let CHARACTERS_DIR = null;
let AVATARS_DIR = null;
let DATA_DIR = null;
let CHATS_DIR = null;
let SETTINGS_FILE = null;

/**
 * 把六个数据路径一次性算好。
 *
 * **必须在模块加载期就调一次**：settingsStore 是模块加载期建的，它把 settingsFile
 * 按值存了下来。赋值只放在 whenReady 里的话，store 永远拿着初始值 —— 打包后那是
 * app.asar 里的路径（写设置必然失败），开发时则会悄悄把设置写进源码目录；CI 用全新
 * checkout，`data/` 不存在，于是「保存设置」直接 ENOENT，2026-10-06 的发布门禁就是
 * 被这条挂掉的（本地因为 `data/` 恰好存在，一直没暴露）。
 */
function applyDataDirs(dir) {
  USER_DATA_DIR = dir;
  MODELS_DIR = path.join(dir, 'models');
  CHARACTERS_DIR = path.join(dir, 'characters');
  AVATARS_DIR = path.join(CHARACTERS_DIR, 'avatars');
  DATA_DIR = path.join(dir, 'data');
  CHATS_DIR = path.join(DATA_DIR, 'chats');
  SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
}
applyDataDirs(app.getPath('userData'));

// ------------------------------------------------------------
// 默认设置
// ------------------------------------------------------------
const DEFAULT_SETTINGS = {
  llm: {
    provider: 'deepseek',       // deepseek | openai | moonshot | siliconflow | groq | zhipu | qwen | xiaomi | openrouter | ollama | custom
    baseUrl: 'https://api.deepseek.com',
    customBaseUrl: false,       // true = 用户手动填写接口地址
    apiKey: '',
    model: 'deepseek-chat',
    temperature: 0.8,
    maxTokens: 1024,
  },
  tts: {
    provider: 'web',            // web | openai | fish | xiaomi
    baseUrl: 'https://api.openai.com/v1',
    customBaseUrl: false,
    apiKey: '',
    model: 'tts-1',
    voice: '',
    language: 'zh',             // zh | en | ja | es
    rate: 1.0,
    autoPlay: true,
  },
  stt: {
    provider: 'openai',         // openai | xiaomi | web
    baseUrl: 'https://api.openai.com/v1',
    customBaseUrl: false,
    apiKey: '',
    model: 'whisper-1',
    language: 'zh',             // auto | zh | en | ja | es
  },
  behavior: {
    greetingOnLoad: true,
    autoScroll: true,
    narration: 'natural',   // off | rare | natural | rich —— 括号里的动作/心理活动
    pacing: 'natural',      // off | rare | natural —— 回复是否可以带停顿拆成多条
  },
  extraModels: [],   // [{ name, url }] 通过 URL 添加的 Live2D 模型
  theme: {           // 外观调色
    primary: '#ff7eb3',
    secondary: '#38b0de',
  },
  overlay: {         // 无边框 Live2D 悬浮展台
    visible: false,
    x: null,         // null = 自动放到右下角
    y: null,
    width: 380,
    height: 640,
    scale: 0.45,
    opacity: 1,
    interactive: false,  // true = 角色本体也可点击（默认整窗鼠标穿透）
  },
  mc: {              // Minecraft AI 伙伴
    host: '127.0.0.1',
    port: 25565,
    username: 'AILEEN',
    autoReply: false,
  },
  language: 'en',    // 界面语言：en（默认）/ ja / zh
  stage: {           // Live2D 舞台视图偏好
    scale: 0.3,
  },
  chess: {           // 国际象棋
    level: 3,
    playerColor: 'white',
    banter: false,
    fenStack: [],
  },
  // 长期记忆与知识库的语义检索（与对话用的 LLM 分开配置）
  embedding: {
    enabled: true,                                  // 关掉退化关键词检索
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    customBaseUrl: false,
    apiKey: '',
    model: 'text-embedding-3-small',
    batchSize: 16,
  },
  memoryCfg: {         // 长期记忆（关于用户与 AI 的关系）
    enabled: true,
    maxContextTokens: 800,
    minImportance: 0.45,
    perCharacter: true,                             // 每个角色一份记忆
  },
  knowledgeCfg: {      // 知识库（外部资料 / 文档）
    enabled: true,
    maxContextTokens: 1200,
    topK: 5,
    chunkTokens: 500,
    chunkOverlapTokens: 80,
  },
  agent: {           // Coding Agent（第一版：单 Agent + Tool Calling）
    workspace: '',           // 空 = 用默认工作区（见 registerAgentIpc）
    requireMedium: true,     // 写文件/打补丁/git commit 是否要确认
    computerUse: false,      // 电脑控制总开关：开 = 对话走 Agent（Chat 作入口）
    // 0.8：授权模式（manual / batch / trust），有范围、有期限、可撤销
    authorization: {
      mode: 'manual',
      scope: 'task',         // task = 仅当前任务；persistent = 持续生效（有 TTL）
      allowHighRisk: false,  // 完全信任下是否也自动执行非不可逆的 HIGH
      tools: null,
      workspace: '',
      expiresAt: null,
      grantedAt: null,
      revokedAt: null,
    },
    // 0.8：预算与恢复
    maxRounds: 20,           // 单「段」轮数上限
    roundBudget: 60,         // 任务总轮数预算（用尽 → 保存检查点并暂停，可续跑）
    maxRetries: 1,           // 只读工具失败后的自动重试次数
    readOnlyParallel: true,  // 同轮只读工具是否受控并行
  },
};

function ensureDirs() {
  for (const d of [MODELS_DIR, CHARACTERS_DIR, AVATARS_DIR, DATA_DIR, CHATS_DIR]) {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  }
}

// ------------------------------------------------------------
// 设置与 API Key 存储 —— 实现在 src/main/storage/settings-store.cjs
//
// 这里只负责「把依赖接上」：数据目录、默认设置、safeStorage、脱敏规则。
// 密钥相关的三条边界（明文兼容/加密落盘/渲染层永远拿脱敏副本）都在那个文件里。
// ------------------------------------------------------------
const { SECRET_PATHS, SECRET_PREFIX, SECRET_CLEAR, redactSecrets, resolveSecretPatch } = require('./shared/secrets.cjs');

const settingsStore = createSettingsStore({
  settingsFile: SETTINGS_FILE,
  dataDir: DATA_DIR,
  modelsDir: MODELS_DIR,
  charactersDir: CHARACTERS_DIR,
  appRoot: APP_ROOT,
  defaultSettings: DEFAULT_SETTINGS,
  ensureDirs,
  safeStorage,
  secrets: { SECRET_PATHS, SECRET_PREFIX, redactSecrets },
  log: (msg) => console.log('[settings] ' + msg),
});

const {
  encryptionAvailable,
  settingsForRenderer,
  migrateSecretsToEncrypted,
  readSettings,
  writeSettings,
  migrateLegacyData,
} = settingsStore;

// ------------------------------------------------------------
// 本地静态文件服务（Live2D 模型 / 头像）—— 实现在 src/main/server/static-server.cjs
// ------------------------------------------------------------
let modelServer = null;
let modelBaseUrl = 'http://127.0.0.1:0';

async function startModelServer() {
  const srv = await startStaticServer({
    modelsDir: MODELS_DIR,
    avatarsDir: AVATARS_DIR,
    log: (msg) => console.log('[server] ' + msg),
  });
  modelServer = srv.server;
  modelBaseUrl = srv.baseUrl;
}

// ------------------------------------------------------------
// 模型扫描：递归查找 *.model3.json / *.model.json
// ------------------------------------------------------------
function scanModels(dir, prefix) {
  const results = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...scanModels(full, prefix ? prefix + '/' + entry.name : entry.name));
      // 注意：入口文件本身就叫 model.json / model3.json 的模型（Cubism 2 常见命名）也要能扫到，
      // 原来的正则要求「model」前面必须有一个字符，会把这类模型整个漏掉。
    } else if (entry.isFile() && /^(?:model3?\.json|.+\.model3?\.json)$/i.test(entry.name)) {
      const rel = (prefix ? prefix + '/' : '') + entry.name;
      results.push({
        name: prefix || entry.name.replace(/\.?model3?\.json$/i, '') || entry.name,
        file: rel.replace(/\\/g, '/'),
        url: modelBaseUrl + '/models/' + rel.replace(/\\/g, '/'),
      });
    }
  }
  return results;
}

// ------------------------------------------------------------
// 从 ZIP 导入 Live2D 模型
//
// 用户下载到的模型基本都是 zip 包（Booth / GitHub / 网盘），让他先手动解压再「选文件夹」
// 是多余的一步。这里直接吃 zip：解到 models/ 下的临时目录 → 找到 model3.json / model.json
// → 把「模型根目录」整个挪成 models/<名字>/ → 清掉临时目录。
// 任何一步失败都把临时目录删干净，绝不在 models/ 里留半成品。
// ------------------------------------------------------------
const MAX_MODEL_ZIP_BYTES = 200 * 1024 * 1024;

/** models/ 里取一个不重名的目录名 */
function uniqueModelDirName(base) {
  const clean = sanitizeFileName(String(base || 'model')).replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'model';
  let name = clean;
  for (let i = 2; fs.existsSync(path.join(MODELS_DIR, name)) && i < 999; i += 1) name = clean + '-' + i;
  return name;
}

/** Live2D 配置的最小合法性检查：能解析成对象，并且带着 Cubism 2/3/4 的特征字段 */
function looksLikeLive2dConfig(file) {
  try {
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!json || typeof json !== 'object') return false;
    return !!(json.FileReferences || json.model || json.Version || json.motions || json.physics);
  } catch (err) {
    return false;
  }
}

/**
 * 把一个 zip 文件安装成 models/<名字>/。
 * @returns {{ name: string, file: string, files: number }}
 */
function importModelZipFile(zipPath) {
  const src = path.resolve(String(zipPath || ''));
  if (!/\.zip$/i.test(src)) throw new Error('只支持 .zip 压缩包');
  let stat = null;
  try { stat = fs.statSync(src); } catch (err) { throw new Error('找不到这个 ZIP 文件'); }
  if (!stat.isFile()) throw new Error('这不是一个文件');
  if (stat.size > MAX_MODEL_ZIP_BYTES) throw new Error('ZIP 太大（超过 200MB），模型不需要这么大');

  const buf = fs.readFileSync(src);
  const tmp = fs.mkdtempSync(path.join(MODELS_DIR, '.import-'));
  try {
    const out = extractZipBuffer(buf, tmp);
    if (!out.modelJsons.length) throw new Error('这个 ZIP 里没有 Live2D 的 model3.json / model.json');
    // 取层级最浅的那个配置（zip 里常有一层同名外壳目录）
    const shallowest = out.modelJsons
      .slice()
      .sort((a, b) => a.split('/').length - b.split('/').length)[0];
    const rootRel = path.posix.dirname(shallowest);
    const modelRoot = rootRel === '.' ? tmp : path.join(tmp, rootRel.split('/').join(path.sep));
    const configFile = path.join(modelRoot, path.posix.basename(shallowest));
    if (!looksLikeLive2dConfig(configFile)) throw new Error('ZIP 里的 model3.json 看起来不是有效的 Live2D 配置');

    const baseName = path.basename(modelRoot) === path.basename(tmp)
      ? path.basename(src, path.extname(src))
      : path.basename(modelRoot);
    const name = uniqueModelDirName(baseName);
    const dest = path.join(MODELS_DIR, name);
    if (modelRoot === tmp) {
      // 配置就在 zip 根目录：把临时目录直接改名
      fs.renameSync(tmp, dest);
    } else {
      fs.renameSync(modelRoot, dest);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    fs.mkdirSync(dest, { recursive: true });
    const rel = path.relative(MODELS_DIR, path.join(dest, path.posix.basename(shallowest)))
      .split(path.sep).join('/');
    return { name, file: rel, files: out.files.length };
  } catch (err) {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (err2) { /* 删不掉也没别的办法 */ }
    throw err;
  }
}

// ------------------------------------------------------------
// 角色卡读写（characters/*.json）
// ------------------------------------------------------------
function listCharacters() {
  ensureDirs();
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(CHARACTERS_DIR, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(CHARACTERS_DIR, entry.name), 'utf8'));
      out.push({ file: entry.name, data });
    } catch (e) {
      console.warn('[characters] skip broken card:', entry.name, e.message);
    }
  }
  return out;
}

// ------------------------------------------------------------
// 窗口
// ------------------------------------------------------------
// ------------------------------------------------------------
// 无边框 Live2D 悬浮展台（额外开一个窗口，角色浮在桌面上）
// 设计要点：
//   1) 透明 + 无边框 + 置顶 + 不抢焦点（focusable:false / showInactive）
//   2) 默认整窗「鼠标穿透」：只有光标进入渲染层上报的交互热区（右下角手柄/工具栏）
//      时才接收鼠标事件 —— 所以角色不会挡住底下的任何操作
//   3) 主进程每 250ms 读一次真实光标位置做兜底判定，避免卡在「可接收」状态
//   4) 拖拽走 IPC + screen.getCursorScreenPoint()，跨 DPI 稳定，且拖拽期间强制接收事件
//   5) 位置 / 尺寸 / 透明度 / 可点击开关全部持久化到 settings.overlay
// ------------------------------------------------------------
let overlayWin = null;
let overlayIgnoring = false;
let overlayHit = null;        // 渲染层上报的交互热区（窗口内 CSS 像素）
let overlayDrag = null;       // { dx, dy }
let overlayWatch = null;
let overlayInteractive = false;
let overlayModel = null;      // 当前同步给悬浮窗的模型 { url, name }
let overlayPersistTimer = null;
let overlayIgnoreRequests = [];
let overlayExpectedSize = null;   // 程序化设定的尺寸（唯一合法尺寸；也是落盘要存的值）
let overlayDragLast = null;       // 上一次已应用的位置（重复坐标不重复 setPosition）
let overlayGuardSize = null;      // 尺寸守卫要弹回的目标：比 expected 宽松，会吸收跨屏 DPI 变化
let overlayProgrammaticUntil = 0; // 这段时间内的 resize 事件视为程序化行为

function overlaySettings() {
  const s = readSettings();
  return (s && s.overlay) || {};
}

/** 展台窗口的尺寸边界：默认多大、最大能多大（任何一个都不该「占领整个屏幕」） */
const OVERLAY_SIZE = {
  defaultWidth: 400,
  defaultHeight: 640,
  minWidth: 240,
  minHeight: 380,
  /**
   * 屏幕的比例上限：宽度最多 72%，高度最多 92%。
   *
   * 历史：先是 1400×1600（等于在 1536×864 的屏上铺满桌面，用户原话「直接占领了整个屏幕」），
   * 然后收紧到 40%/80%（≤720×900）—— 收紧之后用户又反馈「显示最大值还是太小」。
   * 现在放宽到 72%/92%，但**底边仍然留 28px 缝**（OVERLAY_BOTTOM_GAP），
   * 并且最终一定被 clampOverlayPosition() 整个钳进工作区，所以「大」和「不挡任务栏」能同时成立。
   */
  maxWidthRatio: 0.72,
  maxHeightRatio: 0.92,
  /** 绝对上限（超大屏上也不让它铺满整块屏） */
  absMaxWidth: 1200,
  absMaxHeight: 1280,
};

/** 把一组宽高钳进合法范围（设置里的旧值、＋/－ 按钮、自检都走它） */
function clampOverlaySize(width, height) {
  const area = screen.getPrimaryDisplay().workArea;
  const maxW = Math.max(OVERLAY_SIZE.minWidth, Math.min(OVERLAY_SIZE.absMaxWidth, Math.round(area.width * OVERLAY_SIZE.maxWidthRatio)));
  const maxH = Math.max(OVERLAY_SIZE.minHeight, Math.min(OVERLAY_SIZE.absMaxHeight, Math.round(area.height * OVERLAY_SIZE.maxHeightRatio)));
  const w = Number(width);
  const h = Number(height);
  return {
    width: Math.min(Math.max(Math.round(Number.isFinite(w) && w > 0 ? w : OVERLAY_SIZE.defaultWidth), OVERLAY_SIZE.minWidth), maxW),
    height: Math.min(Math.max(Math.round(Number.isFinite(h) && h > 0 ? h : OVERLAY_SIZE.defaultHeight), OVERLAY_SIZE.minHeight), maxH),
  };
}

function overlayBounds() {
  const o = overlaySettings();
  const area = screen.getPrimaryDisplay().workArea;
  // 尺寸/坐标都要钳制：历史版本被拖大过，或换了更小的显示器，都不能让窗口跑到屏幕外或铺满桌面
  // （用户报过「直接占领了整个屏幕」—— 那时上限是 1400×1600，几乎等于整块屏）
  const { width, height } = clampOverlaySize(o.width, o.height);
  const defX = area.x + area.width - width - 28;
  const defY = area.y + area.height - height - 28;
  const rawX = typeof o.x === 'number' ? o.x : defX;
  const rawY = typeof o.y === 'number' ? o.y : defY;
  // 位置也必须**整个落在工作区内**：以前允许露到屏幕外，结果就是「挡住任务栏」。
  const pos = clampOverlayPosition(rawX, rawY, width, height);
  return { x: pos.x, y: pos.y, width, height };
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** 唯一合法的改尺寸入口：登记期望尺寸 → 临时解禁 → setBounds → 立刻锁回 */
async function applyOverlayBounds(next) {
  if (!overlayWin || overlayWin.isDestroyed()) return null;
  overlayExpectedSize = { width: next.width, height: next.height };
  overlayGuardSize = { width: next.width, height: next.height };
  overlayProgrammaticUntil = Date.now() + 900;
  // 位置也要钳：改大之后右下角可能会顶出工作区（压到任务栏上）
  const pos = clampOverlayPosition(next.x, next.y, next.width, next.height);
  const target = { x: pos.x, y: pos.y, width: next.width, height: next.height };
  const locked = !overlayWin.isResizable();
  if (locked) { overlayWin.setResizable(true); await sleepMs(50); }
  overlayWin.setBounds(target);
  await sleepMs(50);
  if (locked) { overlayWin.setResizable(false); }
  reassertOverlayIgnore();
  return overlayWin.getBounds();
}

/** 工具条 −/＋ 的入口：以右下角为锚点缩放（尺寸同样受 clampOverlaySize 约束） */
async function resizeOverlayBy(dw, dh) {
  if (!overlayWin || overlayWin.isDestroyed()) return null;
  const b = overlayWin.getBounds();
  const { width, height } = clampOverlaySize(b.width + dw, b.height + dh);
  if (width === b.width && height === b.height) return b;
  const r = await applyOverlayBounds({
    x: b.x + (b.width - width),
    y: b.y + (b.height - height),
    width,
    height,
  });
  persistOverlayBounds();
  return r;
}

/** 绝对尺寸（设置里的「展台大小」用）：保持当前左上角，尺寸钳进合法范围 */
async function setOverlaySize(width, height) {
  if (!overlayWin || overlayWin.isDestroyed()) return null;
  const b = overlayWin.getBounds();
  const size = clampOverlaySize(width, height);
  if (size.width === b.width && size.height === b.height) return b;
  const r = await applyOverlayBounds({ x: b.x, y: b.y, width: size.width, height: size.height });
  persistOverlayBounds();
  return r;
}

function persistOverlayBounds() {
  if (overlayPersistTimer) clearTimeout(overlayPersistTimer);
  overlayPersistTimer = setTimeout(() => {
    overlayPersistTimer = null;
    if (!overlayWin || overlayWin.isDestroyed()) return;
    // 拖动中不落盘：`moved` 每次移动都会来一遍，一直写设置既没必要也会跟拖动抢主线程。
    // 拖动结束（dragEnd / 超时兜底）会自己调一次 persistOverlayBounds。
    if (overlayDrag) { persistOverlayBounds(); return; }
    const b = overlayWin.getBounds();
    // 尺寸要存「程序化设定的值」，不能存 Windows 回读的实际值：
    // 无边框窗口带隐形边框，回读值比请求值大 1~6px；
    // 存回读值的话，下次启动拿这个更大的值再请求，又再大几像素 ——
    // 每轮增长一点，表现出来就是「窗口自己越变越大」。
    const size = overlayExpectedSize || { width: b.width, height: b.height };
    try { writeSettings({ overlay: { x: b.x, y: b.y, width: size.width, height: size.height } }); }
    catch (err) { console.error('[overlay] persist failed:', err); }
  }, 400);
}

function broadcastOverlayState() {
  const visible = !!(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible());
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('overlay:state', { visible, interactive: overlayInteractive });
  }
}

/**
 * 强制重申一遍穿透状态。
 * setResizable() 在 Windows 上会重建窗口样式，穿透状态可能被一并重置，
 * 所以每次程序化改完尺寸都要重申一次，不能依赖缓存。
 */
function reassertOverlayIgnore() {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  overlayIgnoring = null; // 让 setOverlayIgnore 一定真的调用一次
  setOverlayIgnore(!overlayShouldCapture());
}

// 拖拽超时兜底：正常情况下 pointermove 会不停刷新它。
// 万一 pointerup 丢了（窗口中途改尺寸、指针捕获失效…），overlayDrag 会一直是 set 状态，
// overlayShouldCapture() 就永远返回 true —— 展台会永久吃掉鼠标，底下全点不动。
let overlayDragTimer = null;
/**
 * 拖动超时兜底。
 *
 * 以前这里到点就直接把 `overlayDrag` 扔掉 —— 但「4 秒没动」不等于「pointerup 丢了」：
 * 用户完全可能按着把手停一会儿再拖。那样一扔会中途把穿透状态改回去，
 * 鼠标捕获也跟着断，拖动就断在中间（真机表现：拖到一半开始抖/不动了）。
 * 所以现在到点先问渲染层「人还按着吗」，按着就续期；真丢了才收尾。
 */
function armDragTimeout() {
  if (overlayDragTimer) clearTimeout(overlayDragTimer);
  overlayDragTimer = setTimeout(async () => {
    overlayDragTimer = null;
    if (!overlayDrag) return;
    let stillDragging = false;
    try {
      if (overlayWin && !overlayWin.isDestroyed()) {
        stillDragging = !!(await overlayWin.webContents.executeJavaScript(
          'window.__AILEEN_OVERLAY_DRAGGING ? window.__AILEEN_OVERLAY_DRAGGING() : false',
        ));
      }
    } catch (err) { stillDragging = false; }
    if (stillDragging) { armDragTimeout(); return; }
    if (overlayDrag) {
      const drop = overlayDragLast;
      overlayDrag = null;
      overlayDragLast = null;
      destroyOverlayGhost();
      // 和正常松手一样：把提示框的位置落到展台上
      if (drop && overlayWin && !overlayWin.isDestroyed()) {
        const b = overlayWin.getBounds();
        const pos = clampOverlayPosition(drop.x, drop.y, b.width, b.height);
        overlayWin.setPosition(pos.x, pos.y, false);
        overlayGuardSize = { width: b.width, height: b.height };
      }
      persistOverlayBounds();
      reassertOverlayIgnore();
    }
  }, 8000);
}

function setOverlayIgnore(ignore) {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  if (overlayIgnoring === ignore) return;
  if (overlayIgnoring === null) overlayIgnoring = !ignore; // 走完下面这次调用
  overlayIgnoring = ignore;
  overlayWin.setIgnoreMouseEvents(ignore, { forward: true });
}

/**
 * 光标位置的唯一入口。
 * 平时就是 `screen.getCursorScreenPoint()`；自检可以临时换成一个假光标，
 * 这样「窗口是否精确跟到最新光标位置」就能被确定性地断言（真机没法托着鼠标跑脚本）。
 */
let overlayCursorProvider = null;
function overlayCursorPoint() {
  if (typeof overlayCursorProvider === 'function') {
    try { return overlayCursorProvider(); } catch (err) { /* 回退到真光标 */ }
  }
  return screen.getCursorScreenPoint();
}

/** 光标是否落在渲染层上报的交互热区内（该热区在窗口内坐标下恒定，与鼠标当前位置无关） */
function overlayCursorInHit() {
  if (!overlayWin || overlayWin.isDestroyed()) return false;
  if (!overlayHit || overlayHit.w <= 0 || overlayHit.h <= 0) return false;
  const pt = overlayCursorPoint();
  const b = overlayWin.getBounds();
  const x = pt.x - b.x;
  const y = pt.y - b.y;
  return x >= overlayHit.x && x <= overlayHit.x + overlayHit.w &&
         y >= overlayHit.y && y <= overlayHit.y + overlayHit.h;
}

/** 当前是否应该接收鼠标：拖拽中 / 主动开启可点击 / 光标落在交互热区内 */
function overlayShouldCapture() {
  if (!overlayWin || overlayWin.isDestroyed()) return false;
  if (overlayDrag) return true;
  if (overlayInteractive) return true;
  return overlayCursorInHit();
}

function startOverlayWatch() {
  if (overlayWatch) return;
  overlayWatch = setInterval(() => {
    if (!overlayWin || overlayWin.isDestroyed()) { stopOverlayWatch(); return; }
    setOverlayIgnore(!overlayShouldCapture());
    pushOverlayGaze();
  }, 250);
}

function stopOverlayWatch() {
  if (overlayWatch) { clearInterval(overlayWatch); overlayWatch = null; }
}

/**
 * 把「精细控制」这一组推给展台。
 * 设置页保存后（settings:set）与展台创建时都走这里 —— 改完立刻生效，不用重开窗口。
 */
function pushOverlayLive2D() {
  if (!overlayWin || overlayWin.isDestroyed()) return false;
  try {
    overlayWin.webContents.send('overlay:live2d', readSettings().live2d || {});
    return true;
  } catch (err) { return false; }
}

/**
 * 视线跟随：把真实光标（相对展台窗口的坐标）送给渲染层，由它调 model.focus()。
 * 展台窗口自己收不到 pointermove（大部分时候整窗鼠标穿透），所以只能由主进程喂。
 */
function pushOverlayGaze() {
  if (!overlayWin || overlayWin.isDestroyed() || !overlayWin.isVisible()) return;
  const cfg = readSettings().live2d || {};
  if (!cfg.focusFollow) return;
  try {
    const pt = overlayCursorPoint();
    const b = overlayWin.getBounds();
    overlayWin.webContents.send('overlay:gaze', { x: pt.x - b.x, y: pt.y - b.y });
  } catch (err) { /* 窗口刚销毁 */ }
}

// ------------------------------------------------------------
// 拖动提示框（ghost）
//
// 用户要求：拖动时「不需要窗口和模型实时动，留个提示框就行」。
// 所以拖动过程中真正跟手移动的只是这个**透明的小窗口**（只画一个虚线轮廓），
// 展台窗口连同一整块 Live2D 画布原地不动 —— 不触发重绘，也就不卡不闪；
// 松手时才把展台窗口一次性挪到提示框的位置。
// ------------------------------------------------------------
let overlayGhost = null;
const DRAG_HINT_TEXT = { zh: '拖动中 · 松手放下', en: 'Moving · release to drop', ja: '移動中 · 離して配置' };

function dragHintText() {
  let lang = 'zh';
  try { lang = readSettings().language || 'zh'; } catch (err) { lang = 'zh'; }
  return DRAG_HINT_TEXT[lang] || DRAG_HINT_TEXT.en;
}

function createOverlayGhost() {
  if (overlayGhost && !overlayGhost.isDestroyed()) return overlayGhost;
  if (!overlayWin || overlayWin.isDestroyed()) return null;
  const b = overlayWin.getBounds();
  overlayGhost = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    title: 'AILEEN Drag Preview',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  try { overlayGhost.setIgnoreMouseEvents(true); } catch (err) { /* ignore */ }
  try { overlayGhost.setAlwaysOnTop(true, 'screen-saver'); } catch (err) { /* ignore */ }
  const ghostPath = path.join(APP_ROOT, 'dist', 'ghost.html');
  const label = dragHintText();
  if (!process.env.AILEEN_DEV_URL && fs.existsSync(ghostPath)) {
    overlayGhost.loadFile(ghostPath, { search: 'label=' + encodeURIComponent(label) });
  } else {
    // 兜底：万一没构建出 ghost.html，也别让拖动完全没有反馈
    const html = '<body style="margin:0;height:100vh;box-sizing:border-box;background:transparent;'
      + 'border:2px dashed rgba(200,120,152,.9);border-radius:18px;pointer-events:none"></body>';
    overlayGhost.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  }
  overlayGhost.once('ready-to-show', () => {
    if (overlayGhost && !overlayGhost.isDestroyed()) overlayGhost.showInactive();
  });
  overlayGhost.on('closed', () => { overlayGhost = null; });
  return overlayGhost;
}

function moveOverlayGhost(pos) {
  if (!overlayGhost || overlayGhost.isDestroyed()) return false;
  try {
    overlayGhost.setPosition(Math.round(pos.x), Math.round(pos.y));
    return true;
  } catch (err) {
    return false;
  }
}

function destroyOverlayGhost() {
  if (overlayGhost && !overlayGhost.isDestroyed()) overlayGhost.destroy();
  overlayGhost = null;
}

/** 把目标位置钳进「离光标最近的那块屏幕」的工作区：绝不压到任务栏上 */
/**
 * 窗口离任务栏至少留这么多像素。
 * 只钳到工作区边界是不够的：窗口底边正好贴着任务栏，角色的脚看起来就「站在任务栏上」。
 */
const OVERLAY_BOTTOM_GAP = 28;

/** 把目标位置钳进「离光标最近的那块屏幕」的工作区：绝不压到任务栏，底部还留一条缝 */
function clampOverlayPosition(x, y, width, height) {
  const probe = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
  let area = null;
  try { area = screen.getDisplayNearestPoint(probe).workArea; } catch (err) { area = null; }
  if (!area) area = screen.getPrimaryDisplay().workArea;
  const maxX = area.x + area.width - width;
  // 底部额外留缝：贴着工作区底边 = 脚踩在任务栏上
  const maxY = area.y + area.height - height - OVERLAY_BOTTOM_GAP;
  return {
    x: Math.round(Math.min(Math.max(x, area.x), Math.max(area.x, maxX))),
    y: Math.round(Math.min(Math.max(y, area.y), Math.max(area.y, maxY))),
  };
}

function destroyOverlayWindow() {
  destroyOverlayGhost();
  stopOverlayWatch();
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.destroy();
  overlayWin = null;
  overlayIgnoring = false;
  overlayHit = null;
  overlayDrag = null;
  overlayDragLast = null;
  overlayGuardSize = null;
  overlayExpectedSize = null;
  writeSettings({ overlay: { visible: false } });
  broadcastOverlayState();
}

function createOverlayWindow() {
  if (overlayWin && !overlayWin.isDestroyed()) return overlayWin;
  // 刻意不恢复上次的「角色可点击」：那是使用时临时开的开关。
  // 如果持久化，上次误开一次，之后每次启动展台都会吃掉桌面点击 —— 表现就是「点都点不了」。
  overlayInteractive = false;
  const overlayPath = path.join(APP_ROOT, 'dist', 'overlay.html');
  if (!process.env.AILEEN_DEV_URL && !fs.existsSync(overlayPath)) {
    console.error('[overlay] 缺少构建产物 dist/overlay.html，请先 npm run build');
    return null;
  }
  overlayWin = new BrowserWindow(Object.assign({}, overlayBounds(), {
    title: 'AILEEN Stage',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    // 尺寸只允许用工具条的 −/＋ 改，用户不能自己拖边/拖角/贴边缩放。
    // resizable:false 会让 Windows 忽略 setBounds 的尺寸变化，所以程序化改尺寸时
    // 走「临时解禁 → setBounds → 立刻锁回」的流程（见 resizeOverlayBy）。
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    acceptFirstMouse: true,
    show: false,
    webPreferences: {
      preload: path.join(APP_ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  }));
  try {
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
    overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch (err) { /* 某些平台不支持，忽略 */ }
  overlayExpectedSize = { width: overlayWin.getBounds().width, height: overlayWin.getBounds().height };
  overlayGuardSize = { width: overlayExpectedSize.width, height: overlayExpectedSize.height };
  overlayIgnoring = false;
  setOverlayIgnore(true);
  startOverlayWatch();
  if (process.env.AILEEN_DEV_URL) {
    overlayWin.loadURL(process.env.AILEEN_DEV_URL.replace(/\/+$/, '') + '/overlay.html');
  } else {
    overlayWin.loadFile(overlayPath);
  }
  overlayWin.once('ready-to-show', () => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    overlayWin.showInactive();
    startOverlayWatch();
    if (overlayModel) overlayWin.webContents.send('overlay:model', overlayModel);
    pushOverlayLive2D();
    broadcastOverlayState();
  });
  // 兜底：即使用户缩放被系统绕过了，也不允许尺寸变成非程序化的值（直接弹回）
  overlayWin.on('will-resize', (e) => { e.preventDefault(); });
  overlayWin.on('maximize', () => { try { overlayWin.unmaximize(); } catch (err) { /* ignore */ } });
  overlayWin.on('resize', () => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    const b = overlayWin.getBounds();
    // 拖动过程中出现的尺寸变化只有一个合法来源：跨显示器后 Windows 按新 DPI 重算 DIP 尺寸
    //（物理尺寸没变，120/150% 缩放屏上 DIP 值就是会不同）。这时要把新尺寸登记下来，
    // 而不是拽回旧值 —— 拽回去会和系统反复互相纠正，画面就闪、尺寸就「乱跳」。
    if (overlayDrag) {
      overlayGuardSize = { width: b.width, height: b.height };
      return;
    }
    if (Date.now() < overlayProgrammaticUntil) return;
    const exp = overlayGuardSize || overlayExpectedSize;
    if (exp && (Math.abs(b.width - exp.width) > 4 || Math.abs(b.height - exp.height) > 4)) {
      overlayProgrammaticUntil = Date.now() + 400;
      overlayWin.setBounds({ x: b.x, y: b.y, width: exp.width, height: exp.height });
      reassertOverlayIgnore();
    }
  });
  overlayWin.on('moved', persistOverlayBounds);
  overlayWin.on('resized', persistOverlayBounds);
  overlayWin.on('closed', () => { overlayWin = null; stopOverlayWatch(); });
  return overlayWin;
}

function toggleOverlayWindow() {
  if (overlayWin && !overlayWin.isDestroyed()) { destroyOverlayWindow(); return false; }
  const w = createOverlayWindow();
  if (!w) return false;
  writeSettings({ overlay: { visible: true } });
  return true;
}

function registerOverlayIpc() {
  handle('overlay:status', () => ({
    visible: !!(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible()),
    interactive: overlayInteractive,
  }));
  handle('overlay:toggle', () => toggleOverlayWindow());
  handle('overlay:hide', () => { destroyOverlayWindow(); return false; });
  handle('overlay:hitArea', (_e, rect) => {
    if (!rect || typeof rect !== 'object') { overlayHit = null; return null; }
    overlayHit = {
      x: Number(rect.x) || 0,
      y: Number(rect.y) || 0,
      w: Math.max(0, Number(rect.w) || 0),
      h: Math.max(0, Number(rect.h) || 0),
    };
    return overlayHit;
  });
  handle('overlay:setIgnore', (_e, ignore) => {
    overlayIgnoreRequests.push({ at: Date.now(), ignore: !!ignore, inHit: overlayCursorInHit() });
    if (overlayIgnoreRequests.length > 40) overlayIgnoreRequests.shift();
    // 渲染层要求「接收鼠标」时，主进程用真实光标位置复核一遍：
    // 渲染层刚加载完时 #ov-tools 可能还没排版（getBoundingClientRect 全 0），
    // 那会被误判成「光标在把手上」，导致整窗突然不穿透、挡住桌面操作。
    if (ignore === false && !overlayInteractive && !overlayDrag && !overlayCursorInHit()) {
      return overlayIgnoring;
    }
    setOverlayIgnore(!!ignore);
    return overlayIgnoring;
  });
  handle('overlay:interactive', (_e, on) => {
    overlayInteractive = !!on;
    // 只影响本次运行，不写进设置（见上面的理由）
    setOverlayIgnore(!overlayShouldCapture());
    broadcastOverlayState();
    return overlayInteractive;
  });
  // Live2D 热键 / 部件状态（按模型分开存）—— 落在设置文件里，退出方式再粗暴也不会丢
  // 展台「上次用多大」：打开时按它恢复，所以不用每次都重新测量适配
  validatedHandle('live2d:getLayout', (_e, payload) => {
    const key = String((payload && payload.modelKey) || '');
    if (!key) return null;
    const byModel = (readSettings().live2dLayout || {}).byModel || {};
    return byModel[key] || null;
  });
  validatedHandle('live2d:setLayout', (_e, payload) => {
    const key = String((payload && payload.modelKey) || '');
    if (!key) return false;
    const next = {
      scale: Number(payload.scale),
      fx: Number(payload.fx),
      fy: Number(payload.fy),
      drawn: Array.isArray(payload.drawn) ? payload.drawn.map((n) => Math.round(Number(n) || 0)) : null,
      updatedAt: Date.now(),
    };
    if (!Number.isFinite(next.scale) || next.scale <= 0) return false;
    const cur = (readSettings().live2dLayout || {}).byModel || {};
    writeSettings({ live2dLayout: { byModel: Object.assign({}, cur, { [key]: next }) } });
    return true;
  });
  validatedHandle('live2d:getState', (_e, payload) => {
    const key = String((payload && payload.modelKey) || '');
    if (!key) return null;
    const byModel = (readSettings().live2dState || {}).byModel || {};
    return byModel[key] || null;
  });
  validatedHandle('live2d:setState', (_e, payload) => {
    const key = String((payload && payload.modelKey) || '');
    if (!key) return false;
    const next = {
      activeExpressions: Array.isArray(payload.activeExpressions) ? payload.activeExpressions : [],
      hiddenParts: Array.isArray(payload.hiddenParts) ? payload.hiddenParts : [],
      updatedAt: Date.now(),
    };
    const cur = (readSettings().live2dState || {}).byModel || {};
    writeSettings({ live2dState: { byModel: Object.assign({}, cur, { [key]: next }) } });
    return true;
  });
  // Live2D 显示区域（Viewport）：按模型独立保存，读/写都走这里。
  // 注意：它**只**记录四边裁切百分比，与模型缩放/位置（live2dLayout）分开存。
  validatedHandle('overlay:getViewport', (_e, payload) => {
    const key = String((payload && payload.modelKey) || '');
    if (!key) return { viewport: null };
    const byModel = (readSettings().live2dViewport || {}).byModel || {};
    return { viewport: byModel[key] ? Object.assign({}, byModel[key]) : null };
  });
  validatedHandle('overlay:setViewport', (_e, payload) => {
    const key = String((payload && payload.modelKey) || '');
    if (!key) return { ok: false, error: 'no-model-key' };
    const cfg = viewportCfg.normalizeViewport(payload && payload.viewport);
    const cur = (readSettings().live2dViewport || {}).byModel || {};
    const next = Object.assign({}, cur);
    // 「恢复默认」= 清掉这个模型的记录，而不是存一份全 0。
    //
    // ⚠️ 这里**不能**用 `delete next[key]`：writeSettings 是 deepMerge(current, 传入)，
    // 传一个「少了某个键」的对象等于没删（旧的键还在 current 里，合并后原样留着）。
    // 真机上踩到过：点「恢复默认」后界面不裁了，但 settings.json 里那条百分比又回来了。
    // 置成 undefined 才能穿过 deepMerge（JSON.stringify 会丢掉 undefined，normalize 也会跳过它）。
    if (!cfg.enabled) next[key] = undefined;
    else next[key] = Object.assign({}, cfg, { updatedAt: Date.now() });
    writeSettings({ live2dViewport: { byModel: next } });
    return { ok: true, viewport: cfg };
  });
  validatedHandle('overlay:setModel', (_e, model) => {
    // key：相对 models/ 的稳定路径。展台用它当 localStorage 键 —— 不能用 url（端口每次随机）
    overlayModel = model && model.url
      ? { url: String(model.url), name: String(model.name || ''), key: String(model.key || model.file || '') }
      : null;
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('overlay:model', overlayModel);
    return true;
  });
  handle('overlay:getState', () => ({
    model: overlayModel,
    overlay: overlaySettings(),
    // 精细控制（画质/口型/口型增益/待机动作/视线跟随/物理/LOD/遮罩/帧率）
    live2d: readSettings().live2d || {},
    theme: readSettings().theme || {},
    // 展台与主窗口共享同一套外观：主题模式 + 强调色 + 减少动效
    appearance: readSettings().appearance || { mode: 'light', accent: 'rose' },
    language: readSettings().language || 'zh',
  }));
  // ---- 双窗口会话同步（0.8）----
  // 主窗口是会话的唯一所有者：它把消息/状态广播出去，展台只读地显示。
  handle('overlay:session', (_e, payload) => {
    if (!overlayWin || overlayWin.isDestroyed()) return false;
    try {
      overlayWin.webContents.send('overlay:session', payload);
      return true;
    } catch (err) {
      console.warn('[overlay] 会话广播失败：', err && err.message);
      return false;
    }
  });
  // 展台 → 主窗口：用户在小面板里说话 / 切语音 / 换模型，统一交给主窗口的协调器处理
  handle('overlay:request', (_e, payload) => {
    if (!mainWin || mainWin.isDestroyed()) return false;
    try {
      mainWin.webContents.send('overlay:request', payload);
      return true;
    } catch (err) {
      console.warn('[overlay] 请求转发失败：', err && err.message);
      return false;
    }
  });
  // 展台 →「打开主窗口」（用户主动点的，所以这里允许抢一次前台）
  handle('overlay:openMain', () => {
    if (!mainWin || mainWin.isDestroyed()) return false;
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.show();
    mainWin.focus();
    return true;
  });
  handle('overlay:resize', async (_e, payload) => {
    const dw = Math.round((payload && payload.dw) || 0);
    const dh = Math.round((payload && payload.dh) || 0);
    return resizeOverlayBy(dw, dh);
  });
  // 拖右下角把手改大小：和 −/＋ 走同一个入口（clampOverlaySize），落盘靠 persistOverlayBounds 的防抖
  handle('overlay:resizeTo', async (_e, payload) => {
    const width = Math.round(Number(payload && payload.width) || 0);
    const height = Math.round(Number(payload && payload.height) || 0);
    if (!width || !height) return null;
    return setOverlaySize(width, height);
  });
  handle('overlay:reset', async () => {
    if (!overlayWin || overlayWin.isDestroyed()) return null;
    // 重置 = 回到默认大小 + 屏幕右下角（以前只挪位置，尺寸还留着上次的，容易「回不去」）
    const { width, height } = clampOverlaySize(OVERLAY_SIZE.defaultWidth, OVERLAY_SIZE.defaultHeight);
    const area = screen.getPrimaryDisplay().workArea;
    const x = area.x + area.width - width - 28;
    const y = area.y + area.height - height - 28;
    writeSettings({ overlay: { x: null, y: null, width, height } });
    return await applyOverlayBounds({ x, y, width, height });
  });
  // 设置里的「展台大小」：给绝对宽高（同样会被 clamp，不可能撑满屏幕）
  handle('overlay:setSize', (_e, payload) => setOverlaySize(
    payload && payload.width,
    payload && payload.height,
  ));
  // 展台工具条面板里的模型微调倍率：落在 live2d.zoom（和设置页的 live2d.fit 相乘）
  handle('overlay:setZoom', (_e, payload) => {
    const raw = Number(payload && payload.zoom);
    const zoom = Math.min(1.25, Math.max(0.4, Number.isFinite(raw) ? raw : 1));
    writeSettings({ live2d: { zoom } });
    pushOverlayLive2D();
    return zoom;
  });
  // 主窗口 → 展台：TTS 音量包络（0..1），展台用它驱动嘴部参数
  handle('overlay:mouth', (_e, payload) => {
    const raw = Number(payload && payload.level);
    const level = Math.min(1, Math.max(0, Number.isFinite(raw) ? raw : 0));
    if (overlayWin && !overlayWin.isDestroyed()) {
      try { overlayWin.webContents.send('overlay:mouth', level); } catch (err) { /* 窗口刚关掉 */ }
    }
    return level;
  });
  handle('overlay:dragStart', () => {
    if (!overlayWin || overlayWin.isDestroyed()) return false;
    const pt = overlayCursorPoint();
    const b = overlayWin.getBounds();
    overlayDrag = { dx: pt.x - b.x, dy: pt.y - b.y };
    // 拖动过程中真正跟手的是提示框；这里只记它的起点（松手时才落到展台上）
    overlayDragLast = { x: b.x, y: b.y };
    // 尺寸守卫的目标：拖动期间窗口不移动，但跨屏时 DPI 可能重算，登记一下更稳
    overlayGuardSize = { width: b.width, height: b.height };
    createOverlayGhost();
    armDragTimeout();
    setOverlayIgnore(false);
    return true;
  });
  handle('overlay:dragMove', () => {
    if (!overlayDrag || !overlayWin || overlayWin.isDestroyed()) return false;
    // 位置由主进程按**当前真实光标**算，渲染层只负责说「该更新了」：
    // 这样即使事件堆积过时了，落到的也永远是最新位置。
    const pt = overlayCursorPoint();
    const b = overlayWin.getBounds();
    const pos = clampOverlayPosition(pt.x - overlayDrag.dx, pt.y - overlayDrag.dy, b.width, b.height);
    armDragTimeout();
    if (overlayDragLast && overlayDragLast.x === pos.x && overlayDragLast.y === pos.y) return true;
    overlayDragLast = pos;
    // 只挪提示框：展台（连同整块 Live2D 画布）原地不动，所以不会卡、不会闪
    if (!moveOverlayGhost(pos)) {
      // 提示框没起来（极少见）就退回旧行为，至少还能拖
      overlayWin.setPosition(pos.x, pos.y, false);
    }
    return true;
  });
  handle('overlay:dragEnd', () => {
    if (overlayDragTimer) { clearTimeout(overlayDragTimer); overlayDragTimer = null; }
    const drop = overlayDragLast;
    overlayDrag = null;
    overlayDragLast = null;
    destroyOverlayGhost();
    // 松手才真正把展台挪过去（一次 setPosition，不触发重绘/重排模型）
    if (drop && overlayWin && !overlayWin.isDestroyed()) {
      const b = overlayWin.getBounds();
      const pos = clampOverlayPosition(drop.x, drop.y, b.width, b.height);
      overlayWin.setPosition(pos.x, pos.y, false);
      overlayGuardSize = { width: b.width, height: b.height };
    }
    persistOverlayBounds();
    setOverlayIgnore(!overlayShouldCapture());
    return true;
  });
}

let mainWin = null;
let appMenuLang = '';
const updateService = createAutoUpdater({
  app,
  updater: autoUpdater,
  getWindow: () => mainWin,
  isSupported: () => app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE,
});

/** 给主窗口发菜单动作（渲染层执行） */
function sendMenuAction(action) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('menu:action', action);
}

// ------------------------------------------------------------
// 原生应用菜单（中文）：默认 autoHideMenuBar 隐藏，按 Alt 才出现。
// 旧版这里露出的是 Electron 默认英文菜单，属于明显的「菜单问题」。
// ------------------------------------------------------------
/** 原生菜单随界面语言重建；lang 省略时读设置 */
function buildAppMenu(lang) {
  const M = menuText(lang || readSettings().language || 'en');
  const template = [
    {
      label: M.app,
      submenu: [
        { label: M.about, click: () => sendMenuAction('about') },
        { label: M.datadir, click: () => sendMenuAction('datadir') },
        { type: 'separator' },
        { role: 'quit', label: M.quit },
      ],
    },
    {
      label: M.edit,
      submenu: [
        { role: 'undo', label: M.undo },
        { role: 'redo', label: M.redo },
        { type: 'separator' },
        { role: 'cut', label: M.cut },
        { role: 'copy', label: M.copy },
        { role: 'paste', label: M.paste },
        { role: 'selectAll', label: M.selectAll },
      ],
    },
    {
      label: M.character,
      submenu: [
        { label: M.newCard, accelerator: 'CmdOrCtrl+N', click: () => sendMenuAction('new-card') },
        { label: M.importCard, accelerator: 'CmdOrCtrl+O', click: () => sendMenuAction('import-card') },
        { type: 'separator' },
        { label: M.clearChat, click: () => sendMenuAction('clear-chat') },
      ],
    },
    {
      label: M.settingsGroup,
      submenu: [
        { label: M.settings, accelerator: 'CmdOrCtrl+,', click: () => sendMenuAction('settings') },
        { label: M.llm, click: () => sendMenuAction('llm') },
        { label: M.tts, click: () => sendMenuAction('tts') },
        { label: M.stt, click: () => sendMenuAction('stt') },
        { label: M.perform, click: () => sendMenuAction('perform') },
        { label: M.personaStudio, click: () => sendMenuAction('persona') },
        { label: M.model, click: () => sendMenuAction('model') },
        { label: M.theme, click: () => sendMenuAction('theme') },
      ],
    },
    {
      label: M.stageGroup,
      submenu: [
        { label: M.toggleStage, accelerator: 'CmdOrCtrl+Shift+S', click: () => toggleOverlayWindow() },
        { label: M.fixClickThrough, click: () => {
          // 逃生阀：万一展台卡在「接收鼠标」状态把桌面点击全吃了，这里一键恢复穿透
          overlayInteractive = false;
          overlayDrag = null;
          if (overlayDragTimer) { clearTimeout(overlayDragTimer); overlayDragTimer = null; }
          reassertOverlayIgnore();
        } },
        { label: M.resetStage, click: () => {
          if (!overlayWin || overlayWin.isDestroyed()) { createOverlayWindow(); }
          setTimeout(() => {
            if (!overlayWin || overlayWin.isDestroyed()) return;
            const width = 380, height = 640;
            const area = screen.getPrimaryDisplay().workArea;
            overlayWin.setBounds({ x: area.x + area.width - width - 28, y: area.y + area.height - height - 28, width, height });
            writeSettings({ overlay: { x: null, y: null, width, height } });
          }, 600);
        } },
      ],
    },
    {
      label: M.funGroup,
      submenu: [
        { label: M.mc, click: () => sendMenuAction('mc') },
        { label: M.chess, click: () => sendMenuAction('chess') },
      ],
    },
    {
      label: M.view,
      submenu: [
        { role: 'reload', label: M.reload },
        { role: 'forceReload', label: M.forceReload },
        { role: 'toggleDevTools', label: M.devtools },
        { type: 'separator' },
        { role: 'resetZoom', label: M.resetZoom },
        { role: 'zoomIn', label: M.zoomIn },
        { role: 'zoomOut', label: M.zoomOut },
        { type: 'separator' },
        // Electron 的 togglefullscreen 角色默认没绑快捷键，F11 要自己给
        { role: 'togglefullscreen', label: M.fullscreen, accelerator: 'F11' },
      ],
    },
    {
      label: M.help,
      submenu: [
        { label: M.homepage, click: () => shell.openExternal('https://github.com/haixu8396-png/aileen-desktop') },
        { label: M.shortcuts, click: () => sendMenuAction('about') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ------------------------------------------------------------
// Minecraft AI 伙伴（mineflayer, MIT）IPC
// ------------------------------------------------------------
function registerMcIpc() {
  handle('mc:connect', (_e, opts) => mcBot.connect(opts));
  handle('mc:disconnect', () => mcBot.disconnect());
  handle('mc:status', () => mcBot.status());
  handle('mc:say', (_e, text) => mcBot.say(text));
  handle('mc:follow', (_e, name) => mcBot.follow(name));
  handle('mc:stopFollow', () => mcBot.stopFollow());
  handle('mc:step', (_e, payload) => mcBot.step(payload && payload.dir, payload && payload.ms));
  handle('mc:jump', () => mcBot.jump());
}

function createWindow() {
  // AILEEN_SELFTEST_QUIET=1：自检时**不要抢前台**（用户可能正在全屏干别的事）。
  // 仍然创建并显示窗口（capturePage 需要可见），但用 showInactive 显示，不激活。
  const quiet = !!process.env.AILEEN_SELFTEST_QUIET;
  // 应用图标：优先用 dist 里的那份（打包后被塞进 asar），开发时退回 build/icon.png
  const iconPath = (() => {
    const inDist = path.join(APP_ROOT, 'dist', 'app-icon.png');
    if (fs.existsSync(inDist)) return inDist;
    const inBuild = path.join(APP_ROOT, 'build', 'icon.png');
    return fs.existsSync(inBuild) ? inBuild : undefined;
  })();
  const win = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    title: 'AILEEN',
    backgroundColor: '#f6f3f0',
    autoHideMenuBar: true,
    show: !quiet,
    ...(iconPath ? { icon: iconPath } : {}),
    // 自绘标题栏：保留系统的最小化/最大化/关闭按钮（titleBarOverlay），
    // 只把那条灰色系统栏换成本应用的暖纸色，并把内容往上提。
    ...(process.platform === 'win32'
      ? {
          titleBarStyle: 'hidden',
          titleBarOverlay: { color: '#f6f3f0', symbolColor: '#39333a', height: 38 },
        }
      : {}),
    webPreferences: {
      preload: path.join(APP_ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (quiet) {
    try { win.showInactive(); } catch (err) { /* 旧版 Electron 没有就算了 */ }
  }

  mainWin = win;
  mcBot.init((channel, payload) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(channel, payload); });

  if (process.env.AILEEN_DEV_URL) {
    win.loadURL(process.env.AILEEN_DEV_URL);
  } else if (fs.existsSync(DIST_INDEX)) {
    win.loadFile(DIST_INDEX);
  } else {
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      '<h3 style="font-family:sans-serif">未找到构建产物，请先运行 <code>npm run build</code></h3>'
    ));
  }

  // 自检（诊断 / self-test）全部搬到了 src/main/self-test.cjs ——
  // 生产代码里不留断言逻辑，依赖在这里注入。
  if (process.env.AILEEN_SELFTEST) attachSelfTest(win, selfTestDeps());

  return win;
}

/**
 * 自检要用到的内部依赖，集中在这里注入给 src/main/self-test.cjs。
 *
 * 为什么用取值函数（而不是直接给值）：overlay 的状态与模型列表都是**会变的**，
 * 传值会在自检跑起来之前就被快照住，断言就会看到过期数据。
 */
function selfTestDeps() {
  return {
    opts: { userDataDir: USER_DATA_DIR, appRoot: APP_ROOT, distIndex: DIST_INDEX },
    settings: {
      readSettings,
      writeSettings,
      settingsForRenderer,
      settingsFile: SETTINGS_FILE,
      encryptionAvailable,
      secretPrefix: SECRET_PREFIX,
      secretClear: SECRET_CLEAR,
      resolveSecretPatch,
    },
    models: {
      modelsDir: MODELS_DIR,
      charactersDir: CHARACTERS_DIR,
      scanModels,
      // 自检用：走和「从 ZIP 导入」按钮同一条安装路径（不弹对话框）
      importZip: (p) => importModelZipFile(p),
    },
    overlay: {
      getHit: () => overlayHit,
      getIgnoring: () => overlayIgnoring,
      getInteractive: () => overlayInteractive,
      getModel: () => overlayModel,
      getWatch: () => overlayWatch,
      getDrag: () => overlayDrag,
      // 自检要模拟一次拖动：这些状态只能通过 setter 改（取值函数是 const 绑定）
      setDrag: (v) => { overlayDrag = v || null; },
      // 假光标：自检托不动真鼠标，用注入的坐标验证「窗口是否精确跟到最新位置」
      setCursor: (fn) => { overlayCursorProvider = typeof fn === 'function' ? fn : null; },
      getCursorInHit: () => overlayCursorInHit(),
      getShouldCapture: () => overlayShouldCapture(),
      getSettings: () => overlaySettings(),
      getExpectedSize: () => overlayExpectedSize,
      getProgrammaticUntil: () => overlayProgrammaticUntil,
      // 自检需要把「程序化 resize 窗口」清零，好让下一步的放大被当成用户行为（验兜底弹回）
      setProgrammaticUntil: (v) => { overlayProgrammaticUntil = Number(v) || 0; },
      getIgnoreRequests: () => overlayIgnoreRequests,
      applyBounds: (next) => applyOverlayBounds(next),
      // 尺寸边界自检用：设置里的「展台大小」走 setSize，clampSize 是纯函数
      setSize: (w, h) => setOverlaySize(w, h),
      clampSize: (w, h) => clampOverlaySize(w, h),
      // 精细控制：自检要能验证「改了设置真的推到展台、并立刻生效」
      pushLive2D: () => pushOverlayLive2D(),
      getLive2D: () => readSettings().live2d || {},
      getBounds: () => (overlayWin && !overlayWin.isDestroyed() ? overlayWin.getBounds() : null),
      getWorkArea: () => screen.getPrimaryDisplay().workArea,
      // 拖动提示框：拖动时它跟手，松手才落位
      getGhost: () => (overlayGhost && !overlayGhost.isDestroyed() ? overlayGhost.getBounds() : null),
      getGhostVisible: () => (overlayGhost && !overlayGhost.isDestroyed() ? overlayGhost.isVisible() : false),
      createWindow: () => createOverlayWindow(),
      destroyWindow: () => destroyOverlayWindow(),
    },
    deps: { crypto, fs, path, Menu, app, mainWindow: () => mainWin },
  };
}

// ------------------------------------------------------------
// IPC
// ------------------------------------------------------------
// ------------------------------------------------------------
// IPC 发送方鉴权
//
// 渲染层能调的 IPC 里有不少高权限操作：写/删文件、删模型、截屏、打开路径、
// 改设置、以及代发网络请求（LLM/TTS/STT —— 它们会带着 API Key 出去）。
// 不校验来源的话，任何能在这个进程里执行脚本的东西都能直接调它们。
// 所以统一在 handle() 里过一道：
//   1) 发送方必须是我们的窗口（主窗口或展台窗口）之一；
//   2) 页面 URL 必须是我们自己的页面（打包后的 dist 页面 / 开发服务器）。
// 规则本身是纯函数，放在 shared/ipc-guard.cjs，有单测。
// ------------------------------------------------------------
const assertTrustedSender = makeSenderGuard({
  allowedWebContentsIds: () => [mainWin, overlayWin]
    .filter((w) => w && !w.isDestroyed())
    .map((w) => w.webContents.id),
  allowedUrls: () => {
    const list = [];
    for (const p of [DIST_INDEX, path.join(APP_ROOT, 'dist', 'overlay.html')]) {
      try { if (fs.existsSync(p)) list.push(pathToFileURL(p).toString()); } catch { /* ignore */ }
    }
    return list;
  },
  devUrl: () => process.env.AILEEN_DEV_URL || '',
  onReject: (msg) => console.warn('[ipc] 已拒绝不可信调用：' + msg),
});

/**
 * 所有 ipcMain.handle 都走这个包装：先验发送方，再进业务。
 * 这里刻意用 bind 拿注册函数（而不是直接写 ipcMain.handle 调用），
 * 否则下面把 handler 批量换成 handle() 时会把包装器自己套进去。
 */
const registerIpcHandler = ipcMain.handle.bind(ipcMain);
function handle(channel, fn) {
  registerIpcHandler(channel, (event, ...args) => {
    assertTrustedSender(event);
    return fn(event, ...args);
  });
}

// ------------------------------------------------------------
// 参数校验层（不信任渲染层的输入）
//
// 发送方鉴权解决「是谁在调」，这里解决「调的时候给了什么」。
// 规则集中在 shared/ipc-schemas.cjs：每个通道一行，缺规则会**显式报错**
// —— 「新加了 IPC 忘了写校验」必须当场失败，而不是默认放行。
//
// 渲染层内部调用的通道（overlay / mc / llm / agent）由各自 register* 拿到的是
// validatedHandle，所以那批也在这张表里；表里没有的内部通道才退回 handle。
// ------------------------------------------------------------
const { CHANNELS: IPC_SCHEMAS, makeValidatedHandle } = require('./shared/ipc-schemas.cjs');
const strictHandle = makeValidatedHandle(handle, (err, channel) => {
  console.warn('[ipc] 参数校验失败：' + channel + ' —— ' + ((err && err.message) || err));
});
/** 渲染层能直接调的通道走校验；主进程内部自己注册的通道维持原样 */
function validatedHandle(channel, fn) {
  return IPC_SCHEMAS[channel] ? strictHandle(channel, fn) : handle(channel, fn);
}


function registerIpc() {
  validatedHandle('app:info', () => ({    modelBaseUrl,
    modelsDir: MODELS_DIR,
    charactersDir: CHARACTERS_DIR,
    avatarsDir: AVATARS_DIR,
    dataDir: DATA_DIR,
    userDataDir: USER_DATA_DIR,
    appRoot: APP_ROOT,
    version: app.getVersion(),
  }));

  validatedHandle('updates:status', () => updateService.getStatus());
  validatedHandle('updates:check', () => updateService.check());
  validatedHandle('updates:install', () => updateService.install());

  // 复制到剪贴板：渲染层的 navigator.clipboard 在 file:// / 无焦点时会失败，
  // 这里用主进程的 Electron clipboard 兜底（用户点「复制」必须真的复制上）。
  validatedHandle('clipboard:write', (_e, text) => {
    clipboard.writeText(String(text == null ? '' : text));
    return true;
  });

  // 自绘标题栏：主题切换时把系统按钮区的颜色一起换掉（只影响 Windows）
  validatedHandle('window:chrome', (_e, payload) => {
    if (!mainWin || mainWin.isDestroyed()) return false;
    const color = String((payload && payload.color) || '#f6f3f0');
    const symbolColor = String((payload && payload.symbolColor) || '#39333a');
    try {
      if (process.platform === 'win32' && typeof mainWin.setTitleBarOverlay === 'function') {
        mainWin.setTitleBarOverlay({ color, symbolColor, height: 38 });
      }
      mainWin.setBackgroundColor(color);
      return true;
    } catch (err) {
      return false;
    }
  });

  // Agent 工作目录：用户点「选择文件夹」时弹系统对话框。
  // 渲染层没有 fs/dialog，选择只能在这里做；存进设置还是渲染层的事。
  validatedHandle('agent:chooseWorkspace', async () => {
    const win = BrowserWindow.getFocusedWindow() || mainWin || BrowserWindow.getAllWindows()[0];
    let fallback = DATA_DIR;
    try { fallback = (readSettings().agent || {}).workspace || DATA_DIR; } catch (err) { /* 用数据目录 */ }
    const result = await dialog.showOpenDialog(win, {
      title: '选择 Agent 工作目录',
      defaultPath: fallback,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const dir = path.resolve(result.filePaths[0]);
    try {
      if (!fs.statSync(dir).isDirectory()) return null;
    } catch (err) {
      return null;
    }
    return { workspace: dir };
  });

  validatedHandle('models:list', () => {
    const local = scanModels(MODELS_DIR, '');
    const extra = (readSettings().extraModels || []).map((m) => ({
      name: m.name || 'URL 模型',
      file: m.url,
      url: m.url,
      source: 'url',
    }));
    return [...local, ...extra];
  });

  // 从文件夹导入 Live2D 模型（复制到 models/）
  validatedHandle('models:addFolder', async () => {    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const result = await dialog.showOpenDialog(win, {
      title: '选择 Live2D 模型文件夹',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const srcDir = result.filePaths[0];
    const name = path.basename(srcDir).replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'model';
    const destDir = path.join(MODELS_DIR, name);
    fs.mkdirSync(destDir, { recursive: true });
    const copyRec = (from, to) => {
      for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        const s = path.join(from, entry.name);
        const d = path.join(to, entry.name);
        if (entry.isDirectory()) {
          fs.mkdirSync(d, { recursive: true });
          copyRec(s, d);
        } else if (entry.isFile()) {
          fs.copyFileSync(s, d);
        }
      }
    };
    copyRec(srcDir, destDir);
    return scanModels(MODELS_DIR, '');
  });

  // 从 ZIP 直接导入 Live2D 模型（下载到的模型通常就是 zip）
  validatedHandle('models:importZip', async () => {
    const win = BrowserWindow.getFocusedWindow() || mainWin || BrowserWindow.getAllWindows()[0];
    const result = await dialog.showOpenDialog(win, {
      title: '导入 Live2D 模型（ZIP）',
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const imported = importModelZipFile(result.filePaths[0]);
    const local = scanModels(MODELS_DIR, '');
    const extra = (readSettings().extraModels || []).map((m) => ({
      name: m.name || 'URL 模型', file: m.url, url: m.url, source: 'url',
    }));
    return { name: imported.name, file: imported.file, files: imported.files, models: [...local, ...extra] };
  });

  // 通过 URL 添加 Live2D 模型
  validatedHandle('models:addUrl', (_e, payload) => {
    const url = String((payload && payload.url) || '').trim();
    const name = String((payload && payload.name) || '').trim() || 'URL 模型';
    if (!/^https?:\/\//i.test(url)) throw new Error('无效的模型 URL');
    const s = readSettings();
    const list = s.extraModels || [];
    if (!list.some((m) => m.url === url)) list.push({ name, url });
    s.extraModels = list;
    writeSettings(s);
    return [...scanModels(MODELS_DIR, ''), ...list.map((m) => ({ name: m.name, file: m.url, url: m.url, source: 'url' }))];
  });

  // 移除 URL 模型
  validatedHandle('models:removeUrl', (_e, url) => {
    const s = readSettings();
    s.extraModels = (s.extraModels || []).filter((m) => m.url !== String(url || ''));
    writeSettings(s);
    return [...scanModels(MODELS_DIR, ''), ...s.extraModels.map((m) => ({ name: m.name, file: m.url, url: m.url, source: 'url' }))];
  });

  // 删除本地模型：连同磁盘上的文件夹一起删。
  // 这是唯一一个会真删用户文件的接口，所以路径校验必须死板：
  // 只接受 models/ 下第一层目录名，绝不允许越出 models 之外。
  validatedHandle('models:delete', async (_e, target) => {
    const raw = String((target && (target.dir || target.file || target.name)) || '').trim();
    if (!raw) throw new Error('无效的模型路径');
    const modelsRoot = path.normalize(MODELS_DIR);
    const first = raw.split(/[\\/]+/).filter(Boolean)[0];
    if (!first || first === '.' || first === '..') throw new Error('无效的模型路径');
    const dir = path.normalize(path.join(MODELS_DIR, first));
    if (dir === modelsRoot || !dir.startsWith(modelsRoot + path.sep)) {
      throw new Error('拒绝操作 models 目录以外的路径');
    }
    // 必须正好是「当前真的扫到的某个模型」的顶层目录 —— 不是「像模型」就行。
    // 这样即便以后参数被拼错，也不可能顺手指向别的东西。
    const known = scanModels(MODELS_DIR, '').some((m) => String(m.file).split('/')[0] === first);
    if (!known) throw new Error('这个目录不在模型列表里，已中止');
    if (!fs.existsSync(dir)) throw new Error('模型文件夹不存在');
    if (scanModels(dir, '').length === 0) throw new Error('这个文件夹里没有 Live2D 模型文件，已中止');
    // 删到回收站，而不是 fs.rmSync 彻底抹掉：这是唯一会动用户文件的接口，
    // 误删要能捞回来。之前用硬删除，用户手一抖模型就真没了。
    await shell.trashItem(dir);
    return scanModels(MODELS_DIR, '');
  });

  // 屏幕捕获（视觉功能）
  validatedHandle('screen:capture', async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 1440, height: 900 },
        fetchWindowIcons: false,
      });
      return sources
        .filter((s) => s.thumbnail && !s.thumbnail.isEmpty())
        .map((s) => ({
          id: s.id,
          name: s.name,
          display_id: s.display_id || '',
          thumbnail: s.thumbnail.toDataURL(),
        }));
    } catch (err) {
      return { error: String(err && err.message || err) };
    }
  });

  validatedHandle('characters:list', () => listCharacters());

  validatedHandle('characters:write', (_e, payload) => {
    const { file, data, mode } = payload || {};
    const safe = sanitizeFileName(file);
    let target = safe;
    if (mode !== 'update') {
      let i = 1;
      while (fs.existsSync(path.join(CHARACTERS_DIR, target + '.json'))) {
        i += 1;
        target = safe + '-' + i;
        if (i > 999) throw new Error('同名角色卡过多');
      }
    }
    const full = path.join(CHARACTERS_DIR, target + '.json');
    if (!isInsidePath(full, CHARACTERS_DIR)) throw new Error('非法路径');
    fs.writeFileSync(full, JSON.stringify(data, null, 2), 'utf8');
    return { file: target + '.json' };
  });

  validatedHandle('characters:delete', (_e, file) => {
    const safe = path.basename(String(file || ''));
    const full = path.join(CHARACTERS_DIR, safe);
    if (full.startsWith(CHARACTERS_DIR + path.sep) && fs.existsSync(full)) {
      fs.unlinkSync(full);
    }
    return true;
  });

  validatedHandle('characters:chooseAvatar', async () => {    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const result = await dialog.showOpenDialog(win, {
      title: '选择角色头像',
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const src = result.filePaths[0];
    const ext = path.extname(src).toLowerCase() || '.png';
    const name = 'avatar-' + crypto.randomBytes(6).toString('hex') + ext;
    const dest = path.join(AVATARS_DIR, name);
    fs.copyFileSync(src, dest);
    return { rel: 'avatars/' + name, url: modelBaseUrl + '/avatars/' + name };
  });

  validatedHandle('characters:export', async (_e, data) => {
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const result = await dialog.showSaveDialog(win, {
      title: '导出角色卡',
      defaultPath: path.join(CHARACTERS_DIR, (data && data.name ? data.name : 'character') + '.json'),
      filters: [{ name: '角色卡 JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return null;
    fs.writeFileSync(result.filePath, JSON.stringify(data, null, 2), 'utf8');
    return result.filePath;
  });

  validatedHandle('characters:import', async () => {
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const result = await dialog.showOpenDialog(win, {
      title: '导入角色卡',
      filters: [{ name: '角色卡 JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const data = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
    const baseName = sanitizeFileName(data && data.name ? data.name : path.basename(result.filePaths[0], '.json'));
    let name = baseName;
    let i = 1;
    while (fs.existsSync(path.join(CHARACTERS_DIR, name + '.json'))) {
      i += 1;
      name = baseName + '-' + i;
      if (i > 999) throw new Error('同名角色卡过多');
    }
    const full = path.join(CHARACTERS_DIR, name + '.json');
    if (!isInsidePath(full, CHARACTERS_DIR)) throw new Error('非法路径');
    fs.writeFileSync(full, JSON.stringify(data, null, 2), 'utf8');
    return { file: name + '.json', data };
  });

  // 送给渲染层的设置永远不含明文密钥，只带「配没配」的标记
  validatedHandle('settings:get', () => settingsForRenderer(readSettings()));
  validatedHandle('settings:set', (_e, incoming) => {
    // 渲染层拿不到明文密钥，它送回来的 apiKey 只有三种含义（见 shared/secrets.cjs）：
    //   '' / undefined → 保持原样（表单留空不该把已配好的密钥抹掉）
    //   SECRET_CLEAR   → 明确清除
    //   其它字符串      → 设为新值
    const patch = resolveSecretPatch(
      incoming && typeof incoming === 'object' ? deepMerge({}, incoming) : {},
      readSettings(),
    );
    const next = writeSettings(patch);
    // 语言变了要重建原生菜单
    if (next && next.language !== appMenuLang) { appMenuLang = next.language; buildAppMenu(appMenuLang); }
    // 精细控制（画质/口型/LOD/遮罩/物理…）改完立刻推给展台，不用重开窗口
    pushOverlayLive2D();
    return settingsForRenderer(next);
  });

  registerOverlayIpc();
  registerMcIpc();
  // Agent 审计：append-only JSONL（<userData>/agent/agent-audit-YYYY-MM-DD.jsonl）
  // 只记「授权决定 + 目标摘要」，不记文件正文、剪贴板内容或任何密钥。
  const agentAudit = createAuditLog({
    dir: path.join(USER_DATA_DIR, 'agent'),
    log: (...args) => console.warn('[agent-audit]', ...args),
  });
  try { agentAudit.prune(); } catch { /* 清理失败不影响启动 */ }

  // Coding Agent 的工具能力：文件、命令、git、截屏全在主进程执行，
  // 渲染层只送「要做什么」。路径解析 / 敏感名单 / 外部授权在这里兜底。
  registerAgentIpc({
    // 这些通道渲染层能直接调，所以走带参数校验的那条 registration
    handle: validatedHandle,
    getSettings: readSettings,
    defaultWorkspace: () => DATA_DIR,
    // 主目录 / 桌面 / 文档：模型要「把文件放到桌面」就必须知道真实桌面在哪
    // （中文系统常是 C:\Users\x\OneDrive\桌面，猜不出来）。拿不到时 agent-ipc 自己兜底。
    paths: () => {
      const get = (name, fallback) => {
        try { return app.getPath(name); } catch { return fallback; }
      };
      const home = get('home', '');
      return {
        home,
        desktop: get('desktop', home ? path.join(home, 'Desktop') : ''),
        documents: get('documents', home ? path.join(home, 'Documents') : ''),
      };
    },
    // AILEEN 自己的设置文件里有 API Key：即使完整权限也不许 Agent 读写
    settingsFile: () => SETTINGS_FILE,
    // 授权策略（主进程最终判定）+ 一次性凭证 + 审计
    authz,
    audit: agentAudit,
    // HIGH / CRITICAL 的原生确认框：渲染层的卡片是体验层，
    // 「用户真的点过同意」只有主进程自己能证明。
    confirmAction: async ({ capability, risk, summary }) => {
      // 自检无人值守：不弹窗（现有门禁不会触发 HIGH，这里只是防挂起）
      if (process.env.AILEEN_SELFTEST) return true;
      const labels = {
        'exec.run': '执行命令',
        'window.control': '切换窗口',
        'app.launch': '启动应用 / 打开链接',
        'input.pointer': '操作鼠标',
        'input.keyboard': '模拟键盘输入',
        'fs.external': '访问工作区外的文件（桌面 / 文档 / 其它盘）',
      };
      const what = labels[capability] || capability;
      const res = await dialog.showMessageBox({
        type: 'warning',
        buttons: ['允许这次', '拒绝'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        title: 'AILEEN 授权确认',
        message: 'AILEEN 想' + what,
        detail: (summary ? '目标：' + summary + '\n' : '')
          + '风险等级：' + risk + '\n\n只对这一次、这一个目标有效（批准一次用一次）。',
      });
      return !!res && res.response === 0;
    },
    // 主进程自己要用到的 Electron 能力（打开外链）
    electron: { shell },
    // 鼠标坐标：screen 的坐标是**逻辑像素**，而 SetCursorPos 要物理像素，
    // 所以要乘上缩放因子 —— 不乘的话 125%/150% 缩放屏上会点偏。
    cursorPoint: () => {
      const pt = screen.getCursorScreenPoint();
      const disp = screen.getDisplayNearestPoint(pt);
      const scale = (disp && disp.scaleFactor) || 1;
      return {
        x: Math.round(pt.x * scale),
        y: Math.round(pt.y * scale),
        logicalX: pt.x,
        logicalY: pt.y,
        scale,
        size: disp && disp.size ? { width: Math.round(disp.size.width * scale), height: Math.round(disp.size.height * scale) } : null,
      };
    },
    // 截屏能力：复用 desktopCapturer，给 Agent 一个「看一眼」的手段。
    // 关键一条：必须把**真实屏幕分辨率与缩放**一起告诉模型。
    // 以前只回缩略图尺寸（480×300），模型按它算坐标，点哪儿都偏。
    captureScreen: async ({ withData, windowId } = {}) => {
      const display = screen.getPrimaryDisplay();
      const logical = display && display.size ? display.size : { width: 0, height: 0 };
      const scale = (display && display.scaleFactor) || 1;
      const physical = {
        width: Math.round((logical.width || 0) * scale),
        height: Math.round((logical.height || 0) * scale),
      };
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: withData
          ? { width: Math.max(1, physical.width || 1280), height: Math.max(1, physical.height || 720) }
          : { width: 480, height: 300 },
        fetchWindowIcons: false,
      });
      const list = sources.filter((s) => s.thumbnail && !s.thumbnail.isEmpty());
      if (!list.length) throw new Error('没有截到任何屏幕或窗口');
      // 优先取主屏（以前取 list[0]，多窗口时可能截到某个窗口的缩略图）
      const wanted = String(windowId || '');
      const pick = (wanted && list.find((s) => s.id === wanted))
        || list.find((s) => /^screen:/.test(s.id))
        || list[0];
      const size = pick.thumbnail.getSize();
      return {
        count: list.length,
        // 图片本身多大（模型按它读像素）
        width: size.width,
        height: size.height,
        // 真实屏幕信息（坐标请用逻辑像素；mouse/click 也吃逻辑像素）
        display: {
          width: logical.width,
          height: logical.height,
          scale,
          physicalWidth: physical.width,
          physicalHeight: physical.height,
        },
        sourceId: pick.id,
        names: list.slice(0, 12).map((s) => s.name),
        dataUrl: withData ? pick.thumbnail.toDataURL() : '',
      };
    },
    log: (...args) => console.warn('[agent]', ...args),
  });
  // LLM / TTS / STT 的网络请求都在主进程发出：API Key 不出主进程
  registerAiIpc({
    handle,
    getSettings: readSettings,
    trimBase,
    streamChatCore,
    xiaomiAsrLang,
    log: (...args) => console.warn('[ai]', ...args),
  });

  // 嵌入模型：记忆与知识库的语义检索用（与对话用的 Key 分开配置）
  registerEmbeddingIpc({
    handle: validatedHandle,
    getSettings: readSettings,
    log: (...args) => console.log('[embedding]', ...args),
  });

  // Agent 检查点：断点续跑用（<userData>/agent/checkpoint.json，只存最近一次）
  {
    const cpStore = createCheckpointStore({
      file: path.join(USER_DATA_DIR, 'agent', 'checkpoint.json'),
      log: (...args) => console.warn('[agent-checkpoint]', ...args),
    });
    validatedHandle('agent:checkpoint', (_e, payload) => {
      const op = (payload && payload.op) || 'load';
      if (op === 'save') return cpStore.save(payload.data);
      if (op === 'clear') return { ok: cpStore.clear() };
      return { ok: true, data: cpStore.load() };
    });
  }

  // 记忆库 / 知识库的存储通道：只允许 <userData>/memory 与 /knowledge 两个根
  registerStoreIpc({
    handle: validatedHandle,
    dataDir: DATA_DIR,
    log: (...args) => console.log('[store]', ...args),
  });

  // 联网（R6）：抓网页 + Provider 原生联网能力探针。请求只在主进程发出。
  registerWebIpc({
    handle: validatedHandle,
    getSettings: readSettings,
    audit: agentAudit,
    log: (...args) => console.log('[web]', ...args),
  });

  // 仅允许打开用户数据目录内的路径（防止渲染层被利用打开任意程序/文件）
  handle('shell:openPath', async (_e, p) => {
    if (typeof p !== 'string' || !p) return false;
    const target = path.resolve(p);
    if (!isInsidePath(target, USER_DATA_DIR) && !isInsidePath(target, APP_ROOT)) return false;
    return shell.openPath(target);
  });

  // 聊天记录持久化（按角色存文件，避免 localStorage 容量/清缓存丢失）
  handle('chat:read', (_e, file) => {
    const safe = sanitizeFileName(String(file || '').replace(/\.json$/, ''));
    const full = path.join(CHATS_DIR, safe + '.json');
    try {
      const raw = JSON.parse(fs.readFileSync(full, 'utf8'));
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  });

  handle('chat:write', (_e, payload) => {
    const { file, messages } = payload || {};
    const safe = sanitizeFileName(String(file || '').replace(/\.json$/, ''));
    const full = path.join(CHATS_DIR, safe + '.json');
    if (!isInsidePath(full, CHATS_DIR)) throw new Error('非法路径');
    fs.mkdirSync(CHATS_DIR, { recursive: true });
    const list = Array.isArray(messages) ? messages.slice(-2000) : [];
    fs.writeFileSync(full, JSON.stringify(list), 'utf8');
    return true;
  });

  handle('chat:clear', (_e, file) => {
    const safe = sanitizeFileName(String(file || '').replace(/\.json$/, ''));
    const full = path.join(CHATS_DIR, safe + '.json');
    if (isInsidePath(full, CHATS_DIR) && fs.existsSync(full)) fs.unlinkSync(full);
    return true;
  });
}

// ------------------------------------------------------------
// 启动
// ------------------------------------------------------------
app.whenReady().then(async () => {
  applyDataDirs(app.getPath('userData'));
  try {
    ensureDirs();
  } catch (err) {
    // D 盘不可用时回退到默认用户目录
    console.error('[data] 无法使用 ' + USER_DATA_DIR + '，回退到默认目录：', err);
    app.setPath('userData', DEFAULT_USER_DATA);
    applyDataDirs(app.getPath('userData'));
    ensureDirs();
  }
  migrateLegacyData();
  // 历史明文 API Key → safeStorage 密文（幂等，safeStorage 不可用时自动跳过）
  migrateSecretsToEncrypted();
  await startModelServer();
  registerIpc();
  appMenuLang = readSettings().language || 'en';
  buildAppMenu(appMenuLang);

  // 授予麦克风权限
  const { session } = require('electron');
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media');
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');

  createWindow();
  updateService.init();
  if (updateService.isSupported()) {
    const checkTimer = setTimeout(() => updateService.check(), 15000);
    checkTimer.unref();
    const periodicTimer = setInterval(() => updateService.check(), 6 * 60 * 60 * 1000);
    periodicTimer.unref();
  }

  // 上次退出时展台是开着的，就自动恢复（位置/尺寸沿用保存值）
  if (overlaySettings().visible) {
    setTimeout(() => { try { createOverlayWindow(); } catch (err) { console.error('[overlay] 自动恢复失败:', err); } }, 400);
  }

  // 显示器缩放 / 分辨率变化（拔插扩展屏、改 DPI）：窗口的**物理**尺寸不变，
  // 但 DIP 尺寸会跟着变。把新值登记成「合法尺寸」，否则尺寸守卫会把它拽回旧 DIP 值。
  screen.on('display-metrics-changed', () => {
    setTimeout(() => {
      if (!overlayWin || overlayWin.isDestroyed() || overlayDrag) return;
      const b = overlayWin.getBounds();
      overlayGuardSize = { width: b.width, height: b.height };
    }, 500);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('quit', () => {
  stopOverlayWatch();
  if (modelServer) modelServer.close();
});
