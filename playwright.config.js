import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  workers: 2,
  // LibreOffice WASM 需要大块连续内存。文件用例独立排队，避免与其他导入争抢资源。
  // 其余浏览器用例沿用命令行并行数，文件选择器依旧逐个验证真实的转换请求。
  projects: [
    { name: 'web', testIgnore: '**/files004.spec.js' },
    { name: 'import', testMatch: '**/files004.spec.js', workers: 1 },
  ],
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
