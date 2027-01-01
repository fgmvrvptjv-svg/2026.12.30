import { test, expect, portrait, landscape, fits, write, ink } from './fixtures.js';
import {
  terms, notes, expired, identity, verify, rejected, draft, preview, toSign, issue, linkFrom,
  review, read, completed, library, loseReceipt, sign,
} from './flow.js';

test('桌面免核验 · 双栏、全文返回、双方重签、自动更新与 R05 双端回执丢失', async ({ owner, signer }) => {
  const title = '虚构蓝图交付协议';
  await draft(owner, title);
  const paper = owner.locator('.document');
  await expect(paper).toContainText(terms);
  const box = await paper.boundingBox();
  const form = await owner.locator('#title').boundingBox();
  expect(box.x).toBeGreaterThan(form.x + form.width);
  await preview(owner);
  await expect(paper).toContainText(notes);
  await owner.locator('#back').click();
  await expect(owner.locator('#terms')).toHaveValue(terms);
  await preview(owner);
  await toSign(owner, { check: true });
  await owner.locator('#write').click();
  await owner.locator('.pad-clear').click();
  await owner.locator('.pad-cancel').click();
  await owner.locator('#write').click();
  await ink(owner.locator('.pad-canvas'));
  await owner.locator('.pad-confirm').click();

  const issued = await loseReceipt(owner, 'issue');
  await owner.locator('#issue').click();
  await expect(owner.locator('#warning')).toBeVisible();
  issued();
  await owner.locator('#issue').click();
  const link = await linkFrom(owner);
  await review(signer, link);
  await write(signer, { check: true });
  await write(signer);
  await expect(signer.locator('#outcome')).toHaveCount(0);
  const signed = await loseReceipt(signer, 'sign/finish');
  await signer.locator('#submit').click();
  await expect(signer.locator('#warning')).toBeVisible();
  signed();
  await signer.locator('#submit').click();
  await completed(signer);
  await completed(owner);
  for (const [page, tab] of [[owner, '#owned'], [signer, '#signed']]) {
    await page.reload();
    const rows = await library(page, tab);
    await expect(rows).toHaveCount(1);
    await rows.locator('.view').click();
    await completed(page);
    await expect(page.locator('.document')).toContainText(terms);
    await expect(page.locator('.document')).toContainText(notes);
  }
});

test.describe('手机双方独立会话', () => {
  test.use({ mobile: true });

  test('强制双核验 · 手写顺序、两端失败重试、横竖屏保留输入及笔迹、R07 长文', async ({ app, owner, signer }) => {
    await owner.locator('#general').click();
    await identity(owner, true);
    await expect(owner.locator('#terms')).toBeVisible();
    await expect(owner.locator('#terms')).toBeDisabled();
    await expect(owner.locator('#write')).toHaveCount(0);
    await rejected(owner);
    await expect(owner.locator('#terms')).toBeDisabled();
    await verify(owner);
    await expect(owner.locator('#terms')).toBeEnabled();
    await owner.locator('#example').click();
    await owner.locator('#terms').fill(terms.repeat(70));
    await preview(owner);
    await owner.locator('[data-jump="#decision"]').click();
    await expect(owner.locator('#toSign')).toBeInViewport();
    await toSign(owner, { rotate: true, check: true });
    await owner.locator('#issue').click();
    const link = await linkFrom(owner);
    // 甲方临时凭据失效，已锁定版本仍允许乙方继续。
    app.advance(6 * 60 * 1000);
    await read(signer, link);
    await signer.locator('[data-jump="#decision"]').click();
    await expect(signer.locator('#accept')).toBeInViewport();
    await signer.locator('#accept').click();
    await expect(signer.locator('#remaining')).toContainText('还需填写 3 项');
    await signer.locator('#sample').click();
    await expect(signer.locator('#remaining')).toContainText('已填写');
    const phone = await signer.locator('#phone').inputValue();
    // 只模拟软键盘收缩后的可用空间，不宣称复现真实输入法和系统安全区。
    await signer.setViewportSize({ width: 390, height: 450 });
    await signer.locator('#idCard').click();
    await expect(signer.locator('#idCard')).toBeInViewport();
    await fits(signer);
    await signer.setViewportSize(landscape);
    await fits(signer);
    await signer.setViewportSize(portrait);
    expect(await signer.locator('#phone').inputValue() === phone).toBe(true);
    await signer.locator('#review').click();
    await expect(signer.locator('#outcome')).toHaveCount(0);
    await signer.locator('#back').click();
    expect(await signer.locator('#phone').inputValue() === phone).toBe(true);
    await signer.locator('#review').click();
    await signer.locator('[data-jump="#signArea"]').click();
    await expect(signer.locator('#write')).toBeInViewport();
    await signer.locator('[data-jump=".document"]').click();
    await expect(signer.locator('.document h2')).toBeInViewport();
    await signer.locator('[data-jump="#signArea"]').click();
    await write(signer, { rotate: true });
    await expect(signer.locator('#submit')).toContainText('核验并完成签署');
    await rejected(signer, '#submit');
    await expect(owner.locator('.completed')).toHaveCount(0);
    await verify(signer, 'pass', '#submit');
    await completed(signer);
    await completed(owner);
    for (const [page, tab] of [[owner, '#owned'], [signer, '#signed']]) {
      const rows = await library(page, tab);
      await expect(rows).toHaveCount(1);
      await rows.locator('.view').click();
      await completed(page);
    }
  });
});

