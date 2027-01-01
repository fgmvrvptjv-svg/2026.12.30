import { PNG } from 'pngjs';
import { test, expect, ink, write } from './fixtures.js';
import { completed, linkFrom, notes, preview, read, terms, verify } from './flow.js';

const initial = { name: '示例小雨', phone: '1' + '0'.repeat(9) + '1', idCard: '0'.repeat(16) + '1X' };
const final = { name: '示例小宇', phone: '1' + '0'.repeat(9) + '4', idCard: '0'.repeat(16) + '5x' };

async function checkParty(page, person, face) {
  const paper = page.locator('.document');
  const party = paper.locator('.party').first();
  await expect(party).toContainText(person.name);
  const text = await party.textContent();
  expect(text.includes(person.phone) || text.toUpperCase().includes(person.idCard.toUpperCase())).toBe(false);
  expect(text).toContain('100****' + person.phone.slice(-4));
  expect.soft(text).toContain('000***********' + person.idCard.slice(-4).toUpperCase());
  await expect(paper).toContainText(face ? '双方人脸核验（模拟）' : '无需人脸核验');
}

async function completeBoth(owner, signer, face, check) {
  await owner.locator('#issue').click();
  const link = await linkFrom(owner);
  await check(owner);
  await read(signer, link);
  await check(signer);
  await signer.locator('#accept').click();
  await signer.locator('#sample').click();
  await signer.locator('#review').click();
  await write(signer);
  if (face) await verify(signer, 'pass', '#submit');
  else await signer.locator('#submit').click();
  for (const page of [signer, owner]) {
    await completed(page);
    await check(page);
  }
}

test('FIX-03 连续单改姓名、手机、证件与核验开关，逐次作废旧笔迹并保留季度租约和附件', async ({ owner, signer }) => {
  await owner.locator('#lease').click();
  await owner.locator('#sample').click();
  await owner.locator('#name').fill(initial.name);
  await owner.locator('#requireFace').check();
  await owner.locator('#start').click();
  await verify(owner);
  await owner.locator('#example').click();
  await owner.locator('#period').click();
  await owner.locator('[data-period=quarter]').click();
  await owner.locator('#amount').fill('10200');
  await owner.locator('#terms').fill(terms);
  await owner.locator('#notes').fill(notes);
  const png = new PNG({ width: 8, height: 8 });
  png.data.fill(192);
  const buffer = PNG.sync.write(png);
  await owner.locator('#imageFiles').setInputFiles({ name: '虚构色卡.png', mimeType: 'image/png', buffer });
  await expect(owner.locator('.extra-image img')).toBeVisible();

  const current = { ...initial };
  let face = true;
  async function check(page) {
    await checkParty(page, current, face);
    const doc = page.locator('.document');
    const raw = await doc.textContent();
    expect(raw).toContain(terms);
    expect(raw).toContain(notes);
    const compact = raw.replace(/[\s,]/g, '');
    expect(compact).toContain('每季度租金为人民币10200元');
    expect(compact).toContain('押金为人民币3500元');
    const src = await doc.locator('.extra-view img').getAttribute('src');
    expect(src.split(',')[1] === buffer.toString('base64')).toBe(true);
  }

  // 每次只改变一项，先留下旧签名，再检查更正后不能带到下次签发。
  for (const key of [null, 'name', 'phone', 'idCard', 'requireFace', 'requireFace']) {
    if (key) {
      for (let i = 0; i < 2; i++) await owner.locator('#back').click();
      if (key === 'requireFace') {
        face = !face;
        await owner.locator('#requireFace').setChecked(face);
      } else {
        current[key] = final[key];
        await owner.locator('#' + key).fill(current[key]);
      }
      await expect(owner.locator('#changed')).toContainText('重新核对');
      await owner.locator('#start').click();
      if (face) {
        await expect(owner.locator('#verify')).toBeVisible();
        await expect(owner.locator('#terms')).toBeVisible();
        await expect(owner.locator('#terms')).toBeDisabled();
        await verify(owner);
        await expect(owner.locator('#terms')).toBeEnabled();
      } else {
        await expect(owner.locator('#identityStatus')).toContainText('已保存');
      }
    }
    await expect(owner.locator('#amount')).toHaveValue('10200');
    await expect(owner.locator('#deposit')).toHaveValue('3500');
    await expect(owner.locator('#notes')).toHaveValue(notes);
    await preview(owner);
    await check(owner);
    await owner.locator('#toSign').click();
    await expect(owner.locator('#issue')).toBeDisabled();
    await expect(owner.locator('#ink')).toHaveCount(0);
    await write(owner);
    await ink(owner.locator('#ink'));
  }
  await completeBoth(owner, signer, true, check);
});

test('FIX-03 首份资料已写入但回执迟到，重新核对后签发及双签使用更正资料', async ({ owner, signer, app }) => {
  const saved = Promise.withResolvers();
  const release = Promise.withResolvers();
  const delivered = owner.waitForResponse(r => r.url().endsWith('/api/draft')
    && r.request().postDataJSON().identity.name === initial.name);
  await owner.route('**/api/draft', async route => {
    const response = await route.fetch();
    saved.resolve(response.ok());
    await release.promise;
    await route.fulfill({ response });
  }, { times: 1 });
  await owner.locator('#general').click();
  await owner.locator('#sample').click();
  await owner.locator('#name').fill(initial.name);
  await owner.locator('#start').click();
  try {
    expect(await saved.promise).toBe(true);
    await owner.locator('#new').click();
    await owner.locator('#continue').click();
    for (const [key, value] of Object.entries(final)) await owner.locator('#' + key).fill(value);
    await owner.locator('#start').click();
    await expect(owner.locator('#identityStatus')).toContainText('已保存');
    await owner.locator('#example').click();
  } finally {
    release.resolve();
  }
  await (await delivered).finished();
  // 暂存一次旧正文预览，待甲方已核对更新的正文后才让它到达，触发重新核对。
  let earlier;
  await owner.route('**/api/preview', route => {
    earlier = route.request();
    return route.abort();
  }, { times: 1 });
  await owner.locator('#preview').click();
  await expect(owner.locator('#warning')).toBeVisible();
  await owner.locator('#terms').fill(terms);
  const check = async page => {
    await checkParty(page, final, false);
    await expect(page.locator('.document')).toContainText(terms);
  };
  await preview(owner);
  await check(owner);
  await owner.locator('#toSign').click();
  await write(owner);
  const headers = { 'X-Actor': earlier.headers()['x-actor'] };
  const late = await owner.request.post(app.url + '/api/preview', { headers, data: earlier.postDataJSON() });
  expect(late.status()).toBe(200);
  const rejected = owner.waitForResponse('**/api/issue');
  await owner.locator('#issue').click();
  expect((await (await rejected).json()).code).toBe('PREVIEW_REQUIRED');
  await expect(owner.locator('#warning')).toContainText('重新核对');
  await owner.locator('#back').click();
  await expect(owner.locator('#issue')).toHaveText('重新核对全文');
  await owner.locator('#issue').click();
  await check(owner);
  await owner.locator('#toSign').click();
  await ink(owner.locator('#ink'));
  await completeBoth(owner, signer, false, check);
});
