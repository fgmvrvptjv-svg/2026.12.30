import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  workers: 2,
  timeout: 90000,
  reporter: 'list',
  // 两端使用独立上下文，关闭录屏、截图和跟踪以避免泄露演示凭据。
  use: {
    channel: process.env.E2E_CHANNEL || 'msedge',
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    screenshot: 'off',
    trace: 'off',
    video: 'off',
    actionTimeout: 8000,
  },
});