test('甲方核验到期重新核验，乙方更改本人资料后重新签字', async ({ app, owner, signer }) => {
  await draft(owner, '虚构甲方重验', { face: true });
  await preview(owner);
  await toSign(owner);
  app.advance(6 * 60 * 1000);
  await owner.locator('#issue').click();
  await expect(owner.locator('#link')).toHaveCount(0);
  await verify(owner);
  await owner.locator('#issue').click();
  await review(signer, await linkFrom(owner));
  await write(signer);
  await signer.locator('#back').click();
  await signer.locator('#name').fill('示例乙丙');
  await signer.locator('#review').click();
  await expect(signer.locator('#outcome')).toHaveCount(0);
  await write(signer);
  await verify(signer, 'pass', '#submit');
  await completed(signer);
});

test('未配置核验服务时甲乙双方均不能提前完成，恢复配置后可继续', async ({ owner, signer, app }) => {
  await app.restart({ faceMode: 'off' });
  await owner.locator('#general').click();
  await identity(owner, true);
  await verify(owner);
  await expect(owner.locator('body')).toContainText('未配置');
  await expect(owner.locator('#terms')).toBeVisible();
  await expect(owner.locator('#terms')).toBeDisabled();
  await expect(owner.locator('#write, #link')).toHaveCount(0);
  await app.restart({ faceMode: 'mock' });
  await verify(owner);
  await owner.locator('#example').click();
  const link = await issue(owner);
  await app.restart({ faceMode: 'off' });
  await review(signer, link);
  await write(signer);
  await verify(signer, 'pass', '#submit');
  await expect(signer.locator('body')).toContainText('未配置');
  await expect(signer.locator('.completed')).toHaveCount(0);
  await app.restart({ faceMode: 'mock' });
  await verify(signer, 'pass', '#submit');
  await completed(signer);
});

test('邀请失效、过期与已签提示，甲乙方库保留档案且第三会话无关', async ({ app, owner, signer, user }) => {
  await draft(owner, '虚构签署成功');
  const link = await issue(owner);
  await sign(signer, link);
  const other = await user();
  await other.goto(link);
  await expect(other.locator('body')).toContainText(/已签/);
  await expect(other.locator('#accept, #write')).toHaveCount(0);
  await owner.goto(app.url);
  await draft(owner, '虚构过期待签');
  const pending = await issue(owner);
  app.advance(expired);
  for (const [url, reason] of [[app.url + '/sign#invalid', /失效|无效/], [link, /过期/], [pending, /过期/]]) {
    await other.goto(url);
    await expect(other.locator('body')).toContainText(reason);
    await expect(other.locator('#accept, #write')).toHaveCount(0);
  }
  await other.goto(app.url);
  await expect(await library(other)).toHaveCount(0);
  await expect(await library(other, '#signed')).toHaveCount(0);
  const rows = await library(owner);
  await expect(rows).toHaveCount(2);
  await owner.locator('#filter').selectOption('expired');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('虚构过期待签');
  await expect(await library(signer, '#signed')).toHaveCount(1);
});
