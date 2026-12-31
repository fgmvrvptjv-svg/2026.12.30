import { test, expect, fits } from './fixtures.js';
import { completed, draft, identity, issue, library, notes, open, preview, read, sign, terms } from './flow.js';

const periods = [
  { key: 'month', label: '月租金', wording: '每月租金', amount: '3500' },
  { key: 'quarter', label: '季度租金', wording: '每季度租金', amount: '10200' },
  { key: 'year', label: '年度租金', wording: '每年租金', amount: '39000' },
];

async function choose(page, entry) {
  const initial = (await page.locator('#period').innerText()).trim();
  await page.locator('#period').click();
  await expect(page.locator('[data-period][aria-pressed=true]')).toHaveCount(1);
  await expect(page.locator('[data-period][aria-pressed=true]')).toContainText(initial);
  await expect(page.locator('[data-period][aria-pressed=true] svg')).toBeVisible();
  for (const item of periods) {
    await expect(page.locator(`[data-period=${item.key}]`)).toContainText(item.label);
  }
  const option = page.locator(`[data-period=${entry.key}]`);
  await option.click();
  await expect(option).not.toBeVisible();
  await expect(page.locator('#period')).toContainText(entry.label);
  await expect(option).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#amount')).toHaveValue('');
}

async function checkPaper(page, entry) {
  const paper = page.locator('.document');
  await expect(paper).toContainText(terms);
  await expect(paper).toContainText(notes);
  const value = (await paper.innerText()).replace(/[\s,，]/g, '');
  expect(value).toMatch(new RegExp(entry.wording + '[^0-9]{0,20}' + entry.amount + '(?![0-9])'));
  expect(value).toMatch(/押金[^0-9]{0,20}3500(?![0-9])/);
  for (const other of periods.filter(p => p !== entry)) expect(value).not.toContain(other.wording);
  await fits(page);
}

for (const mobile of [false, true]) {
  test.describe(mobile ? '390×844 租赁' : '1440×900 租赁', () => {
    test.use({ mobile });

    test('2.1 月季年月、整期金额独立、手改条款与押金不变、回退和无效输入', async ({ owner }) => {
      await draft(owner, '虚构租金切换专项', { lease: true });
      await expect(owner.locator('#period')).toContainText('月租金');
      await owner.locator('#deposit').fill('3500');
      const start = await owner.locator('#startDate').inputValue();
      const end = await owner.locator('#endDate').inputValue();
      await owner.locator('#amount').fill('3500');
      for (const period of [...periods.slice(1), periods[0]]) {
        await choose(owner, period);
        await expect(owner.locator('#deposit')).toHaveValue('3500');
        await expect(owner.locator('#startDate')).toHaveValue(start);
        await expect(owner.locator('#endDate')).toHaveValue(end);
        await expect(owner.locator('#terms')).toHaveValue(terms);
        await owner.locator('#preview').click();
        await expect(owner.locator('#amount')).toBeVisible();
        await owner.locator('#amount').fill(period.amount);
        if (!mobile) await checkPaper(owner, period);
        await preview(owner);
        await checkPaper(owner, period);
        await owner.locator('#back').click();
        await expect(owner.locator('#period')).toContainText(period.label);
        await expect(owner.locator('#amount')).toHaveValue(period.amount);
      }
      for (const invalid of ['0', '7.777', '99999999999.99']) {
        const amount = owner.locator('#amount');
        await amount.fill(invalid);
        await owner.locator('#preview').click();
        await expect(amount).toHaveValue(invalid);
        await expect(owner.locator('#toSign')).toHaveCount(0);
      }
    });

    test('2.1 三周期分别双签、修订不改旧版、重启再对照双方合同库', async ({ owner, signer, app }) => {
      const titles = periods.map(entry => '虚构租约 · ' + entry.label);
      let first;
      for (const [i, entry] of periods.entries()) {
        if (i === 1) {
          await owner.locator('#revise').click();
          await identity(owner);
          await expect(owner.locator('#period')).toContainText(periods[0].label);
          await expect(owner.locator('#terms')).toHaveValue(terms);
          await owner.locator('#title').fill(titles[i]);
        } else {
          if (i) await owner.goto(app.url);
          await draft(owner, titles[i], { lease: true });
          await owner.locator('#deposit').fill('3500');
        }
        if (i) await choose(owner, entry);
        await owner.locator('#amount').fill(entry.amount);
        const link = await issue(owner);
        if (i === 0) first = link;
        else expect(link !== first).toBe(true);
        await expect(owner.locator('body')).toContainText(i === 1 ? 'V2' : 'V1');
        await read(signer, link);
        await checkPaper(signer, entry);
        await sign(signer, link);
        await checkPaper(signer, entry);
        await completed(owner);
        await checkPaper(owner, entry);
      }
      await app.restart();
      for (const [page, tab] of [[owner, '#owned'], [signer, '#signed']]) {
        await page.goto(app.url);
        const rows = await library(page, tab);
        await expect(rows).toHaveCount(3);
        await page.locator('#search').fill(titles[1]);
        await expect(rows).toHaveCount(1);
        const number = (await rows.locator('p').first().textContent()).split(' · ')[0];
        await page.locator('#search').fill(number);
        await expect(rows).toHaveCount(2);
        await page.locator('#search').fill('');
        for (const [i, entry] of periods.entries()) {
          await open(page, tab, titles[i]);
          await completed(page);
          await checkPaper(page, entry);
        }
      }
    });
  });
}
