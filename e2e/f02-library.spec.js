import { test, expect } from './fixtures.js';
import { draft, library, preview, toSign } from './flow.js';

const title = '虚构云杉租约';

// 把请求挡在服务端写入之前，确保第一次查库时确实还没有这份合同。
async function holdIssue(owner, drop = false) {
  await draft(owner, title);
  await preview(owner);
  await toSign(owner);
  const held = Promise.withResolvers();
  const release = Promise.withResolvers();
  const committed = Promise.withResolvers();
  await owner.route('**/api/issue', async route => {
    held.resolve();
    await release.promise;
    const response = await route.fetch();
    const { id } = await response.json();
    if (drop) await route.abort();
    else await route.fulfill({ response });
    committed.resolve({ status: response.status(), id });
  });
  await owner.locator('#issue').click();
  await held.promise;
  return async () => {
    release.resolve();
    const result = await committed.promise;
    expect(result.status).toBe(200);
    return result.id;
  };
}

async function uniqueRecord(owner, id) {
  const rows = owner.locator('.record');
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('h2')).toHaveText(title);
  await expect(rows.locator('.view')).toHaveAttribute('href', '#contract/' + id);
  await expect(owner.locator('#owned')).toHaveAttribute('aria-pressed', 'true');
  await expect(owner).toHaveURL(/#records$/);
}

test('F04 签发前进入合同库，成功后当前搜索和筛选内自动显示唯一合同', async ({ owner }) => {
  const finish = await holdIssue(owner);
  await expect(await library(owner)).toHaveCount(0);
  await owner.locator('#search').fill('云杉');
  await owner.locator('#filter').selectOption('pending');
  const id = await finish();
  await uniqueRecord(owner, id);
  await expect(owner.locator('#search')).toHaveValue('云杉');
  await expect(owner.locator('#filter')).toHaveValue('pending');
});

test('F04 签发回执先返回，首次查库的旧空列表迟到不能漏掉原件', async ({ owner }) => {
  const finish = await holdIssue(owner);
  const snapshot = Promise.withResolvers();
  const release = Promise.withResolvers();
  let captured = false;
  await owner.route('**/api/contracts', async route => {
    if (captured) return route.continue();
    captured = true;
    const response = await route.fetch();
    snapshot.resolve((await response.json()).contracts.length);
    await release.promise;
    await route.fulfill({ response });
  });
  await owner.locator('#records').click();
  expect(await snapshot.promise).toBe(0);
  const issued = owner.waitForResponse('**/api/issue');
  const id = await finish();
  await (await issued).finished();
  release.resolve();
  await owner.locator('#owned').click();
  await uniqueRecord(owner, id);
});

test('F04 签发后丢回执仍可自动更新，保持我签署的视角与不匹配的筛选', async ({ owner }) => {
  const finish = await holdIssue(owner, true);
  await expect(await library(owner, '#signed')).toHaveCount(0);
  await owner.locator('#search').fill('云杉');
  await owner.locator('#filter').selectOption('signed');
  const refreshed = owner.waitForResponse('**/api/contracts', { timeout: 5000 });
  const id = await finish();
  await (await refreshed).finished();
  await expect(owner.locator('#signed')).toHaveAttribute('aria-pressed', 'true');
  await expect(owner.locator('#search')).toHaveValue('云杉');
  await expect(owner.locator('#filter')).toHaveValue('signed');
  await expect(owner.locator('.record')).toHaveCount(0);
  await owner.locator('#owned').click();
  await expect(owner.locator('.record')).toHaveCount(0);
  await owner.locator('#filter').selectOption('pending');
  await uniqueRecord(owner, id);
});
