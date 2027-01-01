import { PNG } from 'pngjs';
import { test, expect, write } from './fixtures.js';
import { completed, library, linkFrom, notes, preview, read, terms, toSign, verify } from './flow.js';

const oldName = '示例小雨';
const name = '示例小宇';
const phone = '1' + '0'.repeat(9) + '8';
const idCard = '0'.repeat(16) + '8X';
const image = PNG.sync.write(new PNG({ width: 12, height: 12, fill: true }));

async function checkParty(page, stage, face) {
  const doc = page.locator('.document');
  const party = await doc.locator('.party').first().innerText();
  expect.soft(party.includes(name) && !party.includes(oldName), stage + ' · 甲方姓名').toBe(true);
  expect.soft(party.includes('100****0008') && party.includes('000' + '*'.repeat(11) + '008X'),
    stage + ' · 更正后的脱敏资料').toBe(true);
  expect(!party.includes(phone) && !party.includes(idCard)).toBe(true);
  await expect(doc).toContainText(face ? '双方人脸核验（模拟）' : '无需人脸核验');
  await expect(doc).toContainText(terms);
  await expect(doc).toContainText(notes);
  const text = (await doc.innerText()).replace(/[\s,]/g, '');
  expect(text).toContain('每季度租金为人民币10200元，押金为人民币3500元');
  const src = await doc.locator('.extra-view img').getAttribute('src');
  expect(src.endsWith(image.toString('base64'))).toBe(true);
}

async function fillLatest(owner, face) {
  await owner.locator('#name').fill(name);
  await owner.locator('#phone').fill(phone);
  await owner.locator('#idCard').fill(idCard);
  await owner.locator('#requireFace').setChecked(face);
  await expect(owner.locator('#name')).toHaveValue(name);
  expect(await owner.locator('#phone').inputValue() === phone).toBe(true);
  expect(await owner.locator('#idCard').inputValue() === idCard).toBe(true);
  expect(await owner.locator('#requireFace').isChecked()).toBe(face);
  await owner.locator('#start').click();
  if (face) await verify(owner);
  else await expect(owner.locator('#identityStatus')).toContainText('已保存');
}

async function lease(owner) {
  await owner.locator('#example').click();
  await owner.locator('#period').click();
  await owner.locator('[data-period=quarter]').click();
  await owner.locator('#amount').fill('10200');
  await owner.locator('#terms').fill(terms);
  await owner.locator('#notes').fill(notes);
  await owner.locator('#imageFiles').setInputFiles({ name:'演示附件.png', mimeType:'image/png', buffer:image });
  await expect(owner.locator('.extra-image img')).toBeVisible();
}

async function checkSigned({ owner, signer, app }, face) {
  const link = await linkFrom(owner);
  await checkParty(owner, '甲方已签发原件', face);
  await read(signer, link);
  await checkParty(signer, '乙方阅读', face);
  await signer.locator('#accept').click();
  await signer.locator('#sample').click();
  await signer.locator('#review').click();
  await write(signer);
  if (face) await verify(signer, 'pass', '#submit');
  else await signer.locator('#submit').click();
  for (const page of [signer, owner]) {
    await completed(page);
    await checkParty(page, page === owner ? '甲方完成页' : '乙方完成页', face);
  }
  await app.restart();
  for (const [page, tab] of [[owner, '#owned'], [signer, '#signed']]) {
    await page.goto(app.url);
    const rows = await library(page, tab);
    await expect(rows).toHaveCount(1);
    const summary = await rows.innerText();
    expect.soft(summary.includes(name) && !summary.includes(oldName), '重启后列表姓名').toBe(true);
    await rows.locator('.view').click();
    await completed(page);
    await checkParty(page, page === owner ? '重启后甲方库' : '重启后乙方库', face);
  }
}

test('FIX-03 正常首次填写，甲乙双方从预览到重启后六处资料一致', async ({ owner, signer, app }) => {
  await owner.locator('#lease').click();
  await fillLatest(owner, false);
  await lease(owner);
  await checkParty(owner, '电脑起草实时预览', false);
  await preview(owner);
  await checkParty(owner, '正常签前预览', false);
  await toSign(owner);
  await owner.locator('#issue').click();
  await checkSigned({ owner, signer, app }, false);
});

