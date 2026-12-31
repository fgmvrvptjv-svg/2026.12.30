import { once } from 'node:events';
import { test as base, expect } from '@playwright/test';
import { createApp } from '../server.js';

const portrait = { width: 390, height: 844 };
const landscape = { width: 844, height: 390 };
const partyB = '虚构乙方·小舟工作室';
const phone = '10000000001';
const terms = '第一条  双方仅演示合同流程。\n第二条  以蓝色样稿为准。';

// 每例独占随机端口与内存库。甲乙双方是独立上下文，分享链接是唯一交接。
const test = base.extend({
  faceMode: ['mock', { option: true }],
  mobile: [false, { option: true }],
  clock: async ({}, use) => {
    let time = Date.now();
    await use({ now: () => time, advance: ms => { time += ms; } });
  },
  owner: async ({ page, faceMode, clock }, use) => {
    const server = createApp({ dbPath: ':memory:', faceMode, now: clock.now, linkTtlSeconds: 604800 });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      await page.goto('http://127.0.0.1:' + server.address().port);
      await use(page);
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  },
  signer: async ({ browser, mobile }, use) => {
    const context = await browser.newContext(mobile
      ? { viewport: portrait, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height: 900 } });
    try {
      await use(await context.newPage());
    } finally {
      await context.close();
    }
  },
});

async function issue(owner, requireFace = false) {
  await owner.locator('#sample').click();
  await owner.locator('#requireFace').setChecked(requireFace);
  await owner.locator('#draft').click();
  await owner.locator('#terms').fill(terms);
  await owner.locator('#preview').click();
  await expect(owner.locator('.document')).toContainText(terms);
  await owner.locator('#back').click();
  await expect(owner.locator('#terms')).toHaveValue(terms);
  await owner.locator('#preview').click();
  await owner.locator('#issue').click();
  await expect(owner.locator('#link')).toBeVisible();
  return owner.locator('#link').inputValue();
}

async function readAndReview(signer, link) {
  await signer.goto(link);
  const document = signer.locator('.document');
  await expect(document).toContainText(terms);
  await expect(document.locator('input, textarea, select')).toHaveCount(2);
  await document.locator('#partyB').fill(partyB);
  await document.locator('#phone').fill(phone);
  await signer.locator('#review').click();
  await expect(document).toContainText(partyB);
}

async function expectInk(canvas, visible = true) {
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
  await expectInk(canvas);
}

async function expectSigned(page) {
  await expect(page.locator('[data-status="signed"]').first()).toBeVisible();
  await expect(page.locator('.document')).toContainText(partyB);
  await expect(page.locator('.document')).toContainText(terms);
  await expectInk(page.locator('canvas.signature'));
}

test('桌面双会话 · 免核验、空签拦截、鼠标重签、提交失败重试、双方刷新查看结果', async ({ owner, signer }) => {
  // 使用页面内剪贴板替身，避免改写操作者的真实剪贴板。
  await owner.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async value => { window.copied = value; } },
    });
  });
  await owner.reload();
  const link = await issue(owner);
  await owner.locator('#copy').click();
  expect(await owner.evaluate(() => window.copied) === link).toBe(true);
  await readAndReview(signer, link);
  await expect(signer.locator('#verify')).toHaveCount(0);
  await expect(signer.locator('#submit')).toBeDisabled();
  await signer.locator('#write').click();
  const dialog = signer.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: '确认签名' });
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('请先手写签名');
  await draw(signer);
  await dialog.getByRole('button', { name: '撤销' }).click();
  await expectInk(dialog.locator('canvas'), false);
  await draw(signer);
  await confirm.click();
  await expectInk(signer.locator('canvas.signature'));
  await signer.locator('#write').click();
  await dialog.getByRole('button', { name: '清除' }).click();
  await expectInk(dialog.locator('canvas'), false);
  await draw(signer);
  await confirm.click();
  await signer.route('**/api/sign', route => route.abort(), { times: 1 });
  await signer.locator('#submit').click();
  await expect(signer.getByRole('alert')).toBeVisible();
  await expectInk(signer.locator('canvas.signature'));
  await signer.locator('#submit').click();
  await expectSigned(signer);
  await signer.reload();
  await expectSigned(signer);
  await expect(owner.locator('[data-status="signed"]')).toBeVisible({ timeout: 7000 });
  await owner.reload();
  await owner.locator('#records').click();
  await expect(owner.locator('.record')).toHaveCount(1);
  await owner.locator('.record').click();
  await expectSigned(owner);
  await expect(owner.locator('code')).toHaveText(await signer.locator('code').innerText());
});

