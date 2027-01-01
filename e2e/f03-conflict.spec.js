import { test, expect, write } from './fixtures.js';
import { draft, preview, toSign, linkFrom, verify, notes, terms, review, completed } from './flow.js';

test('FIX-03 预览回执的脱敏号码或核验选项不符，阻止进入签字并保留原文', async ({ owner }) => {
  await draft(owner, '虚构快照核对');
  for (const field of ['phone', 'idCard', 'requireFace']) {
    await owner.route('**/api/preview', async route => {
      const response = await route.fetch();
      const data = await response.json();
      if (field === 'requireFace') data.requireFace = true;
      else data.partyA[field] = data.partyA[field].slice(0, -1) + '9';
      await route.fulfill({ response, json:data });
    }, { times:1 });
    await owner.locator('#preview').click();
    await expect(owner.locator('#warning')).toContainText('重新核对');
    await expect(owner.locator('#toSign,#issue')).toHaveCount(0);
    await expect(owner.locator('#requireFace')).not.toBeChecked();
    await owner.locator('#start').click();
    await expect(owner.locator('#identityStatus')).toContainText('已保存');
    await expect(owner.locator('#terms')).toHaveValue(terms);
  }
  await preview(owner);
});

// 服务端已经接受另一版资料。当前页面必须停止签发，等甲方确认自己的资料。
for (const stage of ['签发', '重新核对']) {
  test('FIX-03 ' + stage + '时服务端资料版本已变，保留合同并重新核验、手写', async ({ owner, signer, app }) => {
    const saved = owner.waitForRequest('**/api/draft');
    await draft(owner, '虚构资料确认样例', { lease:true, face:true });
    const req = await saved;
    const { draftId, type, identity, identityVersion } = req.postDataJSON();
    expect(type).toBe('lease');
    await preview(owner);
    await toSign(owner);
    if (stage === '重新核对') {
      await owner.route('**/api/issue', route => route.abort(), { times:1 });
      await owner.locator('#issue').click();
      await expect(owner.locator('#warning')).toContainText('查询');
      await owner.locator('#back').click();
      await expect(owner.locator('#issue')).toHaveText('重新核对全文');
      await owner.locator('#issue').click();
    }
    const later = await owner.request.post(app.url + '/api/draft', {
      headers: { 'X-Actor':req.headers()['x-actor'] },
      data: { draftId, type, identityVersion:identityVersion + 2, identity:{ ...identity, name:'示例小雨' }, requireFace:false },
    });
    expect(later.status()).toBe(200);
    await owner.locator(stage === '签发' ? '#issue' : '#toSign').click();
    await expect(owner.locator('#warning')).toContainText(/资料.*重新核对/);
    await expect(owner.locator('#name')).toHaveValue(identity.name);
    await expect(owner.locator('#requireFace')).toBeChecked();
    await expect(owner.locator('#link,#ink')).toHaveCount(0);
    await owner.locator('#name').fill('示例小宇');
    const confirmed = owner.waitForRequest('**/api/draft');
    await owner.locator('#start').click();
    expect((await confirmed).postDataJSON().identityVersion).toBeGreaterThan(identityVersion + 2);
    await verify(owner);
    await expect(owner.locator('#terms')).toHaveValue(terms);
    await expect(owner.locator('#notes')).toHaveValue(notes);
    await expect(owner.locator('#amount')).toHaveValue('3500');
    await expect(owner.locator('#deposit')).toHaveValue('3500');
    await preview(owner);
    await expect(owner.locator('.party').first()).toContainText('示例小宇');
    await owner.locator('#toSign').click();
    await expect(owner.locator('#issue')).toBeDisabled();
    await expect(owner.locator('#ink')).toHaveCount(0);
    await write(owner);
    await owner.locator('#issue').click();
    await review(signer, await linkFrom(owner));
    await write(signer);
    await verify(signer, 'pass', '#submit');
    for (const page of [signer, owner]) {
      await completed(page);
      await expect(page.locator('.party').first()).toContainText('示例小宇');
      await expect(page.locator('.document')).toContainText('双方人脸核验（模拟）');
    }
  });
}