for (const mobile of [false, true]) {
  test.describe(mobile ? '390×844' : '1440×900', () => {
    test.use({ mobile });
    for (const afterInk of [false, true]) {
      test('FIX-03 旧资料在' + (afterInk ? '手写后' : '预览前') + '到达，六处甲方资料一致', async ({ owner, signer, app }) => {
        const held = Promise.withResolvers();
        const release = Promise.withResolvers();
        const result = Promise.withResolvers();
        await owner.route('**/api/draft', async route => {
          held.resolve(route.request().postDataJSON().draftId);
          await release.promise;
          const response = await route.fetch();
          await route.fulfill({ response });
          result.resolve([response.status(), (await response.json()).code]);
        }, { times: 1 });
        await owner.locator('#lease').click();
        await owner.locator('#sample').click();
        await owner.locator('#name').fill(oldName);
        await owner.locator('#start').click();
        const draftId = await held.promise;
        await owner.locator('#new').click();
        await owner.locator('#continue').click();
        await expect(owner.locator('#name')).toHaveValue(oldName);
        const saved = owner.waitForRequest('**/api/draft');
        await fillLatest(owner, false);
        expect((await saved).postDataJSON().draftId).toBe(draftId);
        await lease(owner);
        if (!afterInk) {
          release.resolve();
          await result.promise;
        }
        await preview(owner);
        await checkParty(owner, '甲方全文预览', false);
        await toSign(owner);
        release.resolve();
        const status = await result.promise;
        const issue = owner.waitForResponse('**/api/issue');
        await owner.locator('#issue').click();
        const firstStatus = (await issue).status();
        // 旧实现会要求重新核对。按原提示走完双签，连同旧姓名写入归档一起复现。
        if (firstStatus === 409) {
          await expect(owner.locator('#warning')).toContainText('重新核对');
          await owner.locator('#back').click();
          await expect(owner.locator('#issue')).toHaveText('重新核对全文');
          await owner.locator('#issue').click();
          await checkParty(owner, '重新核对全文', false);
          await owner.locator('#toSign').click();
          await owner.locator('#issue').click();
        }
        await checkSigned({ owner, signer, app }, false);
        expect(status).toEqual([409, 'IDENTITY_CHANGED']);
        expect(firstStatus).toBe(200);
      });
    }
  });
}

test.describe('手机双核验', () => {
  test.use({ mobile: true });

  test('FIX-03 手写后更正甲方资料，重新核验及签字，租约内容和附件不丢失', async ({ owner, signer, app }) => {
    await owner.locator('#lease').click();
    await owner.locator('#sample').click();
    await owner.locator('#name').fill(oldName);
    await owner.locator('#requireFace').check();
    await owner.locator('#start').click();
    await verify(owner);
    await lease(owner);
    await preview(owner);
    await expect(owner.locator('.document .party').first()).toContainText(oldName);
    await toSign(owner, { rotate: true });
    await expect(owner.locator('#ink')).toBeVisible();
    for (let step = 0; step < 2; step++) await owner.locator('#back').click();

    await fillLatest(owner, true);
    await expect(owner.locator('#terms')).toHaveValue(terms);
    await expect(owner.locator('#notes')).toHaveValue(notes);
    await expect(owner.locator('#amount')).toHaveValue('10200');
    await expect(owner.locator('#deposit')).toHaveValue('3500');
    await expect(owner.locator('.extra-image img')).toHaveCount(1);
    await preview(owner);
    await checkParty(owner, '甲方更正资料后重新核对全文', true);
    await owner.locator('#toSign').click();
    await expect(owner.locator('#ink')).toHaveCount(0);
    await expect(owner.locator('#issue')).toBeDisabled();
    await write(owner);
    await owner.locator('#issue').click();
    await checkSigned({ owner, signer, app }, true);
  });
});
