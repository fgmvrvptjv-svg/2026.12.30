import { expect, fits, ink, write } from './fixtures.js';

export const terms = '第一条　虚构样稿以书面交接为准。\n第二条　请保留蓝色封面。';
export const notes = '乙方可见演示附件\n多行备注末句';
export const expired = 8 * 86400 * 1000;

export async function identity(page, requireFace = false) {
  await page.locator('#sample').click();
  await page.locator('#requireFace').setChecked(requireFace);
  await expect(page.locator('#start')).toContainText(requireFace ? '先核验我的身份' : '保存本人资料');
  await expect(page.locator('#terms')).toBeVisible();
  await expect(page.locator('#terms')).toBeEnabled({ enabled: !requireFace });
  await fits(page);
  await page.locator('#start').click();
  if (!requireFace) await expect(page.locator('#identityStatus')).toContainText('已保存');
}

export async function verify(page, outcome = 'pass', button = '#verify') {
  await page.locator('#outcome').selectOption(outcome);
  await page.locator(button).click();
}

export async function rejected(page, button = '#verify') {
  for (const [choice, reason] of [['fail', /失败|未通过/], ['cancel', /取消/], ['timeout', /超时/],
    ['expired', /过期/], ['off', /未配置/]]) {
    await verify(page, choice, button);
    await expect(page.locator('#warning')).toContainText(reason);
    await expect(page.locator('#link, .completed')).toHaveCount(0);
  }
}

export async function draft(page, title, { face = false, lease = false } = {}) {
  await page.locator(lease ? '#lease' : '#general').click();
  await identity(page, face);
  if (face) await verify(page);
  await page.locator('#example').click();
  await page.locator('#title').fill(title);
  await page.locator('#terms').fill(terms);
  await page.locator('#notes').fill(notes);
}

export async function preview(page) {
  await page.locator('#preview').click();
  await expect(page.locator('#toSign')).toBeVisible();
  await fits(page);
  await expect(page.locator('#link')).toHaveCount(0);
}

export async function toSign(page, options) {
  await page.locator('#toSign').click();
  await expect(page.locator('#link')).toHaveCount(0);
  await write(page, options);
}

export async function linkFrom(page) {
  await expect(page.locator('#link')).toBeVisible();
  await expect(page.locator('body')).toContainText(/甲方已签字\s*·\s*待乙方签署/);
  await expect(page.locator('.completed')).toHaveCount(0);
  await fits(page);
  return page.locator('#link').inputValue();
}

export async function issue(page, options) {
  await preview(page);
  await toSign(page, options);
  await page.locator('#issue').click();
  return linkFrom(page);
}

export async function read(page, link) {
  await page.goto(link);
  await expect(page.locator('#accept')).toBeVisible();
  await expect(page.locator('#name, #phone, #idCard, #outcome, #issue')).toHaveCount(0);
  await ink(page.locator('.document canvas').first());
  await fits(page);
}

export async function review(page, link) {
  await read(page, link);
  await page.locator('#accept').click();
  await page.locator('#sample').click();
  await page.locator('#review').click();
  await expect(page.locator('#write')).toBeVisible();
  await expect(page.locator('#outcome')).toHaveCount(0);
}

export async function completed(page) {
  await expect(page.locator('.completed')).toContainText('合同已签署完毕', { timeout: 9000 });
  const signatures = page.locator('.document canvas');
  await expect(signatures).toHaveCount(2);
  await ink(signatures.first());
  await ink(signatures.last());
  await fits(page);
}

export async function sign(page, link) {
  await review(page, link);
  await write(page);
  await page.locator('#submit').click();
  await completed(page);
}

export async function library(page, tab = '#owned') {
  await page.locator('#records').click();
  await page.locator(tab).click();
  await expect(page.locator('#search')).toBeVisible();
  await fits(page);
  return page.locator('.record');
}

export async function open(page, tab, title) {
  const records = await library(page, tab);
  await records.filter({ hasText: title }).locator('.view').click();
  await expect(page.locator('.document')).toContainText(title);
}

export async function loseReceipt(page, path) {
  let committed = false;
  await page.route('**/api/' + path, async route => {
    const response = await route.fetch();
    committed = response.ok();
    await route.abort();
  }, { times: 1 });
  return () => expect(committed, '须先在服务端写入成功，再模拟回执丢失').toBe(true);
}
