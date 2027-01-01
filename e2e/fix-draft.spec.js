import { test, expect, ink } from './fixtures.js';
import { draft, preview, toSign, linkFrom, library, sign, terms } from './flow.js';

const title = '同名虚构租约';

async function signatureReady(owner) {
  await draft(owner, title);
  await preview(owner);
  await toSign(owner);
  await ink(owner.locator('#ink'));
}

// 只比较内存中的内容，避免把签署链接或笔迹写入失败日志。
async function verifyArchive(owner, signer, first) {
  const rows = await library(owner);
  await expect(rows).toHaveCount(1);
  await rows.locator('.view').click();
  const link = await linkFrom(owner);
  expect(link === first.url).toBe(true);
  await expect(owner.locator('.document')).toContainText(terms);
  await expect(owner.locator('#revise')).toBeVisible();
  await sign(signer, link);
  for (const [page, tab] of [[owner, '#owned'], [signer, '#signed']]) {
    const records = await library(page, tab);
    await expect(records).toHaveCount(1);
    const response = page.waitForResponse('**/api/contracts/' + first.id);
    await records.locator('.view').click();
    const saved = await (await response).json();
    expect(saved.status).toBe('signed');
    expect(saved.content.terms).toBe(terms);
    expect(JSON.stringify(saved.partyA.signature) === JSON.stringify(first.partyA.signature)).toBe(true);
  }
}

for (const drop of [false, true]) {
  test('A04 已写入后' + (drop ? '丢弃回执' : '延迟回执') + '，清理已发入口且保留同名独立草稿', async ({ owner, signer }) => {
    await draft(owner, title);
    await owner.locator('#terms').fill('这份草稿独立保留。');
    await owner.locator('#new').click();
    await signatureReady(owner);
    const committed = Promise.withResolvers();
    const release = Promise.withResolvers();
    const finished = Promise.withResolvers();
    await owner.route('**/api/issue', async route => {
      const response = await route.fetch();
      committed.resolve(await response.json());
      await release.promise;
      if (drop) await route.abort();
      else await route.fulfill({ response });
      finished.resolve();
    }, { times: 1 });
    await owner.locator('#issue').click();
    const original = await committed.promise;
    try {
      await expect(await library(owner)).toHaveCount(1);
      await owner.locator('#new').click();
      await expect(owner.locator('#general')).toBeVisible();
      await expect(owner.locator('[data-resume]')).toHaveCount(1);
      await expect(owner.locator('[data-check]')).toHaveCount(0);
      await owner.locator('#continue').click();
      await expect(owner.locator('#terms')).toHaveValue('这份草稿独立保留。');
    } finally {
      release.resolve();
      await finished.promise;
    }
    await expect(owner.locator('#terms')).toHaveValue('这份草稿独立保留。');
    await owner.locator('#new').click();
    await expect(owner.locator('[data-resume]')).toHaveCount(1);
    await verifyArchive(owner, signer, original);
  });
}

test('A04 回执丢失后在原页只允许核对或原样重试，保留原邀请与笔迹', async ({ owner, signer }) => {
  await signatureReady(owner);
  let original;
  let request;
  await owner.route('**/api/issue', async route => {
    request = route.request().postData();
    original = await (await route.fetch()).json();
    await route.abort();
  }, { times: 1 });
  await owner.locator('#issue').click();
  await expect(owner.locator('#warning')).toBeVisible();
  await expect(owner.locator('#write')).toBeDisabled();
  await ink(owner.locator('#ink'));
  const repeated = owner.waitForRequest('**/api/issue');
  await owner.locator('#issue').click();
  expect((await repeated).postData() === request).toBe(true);
  expect(await linkFrom(owner) === original.url).toBe(true);
  await verifyArchive(owner, signer, original);
});

test('A04 请求未到达服务端时可查询并恢复笔迹，真正未发草稿仍能修改', async ({ owner }) => {
  await signatureReady(owner);
  const first = await owner.locator('#ink').evaluate(el => el.toDataURL());
  await owner.route('**/api/issue', route => route.abort(), { times: 1 });
  await owner.locator('#issue').click();
  await expect(owner.locator('#warning')).toBeVisible();
  await owner.locator('#new').click();
  await expect(owner.locator('#general')).toBeVisible();
  await expect(owner.locator('[data-resume]')).toHaveCount(0);
  await owner.getByRole('button', { name:/查询签发结果/ }).click();
  await ink(owner.locator('#ink'));
  expect(await owner.locator('#ink').evaluate(el => el.toDataURL()) === first).toBe(true);
  await owner.locator('#back').click();
  await owner.locator('#back').click();
  await expect(owner.locator('#title')).toHaveValue(title);
  await owner.locator('#title').fill('未发草稿可正常修改');
  await expect(await library(owner)).toHaveCount(0);
  await owner.locator('#new').click();
  await owner.locator('#continue').click();
  await expect(owner.locator('#title')).toHaveValue('未发草稿可正常修改');
});

test('A04 未访问合同库直接核对签发结果，迟回执不覆盖原件或修订页', async ({ owner }) => {
  await signatureReady(owner);
  const committed = Promise.withResolvers();
  const release = Promise.withResolvers();
  await owner.route('**/api/issue', async route => {
    const response = await route.fetch();
    committed.resolve(await response.json());
    await release.promise;
    await route.fulfill({ response });
  }, { times: 1 });
  const delivered = owner.waitForResponse('**/api/issue');
  await owner.locator('#issue').click();
  const original = await committed.promise;
  try {
    await owner.locator('#new').click();
    await expect(owner.locator('#general')).toBeVisible();
    await expect(owner.locator('[data-resume]')).toHaveCount(0);
    await owner.getByRole('button', { name:/查询签发结果/ }).click();
    expect(await linkFrom(owner) === original.url).toBe(true);
    await owner.locator('#revise').click();
    await expect(owner.locator('h1')).toHaveText('修订合同');
    await owner.locator('#name').fill('虚构修订人');
  } finally {
    release.resolve();
    await delivered;
  }
  await expect(owner.locator('#name')).toHaveValue('虚构修订人');
  await owner.locator('#new').click();
  await expect(owner.locator('[data-resume]')).toHaveCount(1);
  await expect(owner.locator('#continue')).toContainText('修订');
});
