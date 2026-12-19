'use strict';

function createAutoUpdater({ app, updater, getWindow = () => null, isSupported = () => app.isPackaged }) {
  let status = { state: 'idle', version: '', percent: 0, message: '' };
  let initialized = false;

  function setStatus(state, extra = {}) {
    status = Object.assign({}, status, extra, { state });
    const win = getWindow();
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send('updates:changed', Object.assign({}, status));
    }
    return Object.assign({}, status);
  }

  function init() {
    if (initialized) return;
    initialized = true;
    if (!isSupported()) {
      setStatus(app.isPackaged ? 'unsupported' : 'development');
      return;
    }

    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.on('checking-for-update', () => setStatus('checking'));
    updater.on('update-available', (info = {}) => setStatus('available', { version: info.version || '', percent: 0, message: '' }));
    updater.on('update-not-available', (info = {}) => setStatus('current', { version: info.version || app.getVersion(), percent: 0, message: '' }));
    updater.on('download-progress', (progress = {}) => setStatus('downloading', { percent: Math.max(0, Math.min(100, Number(progress.percent) || 0)) }));
    updater.on('update-downloaded', (info = {}) => setStatus('downloaded', { version: info.version || '', percent: 100, message: '' }));
    updater.on('error', (error) => setStatus('error', { message: String((error && error.message) || error || '') }));
  }

  async function check() {
    if (!isSupported()) return setStatus(app.isPackaged ? 'unsupported' : 'development');
    if (status.state === 'checking' || status.state === 'downloading' || status.state === 'downloaded') return Object.assign({}, status);
    setStatus('checking', { message: '' });
    try {
      await updater.checkForUpdates();
    } catch (error) {
      setStatus('error', { message: String((error && error.message) || error || '') });
    }
    return Object.assign({}, status);
  }

  function install() {
    if (!isSupported() || status.state !== 'downloaded') return false;
    updater.quitAndInstall(false, true);
    return true;
  }

  function getStatus() {
    return Object.assign({}, status);
  }

  return { init, check, install, getStatus, isSupported };
}

module.exports = { createAutoUpdater };
