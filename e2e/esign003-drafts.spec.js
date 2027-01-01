import { PNG } from 'pngjs';
import { test, expect } from './fixtures.js';
import { library, open } from './flow.js';

async function hold(page,path) {
  const held = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route('**/api/' + path, async route => {
    held.resolve();
    await release.promise;
    await route.continue();
  }, { times:1 });
  return { held:held.promise, release:release.resolve };
}

test('上传未结束就更换模板，放弃后迟到的图片不能重新生成草稿', async ({ owner }) => {
  const { held,release } = await hold(owner,'images');
  const block = new PNG({ width:6,height:8 });
  block.data.fill(96);
  await owner.locator('#custom').click();
  const response = owner.waitForResponse('**/api/images');
  await owner.locator('#imageFiles').setInputFiles({name:'色块.png',mimeType:'image/png',buffer:PNG.sync.write(block)});
  await held;
  await owner.locator('#changeTemplate').click();
  await owner.locator('#discard').click();
  await owner.locator('#lease').click();
  release();
  expect((await response).ok()).toBe(true);
  await expect(owner.locator('.extra-image')).toHaveCount(0);
  await owner.locator('#new').click();
  await expect(owner.locator('#custom')).toBeVisible();
  await expect(owner.locator('[data-resume]')).toHaveCount(0);
});

test('起诉状跨标签编辑冲突，过期内容可以另存，从合同库打开旧编号仍是最新版', async ({ owner }) => {
  await owner.locator('#complaint').click();
  await owner.locator('#terms').fill('未核对草稿');
  await owner.locator('#saveDraft').click();
  await expect(owner.locator('#revise')).toBeVisible();
  const second = await owner.context().newPage();
  await second.goto(owner.url());
  for (const p of [owner,second]) await p.locator('#revise').click();
  await owner.locator('#terms').fill('已经核对的新稿');
  await owner.locator('#saveDraft').click();
  await expect(owner.locator('.detail')).toContainText('已经核对的新稿');
  await second.locator('#terms').fill('本地另一份保留稿');
  await second.locator('#saveDraft').click();
  await expect(second.locator('#warning')).toContainText('另建');
  await expect(second.locator('#terms')).toHaveValue('本地另一份保留稿');
  await open(second,'#owned','民事起诉状');
  await second.locator('#revise').click();
  await expect(second.locator('#terms')).toHaveValue('已经核对的新稿');
  await second.locator('#new').click();
  await second.locator('#continue').click();
  await expect(second.locator('#terms')).toHaveValue('本地另一份保留稿');
  await second.locator('#title').fill('另存起诉状');
  await second.locator('#saveDraft').click();
  await expect(second.locator('.detail')).toContainText('本地另一份保留稿');
  await expect(await library(second)).toHaveCount(2);
});

test('提前进入合同库，起诉状保存回执到达后自动更新，保留筛选和搜索', async ({ owner }) => {
  const { held,release } = await hold(owner,'complaint');
  await owner.locator('#complaint').click();
  await owner.locator('#title').fill('民事起诉状 · 同步示例');
  await owner.locator('#saveDraft').click();
  await held;
  const rows = await library(owner);
  await owner.locator('#search').fill('同步示例');
  await owner.locator('#filter').selectOption('draft');
  await expect(rows).toHaveCount(0);
  release();
  await expect(rows).toHaveCount(1);
  await expect(owner.locator('#search')).toHaveValue('同步示例');
  await expect(owner.locator('#filter')).toHaveValue('draft');
  await expect(rows).toContainText('同步示例');
});
