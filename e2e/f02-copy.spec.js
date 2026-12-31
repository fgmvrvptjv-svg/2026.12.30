import { test, expect } from './fixtures.js';
import { draft, identity, issue, library, linkFrom, open } from './flow.js';

const first = '虚构复制原件';
const second = '虚构复制修订件';

async function versions(page) {
  await draft(page, first);
  const v1 = await issue(page);
  await page.locator('#revise').click();
  await identity(page);
  await page.locator('#title').fill(second);
  const v2 = await issue(page);
  expect(v1 !== v2).toBe(true);
  await expect(page.locator('.share')).toContainText('V2');
  await open(page, '#owned', first);
  expect(await linkFrom(page) === v1).toBe(true);
  // V1 延迟实际写入，V2 一经调用即完成。只对比内存里的邀请，不输出链接。
  await page.evaluate(old => {
    window.attempts = [];
    window.release = [];
    navigator.clipboard.writeText = value => new Promise((resolve, reject) => {
      const finish = ok => {
        if (!ok) return reject(new Error('模拟拒绝'));
        window.copied = value;
        resolve();
      };
      window.attempts.push(value === old ? 'V1' : 'V2');
      if (value === old) window.release.push(finish);
      else finish(!window.deny);
    });
  }, v1);
  return v2;
}

async function switchAndCopy(page, v2) {
  await open(page, '#owned', second);
  expect(await linkFrom(page) === v2).toBe(true);
  await page.locator('#copy').click();
}

async function checkLatest(page, v2) {
  await expect(page.locator('#shareHint')).toContainText('已复制');
  expect(await page.evaluate(() => window.copied) === v2).toBe(true);
  await expect(page.locator('.completed')).toHaveCount(0);
}

test('F02 跨版本复制，V2 即时写入也不能被迟到的 V1 覆盖', async ({ owner }) => {
  const v2 = await versions(owner);
  await owner.locator('#copy').click();
  await switchAndCopy(owner, v2);
  expect.soft(await owner.evaluate(() => window.attempts)).toEqual(['V1']);
  expect.soft(await owner.locator('#shareHint').innerText()).not.toContain('已复制');
  await owner.evaluate(() => window.release[0](true));
  await checkLatest(owner, v2);
  expect(await owner.evaluate(() => window.attempts)).toEqual(['V1', 'V2']);
});

test('F02 连点等待所有旧版逆序回执，当前版失败可手动复制及重试', async ({ owner }) => {
  const v2 = await versions(owner);
  const copy = owner.locator('#copy');
  await copy.click();
  await copy.click();
  await owner.evaluate(() => { window.deny = true; });
  await switchAndCopy(owner, v2);
  await copy.click();
  await owner.evaluate(() => window.release[1](false));
  expect(await owner.evaluate(() => window.attempts)).toEqual(['V1', 'V1']);
  await owner.evaluate(() => window.release[0](true));
  await expect(owner.locator('#shareHint')).toContainText('手动复制');
  expect(await owner.evaluate(() => window.attempts)).toEqual(['V1', 'V1', 'V2']);
  expect(await owner.locator('#link').evaluate((el, url) =>
    el.value === url && el.selectionStart === 0 && el.selectionEnd === url.length, v2)).toBe(true);
  await owner.evaluate(() => { window.deny = false; });
  await copy.click();
  await checkLatest(owner, v2);
});

test('F02 等待中改用微信或离开页面，不补写过时的复制请求', async ({ owner }) => {
  const v2 = await versions(owner);
  await owner.locator('#copy').click();
  await switchAndCopy(owner, v2);
  await owner.locator('#wechat').click();
  const message = await owner.locator('#shareHint').innerText();
  await owner.evaluate(() => window.release[0](false));
  await expect(owner.locator('#shareHint')).toHaveText(message);
  expect(await owner.evaluate(() => window.attempts)).toEqual(['V1']);
  await open(owner, '#owned', first);
  await owner.locator('#copy').click();
  await switchAndCopy(owner, v2);
  await expect(await library(owner)).toHaveCount(2);
  await owner.evaluate(() => window.release[1](true));
  expect(await owner.evaluate(() => window.attempts)).toEqual(['V1', 'V1']);
  await expect(owner.locator('#toast')).toBeHidden();
  await expect(owner.locator('[data-status=pending]')).toHaveCount(2);
});
