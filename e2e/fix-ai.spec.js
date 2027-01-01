import { test, expect } from './fixtures.js';
import { identity } from './flow.js';

async function suggest(page, description) {
  await page.locator('#description').fill(description);
  await page.locator('#suggest').click();
}

test('A01 · 超时不显示中止备用候选，清除上次确认入口，重试仅应用新结果', async ({ owner, app }) => {
  const amount = value => ({ fields: { amount: value }, missing: [] });
  await app.restart({ aiMode: ({ description }, signal) => {
    if (description === '中止备用') {
      return new Promise(resolve => signal.addEventListener('abort', () => resolve(amount('520.88'))));
    }
    return amount(description === '重试' ? '601.15' : '180.20');
  } });
  await owner.locator('#general').click();
  await identity(owner);
  const title = '示例合同手填标题';
  await owner.locator('#title').fill(title);
  const terms = await owner.locator('#terms').inputValue();
  await owner.locator('#ai').click();
  await suggest(owner, '上一次');
  await expect(owner.locator('#suggestions')).toContainText('180.20');
  const response = owner.waitForResponse('**/api/ai', { timeout: 20000 });
  await suggest(owner, '中止备用');
  expect((await response).status()).toBe(504);
  await expect(owner.locator('.extra-ai [role=alert]')).toContainText(/超时.*重试/);
  await expect(owner.locator('#applySuggestions')).toHaveCount(0);
  await expect(owner.locator('#amount')).toHaveValue('');
  await expect(owner.locator('#title')).toHaveValue(title);
  await expect(owner.locator('#terms')).toHaveValue(terms);
  await suggest(owner, '重试');
  await expect(owner.locator('#suggestions')).toContainText('601.15');
  await owner.locator('#applySuggestions').click();
  await expect(owner.locator('#amount')).toHaveValue('601.15');
});

test('A02 · 三种合法金额逐项预览，确认只补空白，保留原金额和标题', async ({ owner, app }) => {
  const amounts = ['12345678.12', '123456789.12', '9999999999.99'];
  await app.restart({ aiMode: ({ description }) => ({
    fields: { title: '候选标题', amount: amounts[Number(description)] }, missing: [],
  }) });
  await owner.locator('#general').click();
  await identity(owner);
  const title = '虚构金额测试';
  await owner.locator('#title').fill(title);
  await owner.locator('#ai').click();
  for (const [i, value] of amounts.entries()) {
    await suggest(owner, String(i));
    await expect(owner.locator('#suggestions')).toContainText(value);
    await expect(owner.locator('#amount')).toHaveValue('');
  }
  await owner.locator('#applySuggestions').click();
  await expect(owner.locator('#amount')).toHaveValue(amounts[2]);
  await owner.locator('#ai').click();
  await suggest(owner, '1');
  await owner.locator('#applySuggestions').click();
  await expect(owner.locator('#amount')).toHaveValue(amounts[2]);
  await expect(owner.locator('#title')).toHaveValue(title);
});

test('A03 · 替身预览点分、横线和至的租期原文，混入敏感资料和无效日期不发请求', async ({ owner, app }) => {
  await app.restart({ aiMode: 'stub' });
  let calls = 0;
  owner.on('request', request => { if (request.url().endsWith('/api/ai')) calls++; });
  await owner.locator('#lease').click();
  await identity(owner);
  await owner.locator('#terms').clear();
  await owner.locator('#ai').click();
  const descriptions = ['2027.01.01-2027.12.31', '2027-01-01 - 2027-12-31', '2027.01.01至2027.12.31']
    .map(range => '示例样板间租期' + range + '，年租39000元。');
  for (const text of descriptions) {
    await suggest(owner, text);
    await expect(owner.locator('#suggestions')).toContainText(text);
    await expect(owner.locator('#terms')).toHaveValue('');
  }
  for (const invalid of ['2027.02.29-2027.12.31', '甲'.repeat(1001),
    ...['1' + '0'.repeat(10), '0'.repeat(17) + 'X', '签名', '人脸', 'data:image/png;base64,AAAA']
      .map(extra => descriptions[0] + extra)]) {
    await suggest(owner, invalid);
    await expect(owner.locator('.extra-ai [role=alert]')).toBeVisible();
    await expect(owner.locator('#applySuggestions')).not.toBeVisible();
  }
  expect(calls).toBe(3);
  await suggest(owner, descriptions[0]);
  await owner.locator('#applySuggestions').click();
  expect(await owner.locator('#terms').inputValue()).toContain(descriptions[0]);
});
