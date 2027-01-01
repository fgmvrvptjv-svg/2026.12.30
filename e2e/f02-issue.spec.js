import { test, expect, ink } from './fixtures.js';
import { draft, preview, toSign, linkFrom, library, sign, loseReceipt, verify } from './flow.js';

const title = '虚构签发时序样例';

async function ready(page) {
  await draft(page, title);
  await preview(page);
  await toSign(page);
  await ink(page.locator('#ink'));
}

test('F01 实际 15 秒超时后先查询再到达，旧请求不能写入，原草稿可改后唯一双签', async ({ owner, signer, app }) => {
  await draft(owner, title);
  await owner.locator('#terms').fill('同名独立草稿');
  await owner.locator('#new').click();
  await ready(owner);
  const before = await owner.locator('#ink').evaluate(el => el.toDataURL());

  // 浏览器取消等待后，模拟已经离开客户端的请求稍后才抵达本机服务。
  const held = Promise.withResolvers();
  await owner.route('**/api/issue', route => { held.resolve(route.request()); }, { times: 1 });
  const start = Date.now();
  await owner.locator('#issue').click();
  const request = await held.promise;
  await expect(owner.locator('#warning')).toContainText('查询', { timeout: 22000 });
  expect(Date.now() - start).toBeGreaterThanOrEqual(14900);
  await expect(owner.locator('#write')).toBeDisabled();
  await owner.getByRole('button', { name:'查询签发结果' }).click();
  await expect(owner.locator('#write')).toBeEnabled();
  await ink(owner.locator('#ink'));
  expect(await owner.locator('#ink').evaluate(el => el.toDataURL()) === before).toBe(true);

  const headers = { 'X-Actor': request.headers()['x-actor'] };
  const late = () => owner.request.post(app.url + '/api/issue', { headers, data: request.postDataJSON() });
  const response = await late();
  expect(response.status()).toBe(409);
  expect((await response.json()).code).toBe('PREVIEW_REQUIRED');
  const list = await owner.request.get(app.url + '/api/contracts', { headers });
  expect((await list.json()).contracts.length).toBe(0);
  await owner.locator('#back').click();
  await owner.locator('#back').click();
  await expect(owner.locator('#title')).toHaveValue(title);
  await owner.locator('#title').fill('虚构核对后修改版');
  await preview(owner);
  await toSign(owner);
  const repeated = owner.waitForRequest('**/api/issue');
  await owner.locator('#issue').click();
  expect((await repeated).postDataJSON().previewId !== request.postDataJSON().previewId).toBe(true);
  const link = await linkFrom(owner);
  expect((await late()).status()).toBe(409);
  await sign(signer, link);
  for (const [p, tab] of [[owner, '#owned'], [signer, '#signed']]) {
    const rows = await library(p, tab);
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('虚构核对后修改版');
  }
  await owner.locator('#new').click();
  await expect(owner.locator('[data-resume]')).toHaveCount(1);
  await owner.locator('#continue').click();
  await expect(owner.locator('#terms')).toHaveValue('同名独立草稿');
});

test('F01 核对响应丢失不解锁，重复核对后保留笔迹，重新确认可签发', async ({ owner }) => {
  await ready(owner);
  await owner.route('**/api/issue', route => route.abort(), { times: 1 });
  await owner.locator('#issue').click();
  await expect(owner.locator('#warning')).toBeVisible();
  await owner.route('**/api/issue/resolve', async route => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await owner.locator('#back').click();
  await expect(owner.locator('#warning')).toBeVisible();
  await expect(owner.locator('#write')).toBeDisabled();
  await owner.locator('#back').click();
  await expect(owner.locator('#write')).toBeEnabled();
  await ink(owner.locator('#ink'));
  await owner.locator('#issue').click();
  await expect(owner.locator('#toSign')).toBeVisible();
  await owner.locator('#toSign').click();
  await ink(owner.locator('#ink'));
  await owner.locator('#issue').click();
  await linkFrom(owner);
  await expect(await library(owner)).toHaveCount(1);
});

test('F01 先签发但丢回执，原页核对只进入原件，修订另起 V2', async ({ owner }) => {
  await ready(owner);
  const committed = await loseReceipt(owner, 'issue');
  await owner.locator('#issue').click();
  await expect(owner.locator('#warning')).toBeVisible();
  committed();
  await owner.locator('#back').click();
  await linkFrom(owner);
  await expect(owner.locator('#write,#title')).toHaveCount(0);
  await expect(owner.locator('.share')).toContainText('V1');
  await owner.locator('#revise').click();
  await expect(owner.locator('[data-resume],[data-check]')).toHaveCount(0);
  await owner.locator('#sample').click();
  await owner.locator('#start').click();
  await expect(owner.locator('#identityStatus')).toContainText('已保存');
  await expect(owner.locator('.document')).toContainText('V2');
  await expect(await library(owner)).toHaveCount(1);
});

test('F01 早先的预览迟到，失效的签发可核对并恢复，核验超期后不丢原笔迹', async ({ owner, app }) => {
  await draft(owner, title, { face: true });
  let early;
  await owner.route('**/api/preview', route => {
    early = route.request();
    return route.abort();
  }, { times: 1 });
  await owner.locator('#preview').click();
  await expect(owner.locator('#warning')).toBeVisible();
  await owner.locator('#title').fill('虚构新版全文');
  await preview(owner);
  await toSign(owner);
  const headers = { 'X-Actor': early.headers()['x-actor'] };
  const late = await owner.request.post(app.url + '/api/preview', { headers, data: early.postDataJSON() });
  expect(late.status()).toBe(200);
  await owner.locator('#issue').click();
  await expect(owner.locator('#warning')).toContainText('重新核对');
  await owner.locator('#back').click();
  await expect(owner.locator('#write')).toBeEnabled();
  await ink(owner.locator('#ink'));
  app.advance(6 * 60 * 1000);
  await owner.locator('#issue').click();
  await expect(owner.locator('.document')).toContainText('虚构新版全文');
  await owner.locator('#toSign').click();
  await verify(owner);
  await expect(owner.locator('#title')).toHaveValue('虚构新版全文');
  await preview(owner);
  await owner.locator('#toSign').click();
  await ink(owner.locator('#ink'));
  await owner.locator('#issue').click();
  await linkFrom(owner);
  await expect(owner.locator('.share')).toContainText('虚构新版全文');
});
