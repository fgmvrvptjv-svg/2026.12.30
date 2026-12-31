import { test, expect } from './fixtures.js';
import { draft, issue } from './flow.js';

async function setup(owner) {
  await draft(owner, '虚构复制回执样例');
  await issue(owner);
  await owner.evaluate(() => {
    window.writes = [];
    navigator.clipboard.writeText = value => new Promise((resolve, reject) => {
      window.writes.push(ok => {
        if (!ok) return reject(new Error('模拟拒绝'));
        window.copied = value;
        resolve();
      });
    });
  });
}

async function settle(page, index, ok) {
  await page.evaluate(([i, success]) => window.writes[i](success), [index, ok]);
  if (ok) expect(await page.evaluate(() => window.copied === document.querySelector('#link').value)).toBe(true);
}

async function check(page, success) {
  const feedback = await page.locator('#shareHint:visible, #toast:visible').allTextContents();
  const text = feedback.join(' ');
  const copied = /已复制|复制成功/;
  const manual = /手动复制/;
  expect.soft(text).toMatch(success ? copied : manual);
  expect.soft(text).not.toMatch(success ? manual : copied);
  if (!success) {
    expect(await page.locator('#link').evaluate(el =>
      el.readOnly && el.selectionStart === 0 && el.selectionEnd === el.value.length)).toBe(true);
  }
  await expect(page.locator('.completed')).toHaveCount(0);
}

for (const first of [false, true]) {
  test('A05/B05 复制' + (first ? '成功后失败' : '失败后成功') + '，即时及三秒后只保留最新反馈', async ({ owner }) => {
    await setup(owner);
    const copy = owner.locator('#copy');
    await copy.click();
    await settle(owner, 0, first);
    await check(owner, first);
    await copy.click();
    await settle(owner, 1, !first);
    await check(owner, !first);
    // 覆盖旧版 2800 ms 的提示定时器。
    await owner.waitForTimeout(3100);
    await check(owner, !first);
  });
}

test('A05/B05 快速复制逆序回执、切换分享方式及离开页面后的过期回执', async ({ owner }) => {
  await setup(owner);
  const copy = owner.locator('#copy');
  for (const [i, ok] of [[0, true], [2, false]]) {
    await copy.click();
    await copy.click();
    await settle(owner, i + 1, ok);
    await settle(owner, i, !ok);
    await check(owner, ok);
  }
  await owner.waitForTimeout(3100);
  await check(owner, false);
  await copy.click();
  await owner.locator('#wechat').click();
  const current = await owner.locator('#shareHint').innerText();
  await settle(owner, 4, false);
  await expect(owner.locator('#shareHint')).toHaveText(current);
  await copy.click();
  await owner.locator('#records').click();
  await expect(owner.locator('.record')).toHaveCount(1);
  await owner.evaluate(() => window.writes[5](true));
  await expect(owner.locator('#toast')).toBeHidden();
  await expect(owner.locator('[data-status=pending]')).toHaveCount(1);
});
