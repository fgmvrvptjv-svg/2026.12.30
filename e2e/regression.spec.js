import { test, expect, write, fits } from './fixtures.js';
import { draft, identity, issue, review, open, library, sign, completed, read, terms, preview, toSign } from './flow.js';

// 新上下文同时首次访问首页。同一甲方的两个标签各自起草，均顺利签完后再查库。
for (const preRead of [false, true]) {
  for (const delay of [false, true]) {
    test(`R01 首次并发发起 · ${preRead ? '先读记录' : '未预读'} / ${delay ? '延迟响应' : '正常响应'}`,
      async ({ app, user, signer }) => {
        const one = await user();
        const two = await one.context().newPage();
        await Promise.all([one, two].map(p => p.goto(app.url)));
        if (preRead) {
          await expect(await library(one)).toHaveCount(0);
          await one.goto(app.url);
        }
        if (delay) {
          await one.route('**/api/issue', async route => {
            const response = await route.fetch();
            await new Promise(resolve => setTimeout(resolve, 650));
            await route.fulfill({ response });
          });
        }
        const [a, b] = await Promise.all([one, two].map(async (page, i) => {
          await draft(page, '虚构并发样例' + i);
          return issue(page);
        }));
        expect(a !== b).toBe(true);
        await sign(signer, a);
        await sign(signer, b);
        await one.reload();
        await two.reload();
        for (const p of [one, two]) {
          const rows = await library(p);
          await expect(rows).toHaveCount(2);
          await expect(rows.filter({ hasText: '虚构并发样例0' })).toHaveCount(1);
          await expect(rows.filter({ hasText: '虚构并发样例1' })).toHaveCount(1);
          await p.locator('#filter').selectOption('signed');
          await expect(rows).toHaveCount(2);
          await expect(await library(p, '#signed')).toHaveCount(0);
        }
        await expect(await library(signer)).toHaveCount(0);
        await expect(await library(signer, '#signed')).toHaveCount(2);
      });
  }
}

async function invalid(page, selector, value, button, reason) {
  const field = page.locator(selector);
  await field.fill(value);
  await page.locator(button).click();
  await expect(field).toBeFocused();
  expect(await field.inputValue() === value).toBe(true);
  expect(await field.evaluate(el => el.validationMessage)).toMatch(reason);
}

async function invalidIds(page, button) {
  await invalid(page, '#name', '', button, /姓名/);
  await page.locator('#sample').click();
  await invalid(page, '#phone', '1' + '0'.repeat(11), button, /手机号/);
  await page.locator('#sample').click();
  await invalid(page, '#idCard', '0'.repeat(18) + 'x', button, /身份证/);
  await page.locator('#sample').click();
}

test('R02 和 R06 中文多行、备注、金额和双方证件无静默截断，结束日优先必填', async ({ owner, signer }) => {
  await owner.locator('#general').click();
  await invalidIds(owner, '#start');
  await owner.locator('#start').click();
  await expect(owner.locator('#identityStatus')).toContainText('已保存');
  await owner.locator('#example').click();
  await invalid(owner, '#endDate', '', '#preview', /请填写结束日期/);
  await invalid(owner, '#endDate', '2000-01-01', '#preview', /早于/);
  await owner.locator('#endDate').fill('2029-12-31');
  await invalid(owner, '#amount', '9'.repeat(11) + '.99', '#preview', /金额/);
  await owner.locator('#amount').fill('9'.repeat(10) + '.99');
  const text = '\n' + ('中文条款'.repeat(62) + '。\n').repeat(39) + '文'.repeat(244) + '末句不可丢';
  const notes = '\n' + ('虚构备注'.repeat(62) + '。\n').repeat(7) + '注'.repeat(244) + '保留所有字';
  expect(text.length).toBe(10000);
  expect(notes.length).toBe(2000);
  await invalid(owner, '#terms', '   ', '#preview', /请填写/);
  // 直接插入文本触发浏览器的长度限制，与逐字符输入不同，不操作真实剪贴板。
  const extended = text + '续'.repeat(12);
  await owner.locator('#terms').clear();
  await owner.keyboard.insertText(extended);
  await owner.locator('#preview').click();
  await expect(owner.locator('#terms')).toHaveValue(extended);
  expect(await owner.locator('#terms').evaluate(el => el.validationMessage)).toContain('10000');
  await owner.locator('#terms').fill(text);
  await invalid(owner, '#notes', notes + '超', '#preview', /2000/);
  await owner.locator('#notes').fill(notes);
  await preview(owner);
  await owner.locator('#back').click();
  expect(await owner.locator('#terms').inputValue() === text).toBe(true);
  expect(await owner.locator('#notes').inputValue() === notes).toBe(true);
  const link = await issue(owner);
  await read(signer, link);
  await signer.locator('#accept').click();
  await invalidIds(signer, '#review');
  await signer.locator('#review').click();
  await write(signer);
  await signer.locator('#submit').click();
  for (const p of [signer, owner]) {
    await completed(p);
    const raw = await p.locator('.document').textContent();
    expect(raw.includes(text) && raw.includes(notes)).toBe(true);
    const parties = await p.locator('.document .party').allTextContents();
    expect(parties).toHaveLength(2);
    for (const person of parties) {
      expect(!/\d{11}/.test(person) && person.includes('****')).toBe(true);
    }
    await fits(p);
  }
});

