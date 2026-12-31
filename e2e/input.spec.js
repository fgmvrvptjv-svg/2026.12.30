import { test, expect, fits } from './fixtures.js';
import { draft, preview } from './flow.js';

test.use({ mobile:true });

test('R02 手机大量换行整段输入，超限保留、修正后原文预览，模拟键盘收缩', async ({ owner }) => {
  await draft(owner, '虚构长文演示');
  const input = owner.locator('#terms');
  const text = '中文条款\n'.repeat(1999) + '末句不可丢';
  await input.focus();
  await owner.setViewportSize({ width:390, height:475 });
  await input.scrollIntoViewIfNeeded();
  const box = await input.boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(475);
  expect((await owner.locator('.actions').boundingBox()).y).toBeGreaterThanOrEqual(box.y + box.height);
  await fits(owner);
  await input.selectText();
  await owner.keyboard.insertText(text + '续'.repeat(12));
  await owner.locator('#preview').click();
  await expect(input).toHaveValue(text + '续'.repeat(12));
  expect(await input.evaluate(el => el.validationMessage)).toContain('10000');
  await owner.setViewportSize({ width:390,height:844 });
  await input.selectText();
  await owner.keyboard.insertText(text);
  await preview(owner);
  expect(await owner.locator('.terms').first().textContent() === text).toBe(true);
  await owner.locator('#back').click();
  await expect(input).toHaveValue(text);
});
