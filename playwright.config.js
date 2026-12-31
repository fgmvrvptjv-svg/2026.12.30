import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  reporter: 'list',
  // 链接与笔迹只留在本次测试的内存中，失败时也不录制页面。
  use: {
    channel: process.env.E2E_CHANNEL || 'msedge',
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    screenshot: 'off',
    trace: 'off',
    video: 'off',
    actionTimeout: 6000,
  },
});