test.describe('手机触摸模拟', () => {
  test.use({ mobile: true });
  test('竖横屏切换保留输入与笔迹 · 模拟失败、取消、超时后重试通过', async ({ owner, signer }) => {
    await readAndReview(signer, await issue(owner, true));
    await signer.locator('#back').click();
    await signer.setViewportSize(landscape);
    await expect(signer.locator('#partyB')).toHaveValue(partyB);
    await expect(signer.locator('#phone')).toHaveValue(phone);
    await signer.setViewportSize(portrait);
    await signer.locator('#review').click();
    await expect(signer.locator('body')).toContainText('模拟');
    for (const [value, reason] of [['fail', '未通过'], ['cancel', '取消'], ['timeout', '超时']]) {
      await signer.locator('#outcome').selectOption(value);
      await signer.locator('#verify').click();
      await expect(signer.getByRole('alert')).toContainText(reason);
      await expect(signer.locator('#write')).not.toBeVisible();
    }
    await signer.locator('#outcome').selectOption('pass');
    await signer.locator('#verify').click();
    await signer.locator('#write').click();
    await draw(signer, true);
    const canvas = signer.locator('dialog canvas');
    await signer.setViewportSize(landscape);
    await expect.poll(() => canvas.evaluate(el => el.clientWidth)).toBeGreaterThan(550);
    await expectInk(canvas);
    await draw(signer, true);
    await signer.setViewportSize(portrait);
    await expect.poll(() => canvas.evaluate(el => el.clientWidth)).toBeLessThan(390);
    await expectInk(canvas);
    await signer.getByRole('button', { name: '确认签名' }).click();
    await expectInk(signer.locator('canvas.signature'));
    await signer.locator('#submit').click();
    await expectSigned(signer);
  });
});

test('核验在手写后到期，服务端要求重新核验，保留待提交笔迹', async ({ owner, signer, clock }) => {
  await readAndReview(signer, await issue(owner, true));
  await signer.locator('#verify').click();
  await signer.locator('#write').click();
  await draw(signer);
  await signer.getByRole('button', { name: '确认签名' }).click();
  clock.advance(300000);
  await signer.locator('#submit').click();
  await expect(signer.getByRole('alert')).toContainText('重新核验');
  await expect(signer.locator('#submit')).toHaveCount(0);
  await signer.locator('#verify').click();
  await expectInk(signer.locator('canvas.signature'));
  await signer.locator('#submit').click();
  await expectSigned(signer);
});

test('修改重新发起生成独立 V2，同页切换链接保留 V1 原文并清空乙方输入', async ({ owner, signer }) => {
  const first = await issue(owner);
  await owner.locator('#revise').click();
  await owner.locator('#draft').click();
  await expect(owner.locator('#terms')).toHaveValue(terms);
  const revised = '第二版约定使用绿色样稿。';
  await owner.locator('#terms').fill(revised);
  await owner.locator('#preview').click();
  await owner.locator('#issue').click();
  const second = await owner.locator('#link').inputValue();
  expect(first === second).toBe(false);
  await signer.goto(first);
  await expect(signer.locator('.document')).toContainText(terms);
  await expect(signer.locator('body')).toContainText('V1');
  await signer.locator('#partyB').fill(partyB);
  await signer.goto(second);
  await expect(signer.locator('.document')).toContainText(revised);
  await expect(signer.locator('.document')).not.toContainText(terms);
  await expect(signer.locator('body')).toContainText('V2');
  await expect(signer.locator('#partyB')).toHaveValue('');
});

test.describe('服务未配置', () => {
  test.use({ faceMode: 'off' });
  test('合同要求核验时不能进入手写签署', async ({ owner, signer }) => {
    await readAndReview(signer, await issue(owner, true));
    await expect(signer.locator('body')).toContainText('未配置');
    await expect(signer.locator('#write')).not.toBeVisible();
    await expect(signer.locator('#submit')).not.toBeVisible();
  });
});

test('失效和过期链接均有明确提示且无乙方填写入口', async ({ owner, signer, clock }) => {
  const link = await issue(owner);
  await signer.goto(new URL('/sign#invalid', link).href);
  await expect(signer.locator('body')).toContainText(/无效|失效/);
  await expect(signer.locator('#partyB')).toHaveCount(0);
  clock.advance(8 * 86400 * 1000);
  await signer.goto(link);
  await expect(signer.locator('body')).toContainText('过期');
  await expect(signer.locator('#partyB')).toHaveCount(0);
});

test('必填字段和日期校验，返回填写仍保留已编辑的条款', async ({ owner, signer }) => {
  await owner.locator('#draft').click();
  await expect(owner.locator('#partyA')).toBeFocused();
  await owner.locator('#sample').click();
  await owner.locator('#endDate').fill('2000-01-01');
  await owner.locator('#draft').click();
  await expect(owner.locator('#endDate')).toBeFocused();
  await owner.locator('#endDate').fill('2028-12-31');
  await owner.locator('#draft').click();
  await owner.locator('#terms').fill('   ');
  await owner.locator('#preview').click();
  await expect(owner.locator('#terms')).toBeFocused();
  await owner.locator('#terms').fill(terms);
  await owner.locator('#back').click();
  await expect(owner.locator('#endDate')).toHaveValue('2028-12-31');
  await owner.locator('#draft').click();
  await expect(owner.locator('#terms')).toHaveValue(terms);
  await owner.locator('#preview').click();
  await owner.locator('#issue').click();
  await signer.goto(await owner.locator('#link').inputValue());
  await signer.locator('#review').click();
  await expect(signer.locator('#partyB')).toBeFocused();
  await signer.locator('#partyB').fill(partyB);
  await signer.locator('#phone').fill('123');
  await signer.locator('#review').click();
  await expect(signer.locator('#phone')).toBeFocused();
  await expect(signer.locator('#write')).not.toBeVisible();
});