test('R03 独立草稿、继续编辑、修订 V2、另建 V1 分开，同标签切换无残留', async ({ owner, signer, app }) => {
  const first = '虚构原合同';
  const revised = '虚构新修订';
  const newTitle = '虚构另建';
  await draft(owner, first);
  const v1 = await issue(owner);
  await owner.goto(app.url);
  await draft(owner, '虚构未发草稿');
  await open(owner, '#owned', first);
  await owner.locator('#revise').click();
  await identity(owner);
  await expect(owner.locator('#title')).toHaveValue(first);
  await owner.locator('#title').fill(revised);
  await owner.locator('#terms').fill('另行约定绿色样稿');
  const v2 = await issue(owner);
  expect(v2 !== v1).toBe(true);
  await expect(owner.locator('body')).toContainText('V2');
  await owner.locator('#new').click();
  await owner.locator('#continue').click();
  await expect(owner.locator('#title')).toHaveValue('虚构未发草稿');
  await owner.locator('#new').click();
  await draft(owner, newTitle);
  await issue(owner);
  await expect(owner.locator('body')).toContainText('V1');
  await read(signer, v1);
  await expect(signer.locator('.document')).toContainText(terms);
  await signer.locator('#accept').click();
  await signer.locator('#sample').click();
  await read(signer, v2);
  await expect(signer.locator('.document')).toContainText('另行约定绿色样稿');
  await signer.locator('#accept').click();
  await expect(signer.locator('#name')).toHaveValue('');
});

test('R04 同一份邀请的另一份不同提交提示未生效，不多归档', async ({ owner, signer, user }) => {
  await draft(owner, '虚构签署冲突');
  const link = await issue(owner);
  const other = await user();
  await review(other, link);
  await other.locator('#back').click();
  await other.locator('#name').fill('虚构未归档');
  await other.locator('#review').click();
  await write(other);
  await sign(signer, link);
  await other.locator('#submit').click();
  await expect(other.locator('body')).toContainText('未生效');
  await completed(owner);
  await expect(owner.locator('.document')).not.toContainText('虚构未归档');
  await expect(await library(owner)).toHaveCount(1);
});

test('R05 提交仍在途中切到合同库，延迟回执不会覆盖当前页面或产生第二份合同', async ({ owner }) => {
  await draft(owner, '虚构延迟发起');
  await preview(owner);
  await toSign(owner);
  const committed = Promise.withResolvers();
  const release = Promise.withResolvers();
  await owner.route('**/api/issue', async route => {
    const response = await route.fetch();
    committed.resolve(response.ok());
    await release.promise;
    await route.fulfill({ response });
  });
  const delivered = owner.waitForResponse('**/api/issue');
  await owner.locator('#issue').click();
  try {
    expect(await committed.promise).toBe(true);
    await expect(await library(owner)).toHaveCount(1);
  } finally {
    release.resolve();
  }
  await delivered;
  await expect(owner.locator('#list')).toBeVisible();
  await owner.reload();
  await expect(owner.locator('.record')).toHaveCount(1);
});
