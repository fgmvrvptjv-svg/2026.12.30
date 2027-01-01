import { once } from 'node:events';
import { unlink } from 'node:fs/promises';
import { test as base, expect } from '@playwright/test';
import { createApp } from '../server.js';

export { expect };
export const portrait = { width: 390, height: 844 };
export const landscape = { width: 844, height: 390 };
const desktop = { width: 1440, height: 900 };

// 每例运行独立的 HTTP 服务与临时 SQLite，重启时沿用端口和库。
// 服务端时钟可推进以验证核验及邀请过期，浏览器定时器照常运行。
export const test = base.extend({
  mobile: [false, { option: true }],
  options: [{}, { option: true }],
  app: async ({ options }, use, info) => {
    let time = Date.now();
    let server;
    let port = 0;
    const dbPath = info.outputPath('flow.sqlite');
    const config = {
      legacyHome:true, faceMode: 'mock', linkTtlSeconds: 604800, aiMode: 'off', lanHost: '', ...options, dbPath, now: () => time,
    };
    async function close() {
      if (!server?.listening) return;
      const stopped = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await stopped;
    }
    async function start(overrides = {}) {
      await close();
      Object.assign(config, overrides);
      server = createApp(config);
      server.listen(port, '127.0.0.1');
      await once(server, 'listening');
      port = server.address().port;
    }
    await start();
    try {
      await use({ url: 'http://127.0.0.1:' + port, advance: ms => { time += ms; }, restart: start });
    } finally {
      await close();
      await unlink(dbPath);
    }
  },
  // 不同参与者的存储独立，所有页面均不触碰系统剪贴板和分享面板。
  user: async ({ browser, mobile }, use) => {
    const contexts = [];
    const errors = [];
    try {
      await use(async () => {
        const context = await browser.newContext({
          locale: 'zh-CN', viewport: mobile ? portrait : desktop,
          isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1,
        });
        contexts.push(context);
        await context.addInitScript(() => {
          Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async value => { window.copied = value; } },
          });
          Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
          Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
        });
        context.on('page', page => page.on('pageerror', err => errors.push(err.name)));
        return context.newPage();
      });
    } finally {
      await Promise.all(contexts.map(c => c.close()));
    }
    expect(errors, '不应有未捕获的页面异常').toEqual([]);
  },
  owner: async ({ user, app }, use) => {
    const page = await user();
    await page.goto(app.url);
    await use(page);
  },
  signer: async ({ user }, use) => { await use(await user()); },
});

export async function fits(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}

export async function ink(canvas, visible = true) {
  await expect(canvas).toBeVisible();
  await expect.poll(() => canvas.evaluate(el => {
    const { data } = el.getContext('2d').getImageData(0, 0, el.width, el.height);
    for (let i = 3; i < data.length; i += 4) if (data[i]) return true;
    return false;
  })).toBe(visible);
}

// 用折线代表虚构笔迹。触屏场景通过浏览器派发触摸事件，覆盖移动设备的滚动行为。
async function draw(page, touch = false) {
  const canvas = page.locator('dialog canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  const points = [[0.15, 0.3], [0.4, 0.7], [0.6, 0.25], [0.85, 0.55]].map(([x, y]) =>
    ({ x: box.x + x * box.width, y: box.y + y * box.height }));
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', points.shift());
    for (const point of points) await send('touchMove', point);
    await send('touchEnd');
    await cdp.detach();
  } else {
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    for (const { x, y } of points.slice(1)) await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
  }
  await ink(canvas);
}


export async function write(page, { rotate = false, check = false } = {}) {
  await page.locator('#write').click();
  const dialog = page.locator('.pad-dialog');
  const canvas = dialog.locator('canvas');
  const confirm = dialog.locator('.pad-confirm');
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  if (check) {
    await confirm.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await canvas.click();
    await confirm.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.locator('.pad-undo').click();
    await ink(canvas, false);
    await draw(page, touch);
    await dialog.locator('.pad-clear').click();
    await ink(canvas, false);
  }
  await draw(page, touch);
  if (rotate) {
    await page.setViewportSize(landscape);
    await expect.poll(() => canvas.evaluate(el => el.clientWidth)).toBeGreaterThan(550);
    await ink(canvas);
    await fits(page);
    await draw(page, touch);
    await page.setViewportSize(portrait);
    await expect.poll(() => canvas.evaluate(el => el.clientWidth)).toBeLessThan(390);
    await ink(canvas);
    await fits(page);
  }
  await confirm.click();
  await expect(dialog).toHaveCount(0);
}
