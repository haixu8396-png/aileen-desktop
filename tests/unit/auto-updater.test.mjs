import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { createAutoUpdater } = require('../../src/main/auto-updater.cjs');

function fixture(isPackaged = true) {
  const updater = new EventEmitter();
  updater.checkForUpdates = vi.fn(async () => ({}));
  updater.quitAndInstall = vi.fn();
  const send = vi.fn();
  const win = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send } };
  const app = { isPackaged, getVersion: () => '0.8.1' };
  return { updater, send, app, service: createAutoUpdater({ app, updater, getWindow: () => win }) };
}

describe('auto updater', () => {
  it('在开发环境不请求更新源', async () => {
    const { updater, service } = fixture(false);
    service.init();
    expect(await service.check()).toMatchObject({ state: 'development' });
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
  });

  it('便携版不尝试安装版更新', async () => {
    const { updater, app } = fixture(true);
    const service = createAutoUpdater({ app, updater, isSupported: () => false });
    service.init();
    expect(await service.check()).toMatchObject({ state: 'unsupported' });
    expect(service.install()).toBe(false);
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
  });

  it('允许打包安装版检查更新并转发状态', async () => {
    const { updater, send, service } = fixture();
    service.init();
    expect(updater.autoDownload).toBe(true);
    expect(updater.autoInstallOnAppQuit).toBe(true);
    await service.check();
    updater.emit('update-available', { version: '0.8.2' });
    expect(service.getStatus()).toMatchObject({ state: 'available', version: '0.8.2' });
    expect(send).toHaveBeenCalledWith('updates:changed', expect.objectContaining({ state: 'available' }));
  });

  it('限制进度范围并只允许已下载版本进入安装', () => {
    const { updater, service } = fixture();
    service.init();
    expect(service.install()).toBe(false);
    updater.emit('download-progress', { percent: 133 });
    expect(service.getStatus()).toMatchObject({ state: 'downloading', percent: 100 });
    updater.emit('update-downloaded', { version: '0.8.2' });
    expect(service.install()).toBe(true);
    expect(updater.quitAndInstall).toHaveBeenCalledWith(false, true);
  });

  it('检查失败时提供错误状态', async () => {
    const { updater, service } = fixture();
    updater.checkForUpdates.mockRejectedValueOnce(new Error('offline'));
    service.init();
    expect(await service.check()).toMatchObject({ state: 'error', message: 'offline' });
  });
});
