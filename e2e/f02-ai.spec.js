import { test, expect } from './fixtures.js';
import { identity } from './flow.js';

test('F03 · 预览和确认保留租期与租金之间的空白，混入敏感内容不发请求', async ({ owner, app }) => {
  await app.restart({ aiMode: 'stub' });
  await owner.locator('#lease').click();
  await identity(owner);
  const terms = owner.locator('#terms');
  const calls = [];
  owner.on('request', req => {
    if (req.url().endsWith('/api/ai')) calls.push(req.postDataJSON());
  });
  const dates = ['2027.01.01-2027.12.31', '2027-01-01 - 2027-12-31', '2027.01.01至2027.12.31'];
  for (const [i, range] of dates.entries()) {
    for (const gap of [' ', '   ', '\n']) {
      const description = '租期' + range + gap + (i === 1 ? '3500元/月' : '39000元/年');
      await terms.clear();
      await owner.locator('#ai').click();
      await owner.locator('#description').fill(description);
      await owner.locator('#suggest').click();
      await expect(owner.locator('#applySuggestions')).toBeVisible();
      expect(calls.at(-1)).toEqual({ description });
      // 直接比较原始字符，避免 Playwright 文本断言将换行和多个空格折叠。
      expect(await owner.locator('#suggestions').textContent()).toContain(description);
      await expect(terms).toHaveValue('');
      await owner.locator('#applySuggestions').click();
      expect(await terms.inputValue()).toContain(description);
    }
  }
  await owner.locator('#ai').click();
  for (const extra of ['100 0000 0000', '0'.repeat(17) + 'X', '人脸', '签名', 'data:image/png;base64,AAAA']) {
    await owner.locator('#description').fill('租期' + dates[0] + ' 39000元/年\n' + extra);
    await owner.locator('#suggest').click();
    await expect(owner.locator('.extra-ai [role=alert]')).toBeVisible();
    await expect(owner.locator('#applySuggestions')).toHaveCount(0);
  }
  expect(calls).toHaveLength(9);
});
