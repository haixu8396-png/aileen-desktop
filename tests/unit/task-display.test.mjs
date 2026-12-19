import { describe, expect, it } from 'vitest';
import { shouldShowTaskWorkspace } from '../../src/lib/task-display.js';

describe('任务工作区显示', () => {
  it('空闲状态不显示用户目录', () => {
    expect(shouldShowTaskWorkspace('C:/Users/alice/Projects', { running: false, finished: false })).toBe(false);
  });

  it('运行中的任务显示工作区', () => {
    expect(shouldShowTaskWorkspace('C:/Users/alice/Projects', { running: true, finished: false })).toBe(true);
  });

  it('刚完成的任务保留工作区上下文', () => {
    expect(shouldShowTaskWorkspace('C:/Users/alice/Projects', { running: false, finished: true })).toBe(true);
  });

  it('没有工作区路径时不显示', () => {
    expect(shouldShowTaskWorkspace('', { running: true, finished: false })).toBe(false);
  });
});
